/**
 * Les modèles d'IA de la console, depuis une conversation — décision du
 * 02/12/2026 (decisions/2026-12-02-modeles-ia.md).
 *
 * Claude Code ou Cowork demande un deuxième avis, une relecture, une
 * comparaison, à un modèle PRÉCIS — GPT, Gemini, Mistral, un autre Claude —
 * avec les clés et le catalogue que Florent a déjà réglés dans la console. Ce
 * serveur ne voit jamais une clé : il passe par l'API de la console, avec son
 * jeton (console.ts), sur deux routes qui lui sont propres
 * (workers/api/src/routes/ia-mcp.ts). La console choisit l'adaptateur d'après
 * la ligne du catalogue, appelle, mesure.
 *
 * LES GARDE-FOUS, et où ils vivent :
 *   - la case « Interroger les modèles » (`ia:appeler`) : sans elle, rien ne
 *     part — un appel dépense des crédits, il n'est pas une lecture ;
 *   - la taille : 200 000 caractères par demande, consigne comprise, vérifiés
 *     ici pour un refus immédiat, et revérifiés par la console, qui fait foi ;
 *   - le volume : un plafond d'appels et un plafond en dollars sur 24 heures,
 *     tenus par la CONSOLE, qui compte dans sa table de mesures — un seul
 *     journal, celui que Réglages → Mesures affiche déjà, sous l'action `MCP` ;
 *   - la réponse rendue à Claude : coupée à 50 000 caractères, et le dit.
 *
 * Pas d'aperçu en deux temps : une demande ne modifie rien, elle coûte. Le
 * plafond en dollars borne ce qu'une boucle peut dépenser.
 */
import { z } from 'zod';
import { appelerConsole } from './console';
import { exigerAppelIa } from './ecriture';
import { ECRITURE, LECTURE, outil, texte } from './outil';
import { Refus } from './refus';

/** Les mêmes bornes que la console (routes/ia-mcp.ts) : elle fait foi, on refuse ici plus tôt. */
const BORNES = { consigne: 50_000, total: 200_000, messages: 50 };
const MAX_REPONSE = 50_000;

type Usage = { entree: number | null; sortie: number | null; coutUsd: number | null };
type Jour = { appels: number; coutUsd: number; sansPrix: number };
type Plafonds = { appels: number; coutUsd: number };
type Modele = {
  id: string; name: string; apiCode: string; provider: string; vendor: string | null; cost: string | null;
  strengths: string | null; bestUseCases: string | null; textQuality: string | null; isDefault: boolean;
  familles: string[]; cle: boolean;
};

/** Les espaces insécables de fr-FR deviennent des espaces : Claude recopie ces nombres, et un U+202F s'y perd ou s'y glisse. */
const fr = (n: number, o: Intl.NumberFormatOptions = {}) => n.toLocaleString('fr-FR', o).replace(/[\u202f\u00a0]/g, ' ');
const dollars = (n: number) => `${fr(n, { minimumFractionDigits: 2, maximumFractionDigits: n > 0 && n < 1 ? 4 : 2 })} $`;
const entier = (n: number) => fr(n);

const consommation = (jour: Jour, plafonds: Plafonds) =>
  `Sur 24 heures, les appels de Claude : ${entier(jour.appels)} sur ${entier(plafonds.appels)}, ${dollars(jour.coutUsd)} sur ${dollars(plafonds.coutUsd)}` +
  (jour.sansPrix ? ` — plus ${entier(jour.sansPrix)} appel${jour.sansPrix > 1 ? 's' : ''} dont le fournisseur ne dit pas le prix.` : '.');

// ── ia_modeles_lister ────────────────────────────────────────────────────

const lister = outil({
  name: 'ia_modeles_lister',
  domaine: 'ia',
  title: 'Lister les modèles',
  description:
    'Liste les modèles de TEXTE réglés dans la console (gestion.luminose.fr → Réglages → Modèles IA) : nom, identifiant, ' +
    'fournisseur (openrouter, anthropic, openai, onemin), code d’API, coût, forces, usages, qualité d’écriture notés par Florent, ' +
    'les familles de la console qui s’en servent, et si une clé est posée pour son fournisseur. Rend aussi la consommation des ' +
    'appels de Claude sur 24 heures et ses plafonds. Lecture seule, gratuite.\n\n' +
    'À appeler avant ia_demander quand on ne connaît pas le nom exact du modèle. Un modèle sans clé ne répondra pas.',
  schema: z.object({}).strict(),
  annotations: LECTURE,
  async executer(_args, env) {
    const { items, jour, plafonds } = await appelerConsole<{ items: Modele[]; jour: Jour; plafonds: Plafonds }>(env, '/api/ai/mcp/modeles');
    if (items.length === 0) return texte(`Aucun modèle de texte au catalogue de la console. ${consommation(jour, plafonds)}`);
    const lignes = items.map((m) => {
      const etat = [
        m.provider, `code ${m.apiCode}`, m.vendor ? `éditeur ${m.vendor}` : null,
        m.cle ? 'clé posée' : 'SANS CLÉ — ne répondra pas', m.isDefault ? 'modèle par défaut' : null,
        m.familles.length ? `famille${m.familles.length > 1 ? 's' : ''} : ${m.familles.join(', ')}` : null,
      ].filter(Boolean).join(' · ');
      const fiche = [
        m.cost ? `coût : ${m.cost}` : null, m.textQuality ? `écriture : ${m.textQuality}` : null,
        m.strengths ? `forces : ${m.strengths}` : null, m.bestUseCases ? `usages : ${m.bestUseCases}` : null,
      ].filter(Boolean).join(' · ');
      return `- « ${m.name} » — id ${m.id} — ${etat}${fiche ? `\n  ${fiche}` : ''}`;
    });
    return texte([`${items.length} modèle${items.length > 1 ? 's' : ''} de texte au catalogue.`, ...lignes, '', consommation(jour, plafonds)].join('\n'));
  },
});

// ── ia_demander ──────────────────────────────────────────────────────────

const MESSAGE = z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(BORNES.total) });

const demander = outil({
  name: 'ia_demander',
  domaine: 'ia',
  title: 'Interroger un modèle',
  description:
    'Envoie une demande à UN modèle précis du catalogue de la console, et rend sa réponse telle quelle — pour un deuxième avis, ' +
    'une relecture par un autre modèle, une comparaison de styles. La clé du fournisseur reste dans la console : ce serveur ne la ' +
    'voit pas.\n\n' +
    'modele : l’identifiant, le code d’API ou le nom exact d’un modèle du catalogue (ia_modeles_lister) — ou, hors du catalogue, ' +
    'n’importe quel code OpenRouter, éditeur/modèle (google/gemini-3-pro, openai/gpt-5.2…, liste sur openrouter.ai/models), qui part ' +
    'chez OpenRouter avec la clé de la console. Un nom en clair (« Gemini 4 argon ») se traduit d’abord en code. prompt : la demande, OU messages ' +
    'pour une conversation à plusieurs tours (le dernier est de l’utilisateur). consigne : le prompt système, facultatif. Le modèle ' +
    'ne reçoit RIEN d’autre — ni le corpus, ni la conversation en cours : tout ce qu’il doit lire est dans la demande.\n\n' +
    'Chaque appel dépense des crédits chez le fournisseur. 200 000 caractères au plus par demande ; la console plafonne le nombre ' +
    'd’appels et la dépense sur 24 heures, et l’appel se mesure dans Réglages → Mesures, à la ligne MCP. ' +
    'Exige la case « Interroger les modèles » du consentement.',
  schema: z.object({
    modele: z.string().trim().min(1).max(200).describe('Identifiant, code d’API ou nom exact au catalogue (ia_modeles_lister), ou code OpenRouter éditeur/modèle.'),
    prompt: z.string().max(BORNES.total).optional().describe('La demande, en un message.'),
    messages: z.array(MESSAGE).min(1).max(BORNES.messages).optional()
      .describe('À la place de prompt : une conversation, dans l’ordre, terminée par un message user.'),
    consigne: z.string().max(BORNES.consigne).optional().describe('Le prompt système.'),
    json: z.boolean().optional().describe('Demander une sortie JSON stricte, quand le fournisseur sait le faire.'),
  }).strict(),
  annotations: ECRITURE,
  async executer({ modele, prompt, messages, consigne, json }, env, contexte) {
    exigerAppelIa(contexte);
    if ((prompt === undefined) === (messages === undefined)) throw new Refus('Donner prompt, ou messages — l’un des deux, pas les deux.');
    const tours = messages ?? [{ role: 'user' as const, content: prompt! }];
    if (!tours.some((m) => m.content.trim())) throw new Refus('La demande est vide : au moins un message doit porter du contenu.');
    if (tours[tours.length - 1].role !== 'user') throw new Refus('Le dernier message doit être de l’utilisateur (role « user ») : c’est à lui que le modèle répond.');
    const taille = (consigne?.length ?? 0) + tours.reduce((n, m) => n + m.content.length, 0);
    if (taille > BORNES.total) {
      throw new Refus(`La demande fait ${entier(taille)} caractères, consigne comprise : ${entier(BORNES.total)} au plus. Rien n’est parti.`);
    }

    const r = await appelerConsole<{
      text: string; modele: { id: string | null; name: string; provider: string; apiCode: string; horsCatalogue?: boolean }; usage: Usage; dureeMs: number;
      jour: Jour; plafonds: Plafonds;
    }>(env, '/api/ai/mcp', {
      methode: 'POST',
      corps: { modele, messages: tours, ...(consigne !== undefined ? { system: consigne } : {}), ...(json !== undefined ? { json } : {}) },
    });

    const u = r.usage;
    const decompte = [
      u.entree !== null ? `${entier(u.entree)} jetons en entrée` : null,
      u.sortie !== null ? `${entier(u.sortie)} en sortie` : null,
      u.coutUsd !== null ? dollars(u.coutUsd) : 'prix non déclaré par le fournisseur',
      `${fr(r.dureeMs / 1000, { maximumFractionDigits: 1 })} s`,
    ].filter(Boolean).join(', ');
    const reponse = r.text.length > MAX_REPONSE
      ? `${r.text.slice(0, MAX_REPONSE)}\n\n[… coupé à ${entier(MAX_REPONSE)} caractères sur ${entier(r.text.length)}]`
      : r.text;
    return texte([
      `Réponse de « ${r.modele.name} » (${r.modele.provider}${r.modele.horsCatalogue ? ', hors du catalogue' : `, ${r.modele.apiCode}`}) — ${decompte}.`,
      consommation(r.jour, r.plafonds),
      '',
      '---',
      '',
      reponse,
    ].join('\n'));
  },
});

export const OUTILS_IA = [lister, demander] as const;
