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
 * Depuis la v3.15 (§7.1), une demande est un TRAVAIL : rangée dans
 * `ia_demandes`, exécutée par le consommateur de la file `IA_FILE`, relue par
 * le serveur MCP. Le client MCP abandonne à 230 s ; un modèle qui raisonne sur
 * 60 000 caractères en prend davantage, et la réponse se perdait sans trace.
 * Les plafonds se comptent dans `ia_demandes`, dès la création : une demande
 * lancée compte, même si elle n'aboutit jamais.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from '../env';
import { Refus } from '../refus';
import { newId, rowToModel } from '../db';
import { readEnvKey, resolveApiKey } from '../keys';
import { OPENROUTER_BASE_URL, type Capacites } from '@luminose/ai';
import { resolve } from './ai';

export const iaMcp = new Hono<{ Bindings: Env }>();

/** La signature des appels du serveur MCP dans `mesures_ia.action`. */
export const ACTION_MCP = 'MCP';

const JOUR_MS = 24 * 60 * 60 * 1000;

/** Ce que Florent n'a pas réglé : cent appels et cinq dollars sur 24 heures, 200 000 caractères par demande. */
export const PLAFONDS_PAR_DEFAUT = { appels: 100, coutUsd: 5, taille: 200_000 };

/**
 * Les bornes fixes d'une demande. La taille totale, elle, est un réglage
 * (`MCP_IA_TAILLE_MAX`) : elle se mesure après l'assemblage des pièces, et un
 * modèle à long contexte peut en lire davantage. Les champs ont ici une borne
 * large, pour qu'un dépôt entier ne traverse pas la validation avant d'être mesuré.
 */
export const BORNES = { systeme: 100_000, champ: 2_000_000, messages: 50, pieces: 20, piecesStockees: 40 };

/** Une demande restée en attente ou en cours plus longtemps est expirée : la file accorde 15 minutes à un consommateur. */
export const EXPIRATION_MS = 20 * 60 * 1000;

const EFFORTS = { bas: 'low', moyen: 'medium', haut: 'high' } as const;

const DemandeSchema = z.object({
  modele: z.string().trim().min(1).max(200),
  system: z.string().max(BORNES.systeme).optional(),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(BORNES.champ) }))
    .min(1).max(BORNES.messages)
    .refine((m) => m.some((x) => x.content.trim().length > 0), { message: 'Au moins un message doit porter du contenu.' }),
  json: z.boolean().optional(),
  pieces: z.array(z.string().min(1).max(100)).max(BORNES.pieces).optional(),
  effort: z.enum(['bas', 'moyen', 'haut']).optional(),
  maxTokens: z.number().int().min(1).max(200_000).optional(),
  cle: z.string().trim().min(1).max(200).optional(),
}).strict();

const PieceSchema = z.object({
  titre: z.string().trim().min(1).max(200),
  texte: z.string().min(1).max(BORNES.champ),
}).strict();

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
  taille: plafond(env.MCP_IA_TAILLE_MAX, 'MCP_IA_TAILLE_MAX', PLAFONDS_PAR_DEFAUT.taille),
});

/**
 * 1 requête. Une demande compte dès sa création, quelle que soit son issue :
 * une boucle qui échoue reste une boucle, et une demande perdue en route a
 * peut-être été facturée. Sa dépense compte quand elle est connue.
 */
const consommationDuJour = async (env: Env) => {
  const ligne = await env.DB.prepare(
    `SELECT COUNT(*) AS appels, SUM(cout_usd) AS cout,
            SUM(CASE WHEN statut = 'finie' AND cout_usd IS NULL THEN 1 ELSE 0 END) AS sans_prix
     FROM ia_demandes WHERE created_at > ?`,
  ).bind(Date.now() - JOUR_MS).first<{ appels: number; cout: number | null; sans_prix: number | null }>();
  return {
    appels: Number(ligne?.appels ?? 0),
    coutUsd: Number(ligne?.cout ?? 0),
    /** Demandes finies dont le fournisseur n'a pas dit le prix (1min.ai, Anthropic) : hors du plafond en dollars. */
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

// ── Les pièces : un texte déposé une fois, cité par plusieurs demandes ─────

const PIECE_DUREE_MS = JOUR_MS;

/** 2 requêtes : compter les pièces vivantes, déposer. */
iaMcp.post('/pieces', async (c) => {
  const { titre, texte } = PieceSchema.parse(await c.req.json());
  const maintenant = Date.now();
  const vivantes = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM ia_pieces WHERE expire_at > ?').bind(maintenant).first<{ n: number }>();
  if (Number(vivantes?.n ?? 0) >= BORNES.piecesStockees) {
    throw new Refus(`Déjà ${BORNES.piecesStockees} pièces déposées : en supprimer une (ia_piece_supprimer) avant d'en déposer une autre.`, 409);
  }
  const id = `p-${newId().slice(0, 8)}`;
  const expire = maintenant + PIECE_DUREE_MS;
  await c.env.DB.prepare('INSERT INTO ia_pieces (id, titre, texte, taille, created_at, expire_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, titre, texte, texte.length, maintenant, expire).run();
  return c.json({ id, titre, taille: texte.length, expireAt: expire }, 201);
});

/** 1 requête. Jamais le texte. */
iaMcp.get('/pieces', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, titre, taille, created_at, expire_at FROM ia_pieces WHERE expire_at > ? ORDER BY created_at',
  ).bind(Date.now()).all<{ id: string; titre: string; taille: number; created_at: number; expire_at: number }>();
  return c.json({ items: results.map((p) => ({ id: p.id, titre: p.titre, taille: p.taille, createdAt: p.created_at, expireAt: p.expire_at })) });
});

/** 1 requête. */
iaMcp.delete('/pieces/:id', async (c) => {
  const res = await c.env.DB.prepare('DELETE FROM ia_pieces WHERE id = ?').bind(c.req.param('id')).run();
  if (!res.meta.changes) throw new Refus(`Aucune pièce « ${c.req.param('id')} » : déjà supprimée, ou expirée.`, 404);
  return c.json({ supprimee: true });
});

/**
 * Les pièces citées, placées dans l'ordre donné devant le prompt — ou devant
 * le premier message de l'utilisateur. 1 requête, bornée à `BORNES.pieces`.
 */
const assembler = async (
  env: Env, ids: string[], messages: { role: 'user' | 'assistant'; content: string }[],
): Promise<{ role: 'user' | 'assistant'; content: string }[]> => {
  if (ids.length === 0) return messages;
  const uniques = [...new Set(ids)];
  const { results } = await env.DB.prepare(
    `SELECT id, titre, texte FROM ia_pieces WHERE expire_at > ? AND id IN (${uniques.map(() => '?').join(', ')})`,
  ).bind(Date.now(), ...uniques).all<{ id: string; titre: string; texte: string }>();
  const parId = new Map(results.map((p) => [p.id, p]));
  const absentes = uniques.filter((id) => !parId.has(id));
  if (absentes.length) {
    throw new Refus(`Pièce inconnue ou expirée : ${absentes.join(', ')}. ia_pieces_lister donne celles qui restent ; une pièce vit 24 heures.`, 404);
  }
  const bloc = ids.map((id) => { const p = parId.get(id)!; return `==== ${p.titre} ====\n${p.texte}`; }).join('\n\n');
  const premier = messages.findIndex((m) => m.role === 'user');
  return messages.map((m, i) => (i === premier ? { ...m, content: `${bloc}\n\n${m.content}` } : m));
};

// ── Une demande : créer, mettre en file, relire ────────────────────────────

type LigneDemande = {
  numero: number; created_at: number; debut_at: number | null; fin_at: number | null;
  modele_id: string | null; modele_libelle: string; api_code: string; provider: string; statut: string;
  parametres: string; contenu: string | null; reponse: string | null; efface_at: number | null;
  jetons_entree: number | null; jetons_sortie: number | null; jetons_raisonnement: number | null;
  cout_usd: number | null; duree_ms: number | null; generation_id: string | null; erreur: string | null;
  avertissements: string | null; cle: string | null;
};

/** Une demande en attente ou en cours depuis trop longtemps est expirée — à la lecture aussi, sans attendre la purge. */
const statutReel = (l: LigneDemande, maintenant: number): string =>
  (l.statut === 'en_attente' || l.statut === 'en_cours') && l.created_at < maintenant - EXPIRATION_MS ? 'expiree' : l.statut;

/** Ce que l'appelant lit d'une demande : jamais le contenu de la demande ; la réponse, si on la demande. */
const versSortie = (l: LigneDemande, avecReponse: boolean) => {
  const statut = statutReel(l, Date.now());
  return {
    numero: l.numero, statut, createdAt: l.created_at, debutAt: l.debut_at, finAt: l.fin_at,
    modele: { id: l.modele_id, name: l.modele_libelle, apiCode: l.api_code, provider: l.provider },
    usage: { entree: l.jetons_entree, sortie: l.jetons_sortie, raisonnement: l.jetons_raisonnement, coutUsd: l.cout_usd },
    dureeMs: l.duree_ms, generationId: l.generation_id,
    erreur: statut === 'expiree' && !l.erreur ? 'Aucun résultat au bout de 20 minutes : la demande est perdue. Relancer avec une nouvelle clé.' : l.erreur,
    avertissements: l.avertissements ? JSON.parse(l.avertissements) as string[] : [],
    ...(avecReponse ? { reponse: l.reponse, effacee: l.efface_at !== null } : {}),
  };
};

/** Ce qu'un adaptateur ne sait pas transmettre se dit ; rien n'est envoyé en silence à sa place. */
const avertir = (provider: string, capacites: Capacites | undefined, d: { effort?: string; maxTokens?: number }): string[] => [
  ...(d.effort && !capacites?.effort ? [`effort non transmis : fournisseur ${provider}`] : []),
  ...(d.maxTokens && !capacites?.maxTokens ? [`max_tokens non transmis : fournisseur ${provider}`] : []),
];

/**
 * Crée la demande et la met en file. Le plafond d'abord, puis la clé
 * d'idempotence, puis le modèle et sa clé de fournisseur, puis les pièces et
 * la taille : rien n'est rangé de ce qui serait refusé.
 *
 * Au plus 7 requêtes D1 : purge (lot), consommation, clé, modèle, clé du
 * fournisseur, pièces, insertion.
 */
iaMcp.post('/', async (c) => {
  const d = DemandeSchema.parse(await c.req.json());
  const maintenant = Date.now();
  if (!c.env.IA_FILE) {
    throw new Refus('La file IA_FILE n’est pas reliée à ce Worker : les demandes aux modèles sont fermées. '
      + 'Créer la file (wrangler queues create) et redéployer — SPEC §7.1.', 409);
  }
  await purgerIa(c.env, maintenant);

  if (d.cle) {
    const deja = await c.env.DB.prepare('SELECT * FROM ia_demandes WHERE cle = ? AND created_at > ? ORDER BY numero DESC LIMIT 1')
      .bind(d.cle, maintenant - JOUR_MS).first<LigneDemande>();
    if (deja) return c.json({ ...versSortie(deja, false), existante: true });
  }

  const plafonds = plafondsMcp(c.env);
  const jour = await consommationDuJour(c.env);
  if (jour.appels >= plafonds.appels) {
    throw new Refus(`Plafond du jour atteint : ${jour.appels} appels sur les dernières 24 heures (MCP_IA_APPELS_MAX_JOUR = ${plafonds.appels}). `
      + 'Rien n’est parti.', 429);
  }
  if (jour.coutUsd >= plafonds.coutUsd) {
    throw new Refus(`Plafond du jour atteint : ${jour.coutUsd.toFixed(2)} $ dépensés sur les dernières 24 heures `
      + `(MCP_IA_COUT_MAX_JOUR_USD = ${plafonds.coutUsd}). Rien n’est parti.`, 429);
  }

  const model = await trouverModele(c.env, d.modele);
  if (model.sortie === 'image') {
    throw new Refus(`« ${model.name} » est un modèle d'image : il illustre, il n'écrit pas. Choisir un modèle de texte.`, 409);
  }
  // Une clé absente se dit maintenant, pas vingt secondes plus tard dans le journal.
  const adaptateur = await resolve(model.provider, c.env);

  const messages = await assembler(c.env, d.pieces ?? [], d.messages);
  const taille = (d.system?.length ?? 0) + messages.reduce((n, m) => n + m.content.length, 0);
  if (taille > plafonds.taille) {
    throw new Refus(`La demande fait ${taille.toLocaleString('fr-FR')} caractères, pièces et consigne comprises : `
      + `${plafonds.taille.toLocaleString('fr-FR')} au plus (MCP_IA_TAILLE_MAX). Rien n’est parti.`, 400);
  }

  const avertissements = avertir(model.provider, adaptateur.capacites, d);
  const parametres = { effort: d.effort ?? null, maxTokens: d.maxTokens ?? null, json: d.json ?? false, pieces: d.pieces ?? [] };
  const ligne = await c.env.DB.prepare(
    `INSERT INTO ia_demandes (created_at, modele_id, modele_libelle, api_code, provider, statut, parametres, contenu, avertissements, cle)
     VALUES (?, ?, ?, ?, ?, 'en_attente', ?, ?, ?, ?) RETURNING *`,
  ).bind(maintenant, model.id, model.name, model.apiCode, model.provider, JSON.stringify(parametres),
    JSON.stringify({ system: d.system ?? null, messages }), avertissements.length ? JSON.stringify(avertissements) : null, d.cle ?? null)
    .first<LigneDemande>();
  if (!ligne) throw new Error('ia_demandes : insertion sans ligne rendue');

  try {
    await c.env.IA_FILE.send({ numero: ligne.numero });
  } catch (e) {
    // La demande ne partira jamais : elle se clôt, et compte quand même — elle a été lancée.
    await c.env.DB.prepare("UPDATE ia_demandes SET statut = 'echouee', fin_at = ?, erreur = ? WHERE numero = ?")
      .bind(Date.now(), 'La file d’attente a refusé la demande.', ligne.numero).run();
    console.error(`ia_demandes n° ${ligne.numero} : mise en file impossible`, e instanceof Error ? e.name : 'erreur');
    throw new Refus('La file d’attente a refusé la demande : rien n’est parti chez le fournisseur. Réessayer.', 409);
  }
  return c.json({ ...versSortie(ligne, false), existante: false, jour: { appels: jour.appels + 1, coutUsd: jour.coutUsd }, plafonds }, 201);
});

/** 1 requête. */
iaMcp.get('/demandes/:numero', async (c) => {
  const numero = Number(c.req.param('numero'));
  if (!Number.isInteger(numero) || numero < 1) throw new Refus('Numéro de demande invalide.', 400);
  const ligne = await c.env.DB.prepare('SELECT * FROM ia_demandes WHERE numero = ?').bind(numero).first<LigneDemande>();
  if (!ligne) throw new Refus(`Aucune demande n° ${numero}.`, 404);
  return c.json(versSortie(ligne, true));
});

/**
 * Le coût OpenRouter qui manque, retrouvé par l'identifiant de génération :
 * OpenRouter le rend après coup, quand la réponse ne le portait pas.
 * Au plus `max` appels sortants et autant d'écritures.
 */
const completerCouts = async (env: Env, lignes: LigneDemande[], max = 5): Promise<void> => {
  const manquants = lignes.filter((l) => l.provider === 'openrouter' && l.cout_usd === null && l.generation_id && l.fin_at).slice(0, max);
  if (!manquants.length) return;
  const cle = await resolveApiKey(env, 'openrouter');
  if (!cle) return;
  await Promise.all(manquants.map(async (l) => {
    try {
      const res = await fetch(`${OPENROUTER_BASE_URL}/generation?id=${encodeURIComponent(l.generation_id!)}`, {
        headers: { Authorization: `Bearer ${cle}` }, signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return;
      const corps: any = await res.json();
      const cout = corps?.data?.total_cost;
      if (typeof cout !== 'number' || !Number.isFinite(cout)) return;
      const raisonnement = typeof corps?.data?.native_tokens_reasoning === 'number' ? corps.data.native_tokens_reasoning : null;
      await env.DB.prepare('UPDATE ia_demandes SET cout_usd = ?, jetons_raisonnement = COALESCE(jetons_raisonnement, ?) WHERE numero = ?')
        .bind(cout, raisonnement, l.numero).run();
      l.cout_usd = cout;
      l.jetons_raisonnement ??= raisonnement;
    } catch {
      /* un renseignement : il manquera encore, voilà tout */
    }
  }));
};

const JOURNAL_MAX_MS = 7 * JOUR_MS;

/** Purge (lot), 1 lecture, au plus 5 compléments. Jamais le contenu. */
iaMcp.get('/journal', async (c) => {
  const maintenant = Date.now();
  const depuisBrut = Number(c.req.query('depuis') ?? maintenant - JOUR_MS);
  const depuis = Number.isFinite(depuisBrut) ? Math.max(depuisBrut, maintenant - JOURNAL_MAX_MS) : maintenant - JOUR_MS;
  await purgerIa(c.env, maintenant);
  const { results } = await c.env.DB.prepare('SELECT * FROM ia_demandes WHERE created_at > ? ORDER BY numero DESC LIMIT 200')
    .bind(depuis).all<LigneDemande>();
  await completerCouts(c.env, results);
  return c.json({ depuis, items: results.map((l) => versSortie(l, false)), jour: await consommationDuJour(c.env), plafonds: plafondsMcp(c.env) });
});

// ── Le consommateur de la file ─────────────────────────────────────────────

/**
 * Exécute une demande. Appelé par le gestionnaire `queue` du Worker, une
 * demande par invocation : la file accorde 15 minutes de temps réel à chacune.
 *
 * La demande ne se prend qu'en passant de `en_attente` à `en_cours`, en une
 * écriture : une livraison répétée par la file ne rappelle jamais le
 * fournisseur. Rien du contenu ne part dans les journaux du Worker.
 *
 * 4 requêtes D1 : prendre, lire, clore, mesurer.
 */
export const executerDemande = async (env: Env, numero: number): Promise<void> => {
  const debut = Date.now();
  const prise = await env.DB.prepare("UPDATE ia_demandes SET statut = 'en_cours', debut_at = ? WHERE numero = ? AND statut = 'en_attente'")
    .bind(debut, numero).run();
  if (!prise.meta.changes) return;
  const l = await env.DB.prepare('SELECT * FROM ia_demandes WHERE numero = ?').bind(numero).first<LigneDemande>();
  if (!l || !l.contenu) return;

  const parametres = JSON.parse(l.parametres) as { effort: keyof typeof EFFORTS | null; maxTokens: number | null; json: boolean };
  const contenu = JSON.parse(l.contenu) as { system: string | null; messages: { role: 'user' | 'assistant'; content: string }[] };
  const mesurer = (ok: boolean, duree: number, usage: { entree: number | null; sortie: number | null; coutUsd: number | null } | null, erreur: string | null) =>
    env.DB.prepare(
      `INSERT INTO mesures_ia (id, action, format, model_id, model_label, provider, prompt_tokens, completion_tokens, cost_usd,
                               duree_ms, feuille_car, ok, erreur, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    ).bind(newId(), ACTION_MCP, l.modele_id, l.modele_libelle, l.provider, usage?.entree ?? null, usage?.sortie ?? null,
      usage?.coutUsd ?? null, duree, ok ? 1 : 0, erreur, Date.now()).run().catch(() => undefined);

  try {
    const adaptateur = await resolve(l.provider, env);
    const r = await adaptateur.chat({
      model: l.api_code, system: contenu.system ?? undefined, messages: contenu.messages, json: parametres.json, brut: true,
      ...(parametres.effort ? { effort: EFFORTS[parametres.effort] } : {}),
      ...(parametres.maxTokens ? { maxTokens: parametres.maxTokens } : {}),
    });
    const duree = Date.now() - debut;
    const raw: any = r.raw;
    const generation = typeof raw?.id === 'string' ? raw.id : null;
    await env.DB.prepare(
      `UPDATE ia_demandes SET statut = 'finie', fin_at = ?, reponse = ?, jetons_entree = ?, jetons_sortie = ?, jetons_raisonnement = ?,
              cout_usd = ?, duree_ms = ?, generation_id = ? WHERE numero = ?`,
    ).bind(Date.now(), r.text, r.usage.entree, r.usage.sortie, r.usage.raisonnement ?? null, r.usage.coutUsd, duree, generation, numero).run();
    await mesurer(true, duree, r.usage, null);
  } catch (e) {
    const duree = Date.now() - debut;
    const message = e instanceof Error ? e.message : 'Le fournisseur IA n’a pas répondu.';
    await env.DB.prepare("UPDATE ia_demandes SET statut = 'echouee', fin_at = ?, duree_ms = ?, erreur = ? WHERE numero = ?")
      .bind(Date.now(), duree, `${l.modele_libelle} (${l.provider}) : ${message}`, numero).run();
    await mesurer(false, duree, null, message);
  }
};

/**
 * Le ménage, en un lot : les demandes perdues deviennent `expiree`, contenu
 * et réponse s'effacent 24 heures après la fin, les pièces expirées partent,
 * les lignes de plus de 30 jours aussi. 1 lot de 4 requêtes.
 */
export const purgerIa = async (env: Env, maintenant: number): Promise<void> => {
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE ia_demandes SET statut = 'expiree', fin_at = ?, erreur = COALESCE(erreur, 'Aucun résultat au bout de 20 minutes : la demande est perdue.')
       WHERE statut IN ('en_attente', 'en_cours') AND created_at < ?`,
    ).bind(maintenant, maintenant - EXPIRATION_MS),
    env.DB.prepare('UPDATE ia_demandes SET contenu = NULL, reponse = NULL, efface_at = ? WHERE efface_at IS NULL AND fin_at IS NOT NULL AND fin_at < ?')
      .bind(maintenant, maintenant - JOUR_MS),
    env.DB.prepare('DELETE FROM ia_pieces WHERE expire_at <= ?').bind(maintenant),
    env.DB.prepare('DELETE FROM ia_demandes WHERE created_at < ?').bind(maintenant - 30 * JOUR_MS),
  ]);
};

/** Pour Réglages → Coûts et durées : les demandes des 24 dernières heures, par issue. 1 requête. */
export const resumeDemandesMcp = async (env: Env) => {
  const ligne = await env.DB.prepare(
    `SELECT COUNT(*) AS lancees,
            SUM(CASE WHEN statut = 'finie' THEN 1 ELSE 0 END) AS finies,
            SUM(CASE WHEN statut IN ('echouee', 'expiree') THEN 1 ELSE 0 END) AS echouees,
            SUM(CASE WHEN statut IN ('en_attente', 'en_cours') THEN 1 ELSE 0 END) AS en_cours
     FROM ia_demandes WHERE created_at > ?`,
  ).bind(Date.now() - JOUR_MS).first<Record<string, number | null>>();
  return {
    lancees: Number(ligne?.lancees ?? 0), finies: Number(ligne?.finies ?? 0),
    echouees: Number(ligne?.echouees ?? 0), enCours: Number(ligne?.en_cours ?? 0),
  };
};
