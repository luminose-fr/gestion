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
 *
 * EN DIFFÉRÉ depuis le 02/12/2026 (SPEC §7.1) : la console range la demande
 * et l'exécute par une file ; `ia_demander` relit son état jusqu'à
 * IA_ATTENTE_S (150 s), nettement sous les 230 s après lesquels le client MCP
 * abandonne, puis rend le numéro, que `ia_resultat` relit. Une `cle` permet
 * de relancer sans payer deux fois ; `ia_journal` dit ce qu'est devenu un
 * appel ; les pièces évitent de recopier un document dans chaque demande.
 */
import { z } from 'zod';
import { appelerConsole } from './console';
import { exigerAppelIa } from './ecriture';
import { DESTRUCTIF, ECRITURE, LECTURE, idempotent, outil, texte } from './outil';
import { Refus } from './refus';
import type { Env } from './env';

/**
 * Les bornes des champs. La taille totale, pièces comprises, est un réglage de
 * la CONSOLE (MCP_IA_TAILLE_MAX) : elle seule sait ce que pèsent les pièces.
 */
const BORNES = { consigne: 100_000, champ: 2_000_000, messages: 50, pieces: 20 };
/** La plus longue réponse rendue en une fois ; la suite se lit avec `ia_resultat`, `a_partir_de`. */
const MAX_REPONSE = 50_000;

type Usage = { entree: number | null; sortie: number | null; raisonnement?: number | null; coutUsd: number | null };
type Jour = { appels: number; coutUsd: number; sansPrix: number };
type Plafonds = { appels: number; coutUsd: number; taille?: number };
type Demande = {
  numero: number; statut: 'en_attente' | 'en_cours' | 'finie' | 'echouee' | 'expiree';
  createdAt: number; debutAt: number | null; finAt: number | null;
  modele: { id: string | null; name: string; apiCode: string; provider: string };
  usage: Usage; dureeMs: number | null; generationId: string | null; erreur: string | null; avertissements: string[];
  reponse?: string | null; effacee?: boolean; existante?: boolean;
};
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

// ── Dire une demande ─────────────────────────────────────────────────────

const STATUTS = { en_attente: 'en attente', en_cours: 'en cours', finie: 'finie', echouee: 'échouée', expiree: 'expirée' } as const;
const heure = (ms: number) => new Date(ms).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const jourHeure = (ms: number) => new Date(ms).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const secondes = (ms: number) => `${fr(ms / 1000, { maximumFractionDigits: 1 })} s`;

const decompte = (d: Demande) => [
  d.usage.entree !== null ? `${entier(d.usage.entree)} jetons en entrée` : null,
  d.usage.sortie !== null ? `${entier(d.usage.sortie)} en sortie${d.usage.raisonnement ? ` dont ${entier(d.usage.raisonnement)} de raisonnement` : ''}` : null,
  d.usage.coutUsd !== null ? dollars(d.usage.coutUsd) : (d.statut === 'finie' ? 'prix non déclaré par le fournisseur' : null),
  d.dureeMs !== null ? secondes(d.dureeMs) : null,
].filter(Boolean).join(', ');

const nommer = (d: Demande) => `« ${d.modele.name} » (${d.modele.provider}${d.modele.id === null ? ', hors du catalogue' : `, ${d.modele.apiCode}`})`;

/** Une demande finie : l'en-tête, puis la réponse — en entier jusqu'à MAX_REPONSE, la suite par `a_partir_de`. */
const direFinie = (d: Demande, depuis = 0): string => {
  const avert = d.avertissements.length ? [`Attention : ${d.avertissements.join(' ; ')}.`] : [];
  if (d.effacee || d.reponse === null || d.reponse === undefined) {
    return [`Demande n° ${d.numero} — ${nommer(d)} — finie, ${decompte(d)}.`, ...avert,
      'Sa réponse a été effacée : la console ne la garde que 24 heures après la fin du travail.'].join('\n');
  }
  const total = d.reponse.length;
  const morceau = d.reponse.slice(depuis, depuis + MAX_REPONSE);
  const suite = depuis + MAX_REPONSE < total
    ? `\n\n[… coupé à ${entier(depuis + MAX_REPONSE)} caractères sur ${entier(total)} — la suite : ia_resultat, numero ${d.numero}, a_partir_de ${depuis + MAX_REPONSE}]`
    : '';
  return [
    `Réponse de ${nommer(d)} — demande n° ${d.numero} — ${decompte(d)}.`, ...avert,
    ...(depuis ? [`(à partir du caractère ${entier(depuis)})`] : []),
    '', '---', '', `${morceau}${suite}`,
  ].join('\n');
};

/** Ce qu'on dit d'une demande pas encore finie, ou qui ne le sera pas. */
const direEtat = (d: Demande): string => {
  if (d.statut === 'echouee' || d.statut === 'expiree') {
    return `Demande n° ${d.numero} — ${nommer(d)} — ${STATUTS[d.statut]}${d.dureeMs !== null ? ` au bout de ${secondes(d.dureeMs)}` : ''} : ${d.erreur ?? 'sans message'}.` +
      ' Elle compte dans le plafond du jour. Relancer avec une nouvelle `cle` si elle doit l’être.';
  }
  return `Demande n° ${d.numero} — ${nommer(d)} — ${STATUTS[d.statut]}, lancée à ${heure(d.createdAt)}` +
    `${d.debutAt ? `, prise à ${heure(d.debutAt)}` : ''}. La relire avec ia_resultat, numero ${d.numero} : la réponse y sera dès qu’elle est prête.`;
};

const dire = (d: Demande, depuis = 0) => (d.statut === 'finie' ? direFinie(d, depuis) : direEtat(d));

const lireDemande = (env: Env, numero: number) => appelerConsole<Demande>(env, `/api/ai/mcp/demandes/${numero}`);

/** IA_ATTENTE_S et son pas, en millisecondes. Le pas est tel que l'attente ne fasse jamais plus de 30 relectures : un appel MCP en a 50. */
const attente = (env: Env) => {
  const total = Number(env.IA_ATTENTE_S ?? 150);
  const pas = Number(env.IA_ATTENTE_PAS_S ?? 5);
  const totalMs = Number.isFinite(total) && total >= 0 ? total * 1000 : 150_000;
  const pasMs = Math.max(Number.isFinite(pas) && pas > 0 ? pas * 1000 : 5000, totalMs / 30);
  return { totalMs, pasMs };
};
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── ia_demander ──────────────────────────────────────────────────────────

const MESSAGE = z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(BORNES.champ) });

const demander = outil({
  name: 'ia_demander',
  domaine: 'ia',
  title: 'Interroger un modèle',
  description:
    'Envoie une demande à UN modèle précis, et rend sa réponse telle quelle — un deuxième avis, une relecture par un autre modèle. ' +
    'La clé du fournisseur reste dans la console. Le modèle ne lit QUE ce que la demande contient : ni le corpus, ni cette conversation.\n\n' +
    'modele : identifiant, code d’API ou nom exact au catalogue (ia_modeles_lister), ou n’importe quel code OpenRouter éditeur/modèle ' +
    '(google/gemini-3-pro… ; un nom en clair se traduit d’abord en code). prompt, OU messages (le dernier est de l’utilisateur). ' +
    'consigne : le prompt système. pieces : des identifiants de ia_piece_deposer, placés dans l’ordre devant le prompt. ' +
    'effort : bas, moyen ou haut, pour un modèle qui raisonne (OpenRouter seulement ; ailleurs la réponse dit qu’il n’est pas transmis). ' +
    'max_tokens : la longueur maximale, raisonnement compris.\n\n' +
    'La demande s’exécute EN DIFFÉRÉ : l’outil attend sa réponse jusqu’à 150 s, sinon il rend son numéro — la relire ensuite avec ' +
    'ia_resultat, sans la relancer. Pour un long document ou un modèle qui raisonne : déposer le document avec ia_piece_deposer, lancer ' +
    'avec attendre = false, relire avec ia_resultat. Toujours donner une cle (un mot court et unique par demande) : après une coupure, ' +
    'la même cle rend la même demande au lieu d’en payer une seconde. ia_journal dit ce qu’est devenu un appel.\n\n' +
    'Chaque demande dépense des crédits. La console plafonne la taille (pièces comprises), le nombre d’appels et la dépense sur 24 heures. ' +
    'Exige la case « Interroger les modèles » du consentement.',
  schema: z.object({
    modele: z.string().trim().min(1).max(200).describe('Identifiant, code d’API ou nom exact au catalogue (ia_modeles_lister), ou code OpenRouter éditeur/modèle.'),
    prompt: z.string().max(BORNES.champ).optional().describe('La demande, en un message.'),
    messages: z.array(MESSAGE).min(1).max(BORNES.messages).optional()
      .describe('À la place de prompt : une conversation, dans l’ordre, terminée par un message user.'),
    consigne: z.string().max(BORNES.consigne).optional().describe('Le prompt système.'),
    pieces: z.array(z.string().min(1).max(100)).max(BORNES.pieces).optional()
      .describe('Identifiants de pièces déposées (ia_piece_deposer), placées dans cet ordre devant le prompt.'),
    effort: z.enum(['bas', 'moyen', 'haut']).optional().describe('Effort de raisonnement. Absent : le défaut du fournisseur.'),
    max_tokens: z.number().int().min(1).max(200_000).optional().describe('Longueur maximale de la réponse, raisonnement compris.'),
    cle: z.string().trim().min(1).max(200).optional()
      .describe('Clé d’idempotence : la même dans les 24 heures rend la même demande, sans second appel au fournisseur.'),
    attendre: z.boolean().default(true).describe('false : rendre le numéro tout de suite, sans attendre la réponse.'),
    json: z.boolean().optional().describe('Demander une sortie JSON stricte, quand le fournisseur sait le faire.'),
  }).strict(),
  annotations: ECRITURE,
  async executer({ modele, prompt, messages, consigne, pieces, effort, max_tokens, cle, attendre, json }, env, contexte) {
    exigerAppelIa(contexte);
    if ((prompt === undefined) === (messages === undefined)) throw new Refus('Donner prompt, ou messages — l’un des deux, pas les deux.');
    const tours = messages ?? [{ role: 'user' as const, content: prompt! }];
    if (!tours.some((m) => m.content.trim())) throw new Refus('La demande est vide : au moins un message doit porter du contenu.');
    if (tours[tours.length - 1].role !== 'user') throw new Refus('Le dernier message doit être de l’utilisateur (role « user ») : c’est à lui que le modèle répond.');

    const cree = await appelerConsole<Demande & { jour?: Jour; plafonds?: Plafonds }>(env, '/api/ai/mcp', {
      methode: 'POST',
      corps: {
        modele, messages: tours,
        ...(consigne !== undefined ? { system: consigne } : {}),
        ...(json !== undefined ? { json } : {}),
        ...(pieces?.length ? { pieces } : {}),
        ...(effort ? { effort } : {}),
        ...(max_tokens ? { maxTokens: max_tokens } : {}),
        ...(cle ? { cle } : {}),
      },
    });
    const deja = cree.existante ? `La clé « ${cle} » désigne une demande déjà lancée : rien n’est reparti.\n` : '';
    const avert = cree.avertissements.length ? `Attention : ${cree.avertissements.join(' ; ')}.\n` : '';
    if (cree.statut === 'finie' && cree.existante) return texte(deja + dire(await lireDemande(env, cree.numero)));
    if (!attendre) {
      return texte(`${deja}${avert}Demande n° ${cree.numero} lancée — ${nommer(cree)}. La relire avec ia_resultat, numero ${cree.numero}.`);
    }

    const { totalMs, pasMs } = attente(env);
    const fin = Date.now() + totalMs;
    let d: Demande = cree;
    while (d.statut === 'en_attente' || d.statut === 'en_cours') {
      if (Date.now() + pasMs > fin) {
        return texte(`${deja}${avert}Demande n° ${d.numero} — ${nommer(d)} — ${STATUTS[d.statut]} au bout de ${secondes(totalMs)}. ` +
          `Elle continue dans la console : la relire avec ia_resultat, numero ${d.numero}, sans la relancer.`);
      }
      await dormir(pasMs);
      d = await lireDemande(env, d.numero);
    }
    return texte(deja + dire(d));
  },
});

// ── ia_resultat ──────────────────────────────────────────────────────────

const resultat = outil({
  name: 'ia_resultat',
  domaine: 'ia',
  title: 'Relire une demande',
  description:
    'Relit une demande lancée par ia_demander, par son numéro : son statut (en attente, en cours, finie, échouée, expirée) ; sa réponse ' +
    'si elle est prête ; jetons, raisonnement, coût, durée. Lecture seule, gratuite — ne relance rien. Une réponse de plus de 50 000 ' +
    'caractères se lit par morceaux, avec a_partir_de. La réponse est effacée 24 heures après la fin du travail.',
  schema: z.object({
    numero: z.number().int().min(1),
    a_partir_de: z.number().int().min(0).default(0).describe('Le caractère à partir duquel lire la réponse.'),
  }).strict(),
  annotations: LECTURE,
  async executer({ numero, a_partir_de }, env) {
    return texte(dire(await lireDemande(env, numero), a_partir_de));
  },
});

// ── ia_journal ───────────────────────────────────────────────────────────

const journal = outil({
  name: 'ia_journal',
  domaine: 'ia',
  title: 'Journal des demandes',
  description:
    'Les demandes aux modèles des dernières 24 heures (jusqu’à 7 jours avec heures), une ligne chacune : numéro, heure, modèle, statut, ' +
    'durée, jetons, coût, identifiant de génération du fournisseur, erreur. Jamais le contenu. Pour savoir ce qu’est devenu un appel ' +
    'coupé côté client : s’il a tourné, s’il a coûté. Lecture seule, gratuite.',
  schema: z.object({ heures: z.number().int().min(1).max(168).default(24) }).strict(),
  annotations: LECTURE,
  async executer({ heures }, env) {
    const r = await appelerConsole<{ items: Demande[]; jour: Jour; plafonds: Plafonds }>(env, `/api/ai/mcp/journal?depuis=${Date.now() - heures * 3_600_000}`);
    if (!r.items.length) return texte(`Aucune demande sur les ${heures} dernières heures. ${consommation(r.jour, r.plafonds)}`);
    const lignes = r.items.map((d) => {
      const detail = [decompte(d), d.generationId ? `génération ${d.generationId}` : null, d.erreur ? `erreur : ${d.erreur}` : null]
        .filter(Boolean).join(' · ');
      return `- n° ${d.numero} — ${jourHeure(d.createdAt)} — ${d.modele.name} (${d.modele.provider}) — ${STATUTS[d.statut]}${detail ? ` — ${detail}` : ''}`;
    });
    return texte([`${r.items.length} demande${r.items.length > 1 ? 's' : ''} sur les ${heures} dernières heures, la plus récente d’abord :`, ...lignes, '',
      consommation(r.jour, r.plafonds)].join('\n'));
  },
});

// ── Les pièces ───────────────────────────────────────────────────────────

const deposer = outil({
  name: 'ia_piece_deposer',
  domaine: 'ia',
  title: 'Déposer une pièce',
  description:
    'Dépose un texte dans la console une fois, pour le citer dans plusieurs demandes (ia_demander, pieces) sans le recopier. ' +
    'Rend son identifiant et sa taille. La pièce vit 24 heures. N’y déposer que ce qui a été relu : aucune donnée de client.',
  schema: z.object({ titre: z.string().trim().min(1).max(200), texte: z.string().min(1).max(BORNES.champ) }).strict(),
  annotations: ECRITURE,
  async executer({ titre, texte: contenu }, env, contexte) {
    exigerAppelIa(contexte);
    const p = await appelerConsole<{ id: string; titre: string; taille: number; expireAt: number }>(env, '/api/ai/mcp/pieces', {
      methode: 'POST', corps: { titre, texte: contenu },
    });
    return texte(`Pièce déposée : ${p.id} — « ${p.titre} », ${entier(p.taille)} caractères, jusqu’au ${jourHeure(p.expireAt)}.`);
  },
});

const listerPieces = outil({
  name: 'ia_pieces_lister',
  domaine: 'ia',
  title: 'Lister les pièces',
  description: 'Les pièces déposées encore valables : identifiant, titre, taille, expiration. Jamais le texte. Lecture seule.',
  schema: z.object({}).strict(),
  annotations: LECTURE,
  async executer(_args, env) {
    const { items } = await appelerConsole<{ items: { id: string; titre: string; taille: number; expireAt: number }[] }>(env, '/api/ai/mcp/pieces');
    if (!items.length) return texte('Aucune pièce déposée.');
    return texte(items.map((p) => `- ${p.id} — « ${p.titre} », ${entier(p.taille)} caractères, jusqu’au ${jourHeure(p.expireAt)}`).join('\n'));
  },
});

const supprimerPiece = outil({
  name: 'ia_piece_supprimer',
  domaine: 'ia',
  title: 'Supprimer une pièce',
  description: 'Supprime une pièce déposée, avant ses 24 heures. Une demande déjà lancée garde ce qu’elle a reçu.',
  schema: z.object({ id: z.string().min(1).max(100).regex(/^[A-Za-z0-9-]+$/, 'identifiant de pièce') }).strict(),
  annotations: idempotent(DESTRUCTIF),
  async executer({ id }, env, contexte) {
    exigerAppelIa(contexte);
    await appelerConsole(env, `/api/ai/mcp/pieces/${encodeURIComponent(id)}`, { methode: 'DELETE' });
    return texte(`Pièce ${id} supprimée.`);
  },
});

export const OUTILS_IA = [lister, demander, resultat, journal, deposer, listerPieces, supprimerPiece] as const;
