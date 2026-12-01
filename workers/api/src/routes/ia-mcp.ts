/**
 * Les modèles de la console, prêtés au serveur MCP (SPEC §7, v3.11 ;
 * workers/mcp/decisions/2026-12-02-modeles-ia.md).
 *
 * Claude Code ou Cowork, par le serveur MCP, envoie une demande à un modèle
 * NOMMÉ du catalogue — un deuxième avis, une relecture par un autre modèle —
 * avec les clés que la console garde déjà. La clé ne quitte pas ce Worker,
 * comme pour toute route IA (§5.5) : l'appelant ne reçoit que le texte, le
 * décompte et ce qu'il reste du plafond du jour.
 *
 * Deux routes à part, plutôt que d'ouvrir `/api/ai/chat` au jeton du serveur :
 *   - la mesure se signe `MCP` ICI, et pas dans la requête : Réglages → Mesures
 *     distingue ce que Claude a dépensé de ce que les actions éditoriales ont
 *     dépensé, et un appelant ne peut pas se faire passer pour le Rédacteur ;
 *   - la feuille de salle n'est jamais jointe : l'appelant envoie ce qu'il veut
 *     que le modèle lise, rien de plus ;
 *   - les plafonds sur 24 heures ne s'appliquent qu'ici : la console, elle,
 *     n'en a pas, et ne doit pas en avoir pour écrire un carrousel.
 *
 * Les plafonds se comptent dans `mesures_ia`, que `consigner` écrit déjà pour
 * chaque appel : pas de second journal à tenir d'accord avec le premier. La
 * mesure s'écrit après l'appel, sans qu'on l'attende : deux appels lancés au
 * même instant peuvent dépasser le plafond d'un appel. C'est une borne contre
 * une boucle, pas un compteur de caisse.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from '../env';
import { Refus } from '../refus';
import { rowToModel } from '../db';
import { readEnvKey } from '../keys';
import { consigner, resolve } from './ai';

export const iaMcp = new Hono<{ Bindings: Env }>();

/** La signature des appels du serveur MCP dans `mesures_ia.action`. */
export const ACTION_MCP = 'MCP';

const JOUR_MS = 24 * 60 * 60 * 1000;

/** Ce que Florent n'a pas réglé : cent appels et cinq dollars sur 24 heures. */
export const PLAFONDS_PAR_DEFAUT = { appels: 100, coutUsd: 5 };

/**
 * Les bornes d'une demande, en caractères. Large pour un document à relire
 * (200 000 caractères, de l'ordre de 50 000 jetons), étroit pour une erreur
 * de boucle qui enverrait un dépôt entier.
 */
export const BORNES = { systeme: 50_000, total: 200_000, messages: 50 };

const DemandeSchema = z.object({
  modele: z.string().trim().min(1).max(200),
  system: z.string().max(BORNES.systeme).optional(),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() }))
    .min(1).max(BORNES.messages)
    .refine((m) => m.some((x) => x.content.trim().length > 0), { message: 'Au moins un message doit porter du contenu.' }),
  json: z.boolean().optional(),
}).strict().refine(
  (d) => (d.system?.length ?? 0) + d.messages.reduce((n, m) => n + m.content.length, 0) <= BORNES.total,
  { message: `La demande dépasse ${BORNES.total.toLocaleString('fr-FR')} caractères, consigne comprise.` },
);

/** Un plafond de [vars] : absent, la valeur par défaut ; illisible, la route se ferme — un plafond illisible n'est pas « pas de plafond ». */
const plafond = (valeur: string | undefined, nom: string, defaut: number): number => {
  if (valeur === undefined || valeur.trim() === '') return defaut;
  const n = Number(valeur);
  if (!Number.isFinite(n) || n < 0) throw new Refus(`${nom} illisible dans wrangler.toml : les appels du serveur MCP sont fermés.`, 409);
  return n;
};

export const plafondsMcp = (env: Env) => ({
  appels: plafond(env.MCP_IA_APPELS_MAX_JOUR, 'MCP_IA_APPELS_MAX_JOUR', PLAFONDS_PAR_DEFAUT.appels),
  coutUsd: plafond(env.MCP_IA_COUT_MAX_JOUR_USD, 'MCP_IA_COUT_MAX_JOUR_USD', PLAFONDS_PAR_DEFAUT.coutUsd),
});

/** 1 requête. Échecs compris : une boucle qui échoue reste une boucle. */
const consommationDuJour = async (env: Env) => {
  const ligne = await env.DB.prepare(
    `SELECT COUNT(*) AS appels, SUM(cost_usd) AS cout,
            SUM(CASE WHEN ok = 1 AND cost_usd IS NULL THEN 1 ELSE 0 END) AS sans_prix
     FROM mesures_ia WHERE action = ? AND created_at > ?`,
  ).bind(ACTION_MCP, Date.now() - JOUR_MS).first<{ appels: number; cout: number | null; sans_prix: number | null }>();
  return {
    appels: Number(ligne?.appels ?? 0),
    coutUsd: Number(ligne?.cout ?? 0),
    /** Appels réussis dont le fournisseur n'a pas dit le prix (1min.ai, Anthropic) : hors du plafond en dollars. */
    sansPrix: Number(ligne?.sans_prix ?? 0),
  };
};

const PREFIXE_CLE = 'provider_key:';
const PREFIXE_FAMILLE = 'famille_model:';

/**
 * Le catalogue des modèles de TEXTE, avec ce qui aide à choisir : qui a une
 * clé, quelle famille s'en sert. Jamais une clé : la requête ne lit, pour
 * elles, qu'un booléen calculé par la base.
 *
 * 3 requêtes : les modèles, les réglages, la consommation du jour.
 */
iaMcp.get('/modeles', async (c) => {
  const [modeles, reglages, jour] = await Promise.all([
    c.env.DB.prepare("SELECT * FROM ai_models WHERE deleted_at IS NULL AND COALESCE(sortie, 'texte') <> 'image' ORDER BY name ASC").all(),
    c.env.DB.prepare(
      `SELECT key, CASE WHEN key LIKE '${PREFIXE_CLE}%' THEN (TRIM(COALESCE(value, '')) <> '') ELSE value END AS v
       FROM app_settings WHERE key LIKE '${PREFIXE_CLE}%' OR key LIKE '${PREFIXE_FAMILLE}%'`,
    ).all<{ key: string; v: unknown }>(),
    consommationDuJour(c.env),
  ]);
  const cles = new Set<string>();
  const familles = new Map<string, string[]>();
  for (const { key, v } of reglages.results) {
    if (key.startsWith(PREFIXE_CLE) && Number(v) === 1) cles.add(key.slice(PREFIXE_CLE.length));
    if (key.startsWith(PREFIXE_FAMILLE) && typeof v === 'string' && v) {
      familles.set(v, [...(familles.get(v) ?? []), key.slice(PREFIXE_FAMILLE.length)]);
    }
  }
  const items = modeles.results.map(rowToModel).map((m) => ({
    id: m.id, name: m.name, apiCode: m.apiCode, provider: m.provider, vendor: m.vendor ?? null,
    cost: m.cost ?? null, strengths: m.strengths ?? null, bestUseCases: m.bestUseCases ?? null, textQuality: m.textQuality ?? null,
    isDefault: m.isDefault, familles: familles.get(m.id) ?? [],
    cle: cles.has(m.provider) || readEnvKey(c.env, m.provider) !== null,
  }));
  return c.json({ items, jour, plafonds: plafondsMcp(c.env) });
});

/**
 * Un code de modèle OpenRouter : `éditeur/modèle`, une variante facultative
 * après `:` (`openai/gpt-5-mini`, `google/gemini-3-pro:free`). Rien d'autre ne
 * passe hors du catalogue : un nom en clair (« Gemini 4 argon ») n'est pas un
 * code, et le deviner, ce serait choisir à la place de l'appelant ce qu'il paie.
 */
export const CODE_OPENROUTER = /^[a-z0-9][a-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*(:[a-z0-9._-]+)?$/;

/** Ce qu'il faut pour appeler et mesurer : une ligne du catalogue, ou un code OpenRouter nu. */
type ModeleAppele = { id: string | null; name: string; apiCode: string; provider: string; sortie: string; horsCatalogue: boolean };

/**
 * Le modèle que l'appelant nomme : son identifiant, son code d'API ou son nom
 * exact au catalogue. L'identifiant l'emporte ; un code ou un nom partagé par
 * deux lignes — le même modèle par deux adaptateurs — se refuse avec les
 * identifiants, plutôt que de choisir à la place de l'appelant qui paiera.
 *
 * Hors du catalogue (décision du 02/12/2026, Florent : nommer n'importe quel
 * modèle), un code OpenRouter part tel quel chez OpenRouter, avec sa clé :
 * mêmes plafonds, même mesure. C'est OpenRouter qui dit si le code existe.
 *
 * 1 requête.
 */
const trouverModele = async (env: Env, nom: string): Promise<ModeleAppele> => {
  const { results } = await env.DB.prepare(
    'SELECT * FROM ai_models WHERE deleted_at IS NULL AND (id = ?1 OR api_code = ?1 OR LOWER(name) = LOWER(?1))',
  ).bind(nom).all();
  const lignes = results.map(rowToModel).map((m) => ({ ...m, sortie: m.sortie ?? 'texte', horsCatalogue: false }));
  const exact = lignes.find((m) => m.id === nom);
  if (exact) return exact;
  if (lignes.length === 1) return lignes[0];
  if (lignes.length > 1) {
    throw new Refus(`« ${nom} » désigne ${lignes.length} modèles du catalogue : ` +
      `${lignes.map((m) => `${m.name} par ${m.provider} (id ${m.id})`).join(', ')}. Le nommer par son identifiant.`, 409);
  }
  if (CODE_OPENROUTER.test(nom)) {
    return { id: null, name: nom, apiCode: nom, provider: 'openrouter', sortie: 'texte', horsCatalogue: true };
  }
  throw new Refus(`« ${nom} » n'est ni au catalogue de la console, ni un code OpenRouter (éditeur/modèle, ` +
    'par exemple google/gemini-3-pro — la liste : https://openrouter.ai/models). ia_modeles_lister donne les modèles réglés.', 404);
};

/**
 * Une demande à un modèle. Le plafond d'abord, ensuite le modèle, ensuite la
 * clé : rien ne part chez un fournisseur au-delà du plafond.
 *
 * 3 requêtes D1 (consommation, modèle, clé), plus la mesure, écrite sans qu'on l'attende.
 */
iaMcp.post('/', async (c) => {
  const demande = DemandeSchema.parse(await c.req.json());
  const plafonds = plafondsMcp(c.env);
  const jour = await consommationDuJour(c.env);
  if (jour.appels >= plafonds.appels) {
    throw new Refus(`Plafond du jour atteint : ${jour.appels} appels sur les dernières 24 heures (MCP_IA_APPELS_MAX_JOUR = ${plafonds.appels}). ` +
      'Rien n’est parti.', 429);
  }
  if (jour.coutUsd >= plafonds.coutUsd) {
    throw new Refus(`Plafond du jour atteint : ${jour.coutUsd.toFixed(2)} $ dépensés sur les dernières 24 heures ` +
      `(MCP_IA_COUT_MAX_JOUR_USD = ${plafonds.coutUsd}). Rien n’est parti.`, 429);
  }

  const model = await trouverModele(c.env, demande.modele);
  if (model.sortie === 'image') {
    throw new Refus(`« ${model.name} » est un modèle d'image : il illustre, il n'écrit pas. Choisir un modèle de texte.`, 409);
  }
  const provider = await resolve(model.provider, c.env);

  const mesure = { input: { action: ACTION_MCP }, model: { id: model.id, name: model.name, provider: model.provider }, feuilleCar: 0 };
  const depart = Date.now();
  let result;
  try {
    result = await provider.chat({ model: model.apiCode, system: demande.system, messages: demande.messages, json: demande.json });
  } catch (e: any) {
    const message = e?.message ?? 'Le fournisseur IA n’a pas répondu.';
    consigner(c, { ...mesure, dureeMs: Date.now() - depart, usage: null, ok: false, erreur: message });
    // Comme /chat : une panne du fournisseur n'est pas une panne du Worker, et son message passe en clair.
    return c.json({ error: `${model.name} (${model.provider}) : ${message}` }, 502);
  }
  const dureeMs = Date.now() - depart;
  consigner(c, { ...mesure, dureeMs, usage: result.usage, ok: true, erreur: null });

  return c.json({
    text: result.text,
    modele: { id: model.id, name: model.name, provider: model.provider, apiCode: model.apiCode, horsCatalogue: model.horsCatalogue },
    usage: result.usage,
    dureeMs,
    // Celui-ci compris : la mesure n'est pas encore écrite quand on répond.
    jour: { appels: jour.appels + 1, coutUsd: jour.coutUsd + (result.usage.coutUsd ?? 0), sansPrix: jour.sansPrix + (result.usage.coutUsd === null ? 1 : 0) },
    plafonds,
  });
});
