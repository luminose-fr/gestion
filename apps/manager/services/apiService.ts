/**
 * Client de l'API D1 — remplace notionService (1040 lignes).
 *
 * Il ne reste presque rien : plus d'introspection de schéma, plus de moteur
 * rich-text, plus de découpe à 2000 caractères, plus de balayage
 * d'identifiants pour détecter les suppressions. Une colonne est une colonne.
 *
 * Le jeton de session voyage en en-tête `X-Session-Token` (SPEC §7).
 */
import { WORKER_URL } from '../constants';
import { getSessionToken, signalerSession } from '../auth';
import * as Activite from './activityService';
import type {
  Content, Serie, AIModel, Generation, CoachSession, CoachMessage, EtatDeVue, VueId,
  ModeSuppressionSerie, MesureSynthese, QuotasReponse, SoldeOpenRouter,
  Transcription, MoteurTranscription,
  EtatMontage, PriseDistante, VisuelDistant, PriseDeclaree, RolePrise, ResumeMontages, ExportNote, ResumeFils,
  DeplacerContenuInput, ResultatDeplacement, SerieEtSesContenus,
} from '@luminose/shared';
import type { DetailDeplacement } from '@luminose/editorial';

/**
 * `temoin` NOMME l'opération dans la carte d'activité. Sans lui, la requête
 * reste anonyme : elle allume le filet de progression sous l'en-tête, sans
 * s'écrire nulle part. C'est le bon défaut — « PATCH /contents/… » n'apprend
 * rien, et un bandeau qui commente chaque frappe devient un bruit qu'on ignore.
 *
 * On ne nomme donc que ce qui est long ET demandé : lire le catalogue, préparer
 * une sauvegarde, créer un plan de série.
 */
const api = async <T>(
  path: string,
  init: RequestInit = {},
  temoin: Activite.Descripteur = {},
): Promise<T> => {
  const suivi = Activite.ouvrir(temoin);
  let abouti = false;
  try {
    const res = await fetch(`${WORKER_URL}/api${path}`, {
      ...init,
      credentials: 'same-origin',
      signal: init.signal ?? AbortSignal.timeout(path.includes('/parties/') || init.body instanceof Blob ? 15 * 60 * 1000 : 60_000),
      headers: {
        'Content-Type': 'application/json',
        'X-Session-Token': getSessionToken() ?? '',
        ...(init.headers ?? {}),
      },
    });
    signalerSession(res);

    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* réponse non-JSON */ }

    if (!res.ok) {
      // On remonte le message du serveur : c'est lui qui sait ce qui cloche.
      const detail = data?.error ?? text.slice(0, 200) ?? '';
      throw new Error(`Erreur ${res.status}${detail ? ` — ${detail}` : ''}`);
    }
    abouti = true;
    return data as T;
  } finally {
    suivi.fermer(abouti);
  }
};

const body = (payload: unknown) => ({ body: JSON.stringify(payload) });

// ── Contenus ─────────────────────────────────────────────────────────────

/**
 * Synchronisation (SPEC §8). Avec `since`, la réponse contient AUSSI les
 * lignes supprimées : c'est ce qui permet de purger le cache local sans
 * aucune requête supplémentaire.
 */
export const fetchContents = (since?: number) =>
  api<{ items: Content[]; syncedAt: number }>(
    since === undefined ? '/contents' : `/contents?since=${since}`
  );

/**
 * Ce qu'un contenu a coûté en IA (SPEC §2.6). `usd` à `null` = aucun appel
 * chiffré, ce qui n'est pas la même chose que gratuit ; `appelsSansPrix` dit
 * combien d'appels manquent au total.
 */
export interface CoutContenu {
  appels: number;
  tokensEntree: number | null;
  tokensSortie: number | null;
  usd: number | null;
  appelsSansPrix: number;
}

/** Le détail porte la session Coach assemblée ; la liste ne l'a pas. */
/**
 * Un geste de Florent, daté (SPEC §13.6) : un changement de statut, ou — v2.36 —
 * de série, que `nature` distingue et dont `texte` porte la phrase.
 */
export interface GesteDate {
  statut: string;
  avant: string;
  le: number;
  nature?: 'statut' | 'deplacement';
  detail?: DetailDeplacement | null;
  texte?: string | null;
}

export const fetchContent = (id: string) =>
  api<{ content: Content; coachSession: CoachSession; cout?: CoutContenu; gestes?: GesteDate[] }>(`/contents/${id}`);

export const createContent = (input: Partial<Content>) =>
  api<{ content: Content }>('/contents', { method: 'POST', ...body(input) });

export const updateContent = (id: string, input: Partial<Content>) =>
  api<{ content: Content }>(`/contents/${id}`, { method: 'PATCH', ...body(input) });

export const deleteContent = (id: string) =>
  api<{ deleted: boolean }>(`/contents/${id}`, { method: 'DELETE' });

/**
 * Changer un contenu de série, l'en sortir, ou le placer à un autre rang
 * (SPEC §3.3, v2.36). Les deux séries se renumérotent côté Worker : la réponse
 * les rend telles qu'elles sont après.
 */
export const deplacerContenu = (id: string, input: DeplacerContenuInput) =>
  api<ResultatDeplacement>(`/contents/${id}/deplacer`, { method: 'POST', ...body(input) });

/** Création en lot — le plan de série. Transactionnelle côté Worker. */
export const createContentsBatch = (items: Partial<Content>[]) =>
  api<{ items: Content[] }>(
    '/contents/batch',
    { method: 'POST', ...body({ items }) },
    { label: 'Création des publications', etape: `${items.length} au total` },
  );

// ── Séries ───────────────────────────────────────────────────────────────

export const fetchSeries = (since?: number) =>
  api<{ items: Serie[]; syncedAt: number }>(
    since === undefined ? '/series' : `/series?since=${since}`
  );

export const fetchSerie = (id: string) =>
  api<{ serie: Serie; contents: Content[] }>(`/series/${id}`);

export const createSerie = (input: Partial<Serie>) =>
  api<{ serie: Serie }>('/series', { method: 'POST', ...body(input) });

export const updateSerie = (id: string, input: Partial<Serie>) =>
  api<{ serie: Serie }>(`/series/${id}`, { method: 'PATCH', ...body(input) });

/** L'ordre complet d'une série (SPEC §3.3, v2.36) : tous ses contenus, une fois chacun. */
export const reordonnerSerie = (id: string, ids: string[]) =>
  api<SerieEtSesContenus>(`/series/${id}/reordonner`, { method: 'POST', ...body({ ids }) });

/**
 * `contenus` décide du sort des publications : détachées (défaut) ou supprimées
 * avec la série (SPEC §3.3). Le défaut est le geste sûr — la cascade se demande.
 */
export const deleteSerie = (id: string, contenus: ModeSuppressionSerie = 'detacher') =>
  api<{ deleted: boolean; detachedContents: number; deletedContents: number }>(
    `/series/${id}?contenus=${contenus}`, { method: 'DELETE' });

// ── Modèles IA ───────────────────────────────────────────────────────────

export const fetchModels = () => api<{ items: AIModel[] }>('/models');

export const createModel = (input: Partial<AIModel>) =>
  api<{ model: AIModel }>('/models', { method: 'POST', ...body(input) });

export const updateModel = (id: string, input: Partial<AIModel>) =>
  api<{ model: AIModel }>(`/models/${id}`, { method: 'PATCH', ...body(input) });

export const deleteModel = (id: string) =>
  api<{ deleted: boolean }>(`/models/${id}`, { method: 'DELETE' });

/** Marquer un défaut démarque les autres, côté Worker et dans le même batch. */
export const setModelDefault = (id: string, isDefault: boolean) =>
  updateModel(id, { isDefault });

// ── Explorateur du catalogue OpenRouter (SPEC §5.6) ──────────────────────

export interface CatalogueModel {
  id: string;
  name: string;
  contextLength: number;
  /** Prix par million de jetons, en dollars. `null` quand OpenRouter n'en publie pas. */
  promptPrice: number | null;
  completionPrice: number | null;
  /** Indices d'Artificial Analysis, quand le modèle y figure. */
  intelligence: number | null;
  coding: number | null;
  agentic: number | null;
  /** Notes d'écriture (EQ-Bench), quand le modèle y figure. */
  elo: number | null;
  ecriture: number | null;
  /** Densité de tournures d'IA. PLUS BAS EST MEILLEUR. */
  slop: number | null;
  suivi: number | null;
  /** Ce sur quoi ce modèle est RELATIVEMENT fort, en français. */
  forces: string[];
  /** Retenu dans la courte liste, et le palier de prix qui l'explique. */
  selection: boolean;
  palier: string | null;
  palierLibelle: string | null;
  /** Ce que le modèle produit. Absent d'une réponse antérieure : du texte. */
  sortie?: 'texte' | 'image';
  /** Date de publication, quand la source la donne. */
  creeLe?: number | null;
  /** Hors OpenRouter : le modèle OpenRouter dont viennent prix et notes. */
  reference?: string | null;
}

/** Une liste par adaptateur : le code rendu est celui que CET adaptateur attend. */
export type SourceCatalogue = 'openrouter' | 'anthropic' | 'onemin';

const CHEMINS_CATALOGUE: Record<SourceCatalogue, string> = {
  openrouter: '/models/catalogue',
  anthropic: '/models/catalogue/anthropic',
  onemin: '/models/catalogue/onemin',
};

export const fetchCatalogue = (source: SourceCatalogue = 'openrouter') =>
  api<{
    source?: SourceCatalogue;
    models: CatalogueModel[];
    benchmarksAvailable: boolean;
    benchmarksReason: string | null;
    ecritureAvailable: boolean;
    ecritureReason: string | null;
    /** Hors OpenRouter : la référence a-t-elle répondu ? Sans elle, ni prix ni notes. */
    referenceAvailable?: boolean;
    /** L'ordre de la courte liste, du moins cher au plus cher. */
    selection: string[];
    fetchedAt: number;
  }>(CHEMINS_CATALOGUE[source], {}, { label: 'Lecture du catalogue', cle: `api:catalogue:${source}` });

// ── Veille des modèles (SPEC §5.7) ──────────────────────────────────────

/** Une version plus récente d'un modèle du catalogue, trouvée par la veille. */
export interface PropositionVeille {
  /** `provider:api_code`. */
  id: string;
  provider: string;
  apiCode: string;
  nom: string;
  /** Le modèle du catalogue que celui-ci dépasse. */
  remplaceModelId: string | null;
  remplaceNom: string | null;
  publieLe: number | null;
  detecteLe: number;
}

export interface EtatVeille {
  le: number;
  sources: Partial<Record<SourceCatalogue, { lue: boolean; raison: string | null; suivis: number }>>;
  propositions: number;
}

export interface VeilleReponse {
  propositions: PropositionVeille[];
  /** `null` tant qu'aucun passage n'a eu lieu. */
  etat: EtatVeille | null;
}

/** Anonyme : lue à chaque ouverture de l'application, elle n'a rien à annoncer. */
export const fetchVeille = () => api<VeilleReponse>('/models/veille');

/** Lit trois sources : assez long pour être nommé. */
export const lancerVeille = () =>
  api<VeilleReponse>('/models/veille/lancer', { method: 'POST' }, { label: 'Vérification des modèles', cle: 'api:veille' });

export const ignorerVeille = (id: string) =>
  api<{ ok: true }>('/models/veille/ignorer', { method: 'POST', ...body({ id }) });

// ── Clés des fournisseurs (SPEC §5.5) ────────────────────────────────────

/**
 * L'état d'un adaptateur, tel que le Worker accepte de le décrire : posée ou
 * non, d'où elle vient, et son empreinte. Jamais la clé — elle n'a aucun
 * chemin de retour vers le navigateur.
 */
export interface ProviderKeyState {
  id: string;
  label: string;
  configured: boolean;
  hint: string | null;
  source: 'base' | 'environnement' | null;
  updatedAt: number | null;
  /** Un service (Qonto) et non un adaptateur de modèles : absent de tout choix de modèle. */
  service?: boolean;
}

export const fetchProviders = () => api<{ providers: ProviderKeyState[] }>('/settings/providers');

export const setProviderKey = (id: string, apiKey: string) =>
  api<ProviderKeyState>(`/settings/providers/${id}`, { method: 'PUT', ...body({ apiKey }) });

export const deleteProviderKey = (id: string) =>
  api<ProviderKeyState>(`/settings/providers/${id}`, { method: 'DELETE' });

/** Les réglages lisibles (« code ou console », 10/12/2026), rangés dans Réglages › Services : des valeurs lisibles, pas des clés. */
export type ReglageTexte = {
  nom: string; groupe: string; libelle: string; aide: string;
  forme: 'url' | 'texte' | 'email' | 'telephone' | 'nombre';
  valeur: string | null;
  /** Vide, il manque : rien ne le remplace (pas de repli, règle du 10/12/2026). */
  requis: boolean;
  /** Le service dont il complète l'accès : rangé dans Connexions, à côté de la clé. */
  connexion: 'qonto' | 'github' | 'google_ads' | 'cloudflare' | null;
  updatedAt: number | null;
};
export const lireReglagesTexte = () => api<{ reglages: ReglageTexte[] }>('/settings/reglages');
export const poserReglageTexte = (nom: string, valeur: string) =>
  api<{ nom: string; valeur: string }>(`/settings/reglages/${encodeURIComponent(nom)}`, { method: 'PUT', ...body({ valeur }) });
export const effacerReglageTexte = (nom: string) =>
  api<{ nom: string }>(`/settings/reglages/${encodeURIComponent(nom)}`, { method: 'DELETE' });

// ── Modèle par famille, et par action ────────────────────────────────────

/**
 * `actions` : `{ DRAFT_CONTENT: '<id>' }` ; `familles` : `{ voix: '<id>' }`.
 * Une action sans réglage prend celui de sa famille, puis le modèle actif.
 */
export const fetchActionModels = () =>
  api<{ actions: Record<string, string>; familles?: Record<string, string> }>('/settings/actions');

export const setFamilleModel = (famille: string, modelId: string | null) =>
  api<{ famille: string; modelId: string | null }>(`/settings/familles/${encodeURIComponent(famille)}`, {
    method: 'PUT', ...body({ modelId }),
  });

export const setActionModel = (action: string, modelId: string | null) =>
  api<{ action: string; modelId: string | null }>(`/settings/actions/${action}`, {
    method: 'PUT', ...body({ modelId }),
  });

// ── Tri et filtre retenus par les listes (SPEC §3.7) ─────────────────────

/** Toutes les listes d'un coup ; une liste absente n'a jamais été triée. */
export const fetchVues = () => api<{ vues: Partial<Record<VueId, EtatDeVue>> }>('/settings/vues');

export const setVue = (vue: VueId, etat: EtatDeVue) =>
  api<{ vue: VueId; etat: EtatDeVue }>(`/settings/vues/${vue}`, { method: 'PUT', ...body(etat) });

// ── Sauvegarde complète (SPEC §9.4) ──────────────────────────────────────

/**
 * Le jeton de session voyage en en-tête : un simple lien ne peut donc pas
 * télécharger l'export, il faut passer par une requête puis un blob. On rend
 * le nom de fichier proposé par le Worker — daté, donc restaurable sans doute.
 */
export const fetchExport = (): Promise<{ blob: Blob; filename: string }> =>
  Activite.suivre(
    { label: 'Préparation de la sauvegarde', cle: 'api:export' },
    async () => {
      const res = await fetch(`${WORKER_URL}/api/export`, {
        headers: { 'X-Session-Token': getSessionToken() ?? '' },
      });
      signalerSession(res);
      if (!res.ok) {
        throw new Error(`Erreur ${res.status} — la sauvegarde n'a pas pu être produite.`);
      }
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1]
        ?? `luminose-export-${new Date().toISOString().slice(0, 10)}.json`;
      return { blob: await res.blob(), filename };
    },
  );

// ── Conversation Coach (SPEC §2.7) ───────────────────────────────────────

export const appendCoachMessage = (
  contentId: string,
  message: Pick<CoachMessage, 'role' | 'content'> & Partial<Pick<CoachMessage, 'raw' | 'quickReplies' | 'readyForEditor'>>
) => api<{ message: CoachMessage }>(`/contents/${contentId}/coach/messages`, { method: 'POST', ...body(message) });

export const updateCoach = (
  contentId: string,
  input: { status?: 'in_progress' | 'validated' | null; formatCible?: string | null; brief?: string | null }
) => api<{ updated: boolean }>(`/contents/${contentId}/coach`, { method: 'PATCH', ...body(input) });

/**
 * Réinitialise la session : la conversation sort de la vue, l'état repart à
 * zéro. Les messages ne sont pas détruits côté base — la session qu'on jette
 * est justement celle qu'on voudra peut-être relire.
 */
export const resetCoach = (contentId: string) =>
  api<{ reset: boolean; messages: number }>(`/contents/${contentId}/coach`, { method: 'DELETE' });

// ── Journal des générations (SPEC §2.6) ──────────────────────────────────

export const fetchGenerations = (contentId: string, kind?: string, limit?: number) => {
  const q = new URLSearchParams();
  if (kind) q.set('kind', kind);
  if (limit) q.set('limit', String(limit));
  const suffixe = q.toString();
  return api<{ generations: Generation[] }>(
    `/contents/${contentId}/generations${suffixe ? `?${suffixe}` : ''}`
  );
};

/**
 * Journalise une production IA. Avec `apply`, écrit aussi la colonne visée —
 * les deux dans le même batch, pour qu'un contenu ne puisse jamais porter une
 * valeur dont la provenance manque.
 */
export const recordGeneration = (contentId: string, input: {
  kind: Generation['kind'];
  target?: 'draft' | 'slides' | null;
  modelId?: string | null;
  modelLabel: string;
  instruction?: string | null;
  payload: string;
  /** Ce que l'appel a coûté, quand le fournisseur l'a déclaré (SPEC §2.6). */
  promptTokens?: number | null;
  completionTokens?: number | null;
  costUsd?: number | null;
  apply?: boolean;
}) => api<{ generation: Generation }>(`/contents/${contentId}/generations`, { method: 'POST', ...body(input) });

export const revertGeneration = (contentId: string, generationId: string) =>
  api<{ reverted: boolean }>(`/contents/${contentId}/generations/${generationId}/revert`, {
    method: 'POST', ...body({}),
  });

// ── Corpus ───────────────────────────────────────────────────────────────

export interface ProfilContexte {
  profil: string;
  titre: string;
  intention: string;
  hash: string;
  taille: number;
  documents: number;
  plafond: number | null;
  depasse: boolean;
}

export interface EtatCorpus {
  date: string;
  documents: number;
  blocs: string[];
  /** Le vocabulaire des statuts, tel que la garde d'écriture du Worker le connaît. */
  statuts?: string[];
  profils: ProfilContexte[];
  offres: Array<{ chemin: string; titre: string; statut: string }>;
  aRevoir: Array<{ chemin: string; titre: string; review_at: string }>;
  absencesDeliberees: Array<{ chemin: string; revu: string }>;
}

export interface Contexte {
  profil: string;
  texte: string;
  hash: string;
  taille: number;
  documents: string[];
}

export interface PoseSurface { profil: string; hash: string; poseeLe: number }

/** Aucune requête D1 côté Worker : le corpus est embarqué au déploiement. */
export const fetchEtatCorpus = () => api<EtatCorpus>('/corpus');

/**
 * Le texte à coller. Nommé dans le bandeau : composer les 27 000 caractères du
 * profil complet n'est pas instantané, et un bouton « Copier » qui ne dit rien
 * pendant ce temps passe pour cassé.
 */
export const fetchContexte = (profil: string) =>
  api<Contexte>(`/corpus/contexte/${profil}`, {}, { nature: 'reseau', label: `Contexte — ${profil}` });

export const fetchPoses = () => api<{ poses: Record<string, PoseSurface> }>('/settings/poses');

export const setPose = (surface: string, profil: string, hash: string) =>
  api<{ surface: string; pose: PoseSurface }>(`/settings/poses/${surface}`, {
    method: 'PUT',
    body: JSON.stringify({ profil, hash }),
  });

export interface DocumentCorpus {
  chemin: string;
  bloc: string;
  titre: string;
  meta: Record<string, unknown>;
  corps: string;
}

export interface DocumentListe {
  chemin: string; bloc: string; titre: string;
  statut: string | null; type: string | null;
  revu: string | null; review_at: string | null; expose: string | null;
  taille: number;
}

export const fetchDocumentsCorpus = () =>
  api<{ documents: DocumentListe[] }>('/corpus/documents');

export const fetchDocumentCorpus = (chemin: string) =>
  api<DocumentCorpus>(`/corpus/document?chemin=${encodeURIComponent(chemin)}`);

export interface FeuilleAction {
  action: string;
  /** Les préfixes retenus, ou `null` si ce rôle ne reçoit rien. */
  chemins: string[] | null;
  /** `true` = décision, pas oubli. L'écran doit le dire, pas afficher un vide. */
  neRecoitRien: boolean;
  texte: string;
  hash: string;
  taille: number;
  documents: string[];
}

/**
 * La feuille de salle telle qu'elle PARTIRA pour cette action.
 *
 * On la demande au Worker au lieu de la recomposer ici : c'est lui qui la
 * préfixe au prompt, et un écran de vérification qui recompose de son côté
 * finirait par montrer autre chose que ce qui est envoyé.
 */
export const fetchFeuilleAction = (action: string) =>
  api<FeuilleAction>(`/corpus/feuille/${encodeURIComponent(action)}`);

/** Le résumé d'une feuille : ce qu'elle porte et ce qu'elle pèse, sans son texte. */
export interface ResumeFeuille {
  action: string;
  chemins: string[] | null;
  neRecoitRien: boolean;
  taille: number;
  documents: number;
}

/**
 * Les neuf feuilles en un appel, chiffres seuls.
 *
 * L'écran Carte les affiche côte à côte ; `fetchFeuilleAction` rendrait neuf
 * fois un texte pouvant atteindre 30 000 caractères pour n'en montrer que la
 * longueur.
 */
export const fetchFeuilles = () =>
  api<{ feuilles: ResumeFeuille[] }>('/corpus/feuilles');

// ── Mesure des appels (migration 0006) ───────────────────────────────────

/**
 * La synthèse des appels au modèle, agrégée par le Worker.
 *
 * Nommée dans la carte d'activité : c'est une lecture qu'on DEMANDE, et
 * elle balaie toute la table. Les requêtes anonymes sont celles qu'on n'a pas
 * demandées.
 */
/** Les demandes du serveur MCP aux modèles, sur 24 heures, par issue. */
export interface DemandesMcp { lancees: number; finies: number; echouees: number; enCours: number }
export const fetchDemandesMcp = () =>
  api<DemandesMcp>('/mesures/mcp', {}, { label: 'Lecture des demandes MCP', cle: 'api:mesures-mcp' });

export const fetchMesures = () =>
  api<{ mesures: MesureSynthese[] }>(
    '/mesures', {}, { label: 'Lecture des mesures', cle: 'api:mesures' },
  ).then(r => r.mesures);

/**
 * La consommation Cloudflare du jour, face aux plafonds du plan gratuit.
 *
 * Nommée dans le bandeau : elle sort du Worker pour aller interroger l'API
 * GraphQL de Cloudflare, et une seconde d'attente sans rien à l'écran passe
 * pour une panne.
 */
export const fetchQuotas = () =>
  api<QuotasReponse>('/quotas', {}, { label: 'Lecture des quotas', cle: 'api:quotas' });

/** Le crédit OpenRouter : le solde du compte avec une clé de gestion, la consommation de la clé des modèles. */
export const fetchSoldeOpenRouter = () =>
  api<SoldeOpenRouter>('/quotas/openrouter', {}, { label: 'Lecture du crédit OpenRouter', cle: 'api:quotas-openrouter' });

// ── Où l'on est, et la base des clients (SPEC §14.8) ──────────────────────

export type NomEnvironnement = 'production' | 'recette' | 'local';

/** Le bandeau de la console et la ligne d'état de Réglages. Aucune donnée de personne. */
export interface Environnement {
  nom: NomEnvironnement;
  clientsReliee: boolean;
}

/** Trois effectifs, sans rien de ce qu'ils comptent. */
export interface EtatBaseClients {
  fiches: number;
  seances: number;
  evenements: number;
}

export const fetchEnvironnement = () => api<Environnement>('/environnement');

/** 409 quand la base n'est pas reliée : ne l'appeler qu'après `fetchEnvironnement`. */
export const fetchEtatBaseClients = () => api<EtatBaseClients>('/clients/etat');

/** Les portes (SPEC §14.5) : l'interrupteur et des compteurs, rien de ce qu'ils comptent. */
export interface EtatDesPortes {
  ouverte: boolean;
  /** Les e-mails et les SMS aux clients partent (13/12/2026) ; fermés, ils restent prévus. */
  envoisOuverts: boolean;
  /** Les messages aux clients prévus et échus, retenus ou en route. */
  messagesEnAttente: number;
  /** Les commandes publiques acceptées sur 24 heures glissantes. */
  commandesDuJour: number;
  ordres: { prevu: number; enCours: number; echec: number };
  alertesOuvertes: number;
}

/** 409 quand la base n'est pas reliée : ne l'appeler qu'après `fetchEnvironnement`. */
export const fetchEtatDesPortes = () => api<EtatDesPortes>('/portes');

export const poserInterrupteurDesPortes = (ouverte: boolean) =>
  api<EtatDesPortes>('/portes/interrupteur', { method: 'PUT', ...body({ ouverte }) });

/** Ouvrir les messages aux clients — le « go » — ou les retenir. */
export const poserEnvoisAuxClients = (ouverts: boolean) =>
  api<EtatDesPortes>('/portes/envois', { method: 'PUT', ...body({ ouverts }) });

/**
 * Le lien de questionnaire d'une séance (SPEC §14.5) : fabriqué à la demande,
 * rangé nulle part. Hors production seulement dans la phase S2b — la carte
 * « Porte publique » s'en sert pour essayer la page d'essai.
 */
export const fabriquerLienQuestionnaire = (seanceId: string) =>
  api<{ lien: string }>(`/seances/${encodeURIComponent(seanceId)}/lien-questionnaire`, { method: 'POST' });

/** Révoquer tous les liens déjà envoyés pour une séance. */
export const revoquerLiensSeance = (seanceId: string) =>
  api<{ revoques: true }>(`/seances/${encodeURIComponent(seanceId)}/revoquer-liens`, { method: 'POST' });

// ── Écriture du corpus : on commite dans Git, on n'écrit pas le bundle ────

export interface SourceCorpus {
  chemin: string;
  /** Le fichier entier, frontmatter compris, tel qu'il est sur GitHub. */
  contenu: string;
  /** L'empreinte du blob, à rendre à l'enregistrement — c'est elle qui détecte le conflit. */
  sha: string;
  lien: string;
}

/**
 * Le fichier tel qu'il est SUR GITHUB.
 *
 * Et non celui qu'affiche la fiche : celui-là vient du bundle, c'est-à-dire du
 * dernier déploiement. Éditer cette photo écraserait tout commit intervenu
 * depuis, sans qu'on le voie passer.
 */
export const fetchSourceCorpus = (chemin: string) =>
  api<SourceCorpus>(`/corpus/source?chemin=${encodeURIComponent(chemin)}`,
    {}, { nature: 'reseau', label: 'Lecture de la source' });

export const enregistrerSourceCorpus = (
  chemin: string,
  contenu: string,
  sha: string,
  message?: string,
) =>
  api<{ sha: string; commit: string; deploiementRequis: boolean }>(
    `/corpus/source?chemin=${encodeURIComponent(chemin)}`,
    { method: 'PUT', body: JSON.stringify({ contenu, sha, message }) },
    { nature: 'reseau', label: 'Enregistrement' },
  );

export interface EtatDeploiement {
  /** `false` = aucun jeton GitHub posé : la console lit le corpus mais ne l'écrit pas. */
  configure: boolean;
  etat: { statut: 'en_attente' | 'en_cours' | 'reussi' | 'echoue' | null; lance_le: number | null; lien: string | null } | null;
  source: { sha: string; date: number | null } | null;
  /**
   * L'écart entre ce qui est SERVI et ce qui est commité, par comparaison des
   * empreintes git — et non plus par comparaison de dates.
   *
   * `comparable: false` veut dire « je ne sais pas », ce qui n'est pas « pas
   * d'écart ». L'écran doit rendre les deux différemment : c'est la confusion
   * exacte qui a laissé croire, le 01/09/2026, qu'une fiche corrigée était en
   * ligne alors qu'elle ne l'était pas.
   */
  ecart: {
    comparable: boolean;
    raison: string | null;
    differents: { chemin: string; etat: 'modifie' | 'ajoute' | 'supprime' }[];
  } | null;
}

export const fetchDeploiement = () => api<EtatDeploiement>('/corpus/deploiement');

export const lancerDeploiement = (cible: 'tout' | 'api' | 'app' = 'api') =>
  api<{ lance: boolean; cible: string }>('/corpus/deploiement',
    { method: 'POST', body: JSON.stringify({ cible }) },
    { nature: 'reseau', label: 'Déploiement' });

// ── Inbox ────────────────────────────────────────────────────────────────

export interface CaptureInbox {
  id: string;
  decide: string;
  remplace: string | null;
  source: string | null;
  createdAt: number;
  integratedAt: number | null;
  integration: string | null;
}

export const fetchInbox = () =>
  api<{ captures: CaptureInbox[]; enAttente: number }>('/inbox');

export const capturer = (decide: string, remplace: string | null, source: string | null) =>
  api<{ capture: CaptureInbox }>('/inbox', {
    method: 'POST',
    body: JSON.stringify({ decide, remplace, source }),
  });

export const integrerCapture = (id: string, integration: string) =>
  api<{ capture: CaptureInbox }>(`/inbox/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ integration }),
  });

export const supprimerCapture = (id: string) =>
  api<{ ok: true }>(`/inbox/${id}`, { method: 'DELETE' });


// ── Transcription d'une prise (SPEC §12.5) ───────────────────────────────

/**
 * Le SON d'une prise, en WAV base64 — jamais la vidéo. La durée se mesure sous
 * sa propre clé : une minute de son ne se transcrit pas au rythme d'un appel IA.
 */
export const transcrire = (audio: string, moteur: MoteurTranscription = 'whisper') =>
  api<Transcription>('/transcription', { method: 'POST', ...body({ audio, langue: 'fr', moteur }) },
    { label: moteur === 'nova-3' ? 'Transcription de la prise (Nova-3)' : 'Transcription de la prise', cle: 'api:transcription' });

// ── Le montage, rangé chez Cloudflare (SPEC §12.4) ───────────────────────

const enc = encodeURIComponent;

export const fetchMontage = (contentId: string) =>
  api<EtatMontage>(`/montage/${enc(contentId)}`);

/** Tous les montages d'un coup : l'espace Vidéos ne paie pas une requête par Reel. */
export const fetchResumeMontages = () =>
  api<ResumeMontages>('/montage');

/** Le fil de chaque contenu, résumé pour les listes (SPEC §13.7) : un batch, pas une requête par ligne. */
export const fetchResumeFils = () =>
  api<ResumeFils>('/contents/fils');

/** Note un export réussi : c'est ce qui dira, dans l'espace Vidéos, qu'un Reel est sorti. */
export const noterExport = (contentId: string, note: ExportNote) =>
  api<{ export: ExportNote & { le: number } }>(`/montage/${enc(contentId)}/exports`, { method: 'POST', ...body(note) });

/** Ouvre l'envoi d'une prise ; la réponse dit en parties de quelle taille l'envoyer. */
export const declarerPrise = (contentId: string, role: RolePrise, prise: PriseDeclaree) =>
  api<{ prise: PriseDistante; taillePartie: number }>(`/montage/${enc(contentId)}/prises/${role}`, { method: 'POST', ...body(prise) });

export const envoyerPartie = (contentId: string, role: RolePrise, numero: number, partie: Blob) =>
  api<{ numero: number; etag: string }>(`/montage/${enc(contentId)}/prises/${role}/parties/${numero}`,
    { method: 'PUT', body: partie, headers: { 'Content-Type': 'application/octet-stream' } });

export const terminerEnvoi = (contentId: string, role: RolePrise, parties: Array<{ numero: number; etag: string }>) =>
  api<{ prise: PriseDistante }>(`/montage/${enc(contentId)}/prises/${role}/terminer`, { method: 'POST', ...body({ parties }) });

export const abandonnerEnvoi = (contentId: string, role: RolePrise) =>
  api<{ ok: true }>(`/montage/${enc(contentId)}/prises/${role}/envoi`, { method: 'DELETE' });

export const majPrise = (
  contentId: string, role: RolePrise,
  maj: {
    transcription?: Transcription; reperes?: Record<string, number>; coupes?: Record<string, boolean | number>;
    decalageSon?: number; rotation?: 0 | 90 | 180 | 270;
  },
) =>
  api<{ prise: PriseDistante }>(`/montage/${enc(contentId)}/prises/${role}`, { method: 'PATCH', ...body(maj) });

export const retirerPriseDistante = (contentId: string, role: RolePrise) =>
  api<{ ok: true }>(`/montage/${enc(contentId)}/prises/${role}`, { method: 'DELETE' });

/** La description voyage en en-tête, encodée : le corps est l'image elle-même. */
export const deposerVisuelDistant = (contentId: string, sequence: number, element: number, image: Blob, description: string) =>
  api<{ visuel: VisuelDistant }>(`/montage/${enc(contentId)}/visuels/${sequence}/${element}`, {
    method: 'PUT',
    body: image,
    headers: { 'Content-Type': image.type || 'application/octet-stream', 'X-Visuel-Description': enc(description) },
  });

export const retirerVisuelDistant = (contentId: string, sequence: number, element: number) =>
  api<{ ok: true }>(`/montage/${enc(contentId)}/visuels/${sequence}/${element}`, { method: 'DELETE' });

/**
 * Un fichier, en flux, avec sa progression quand le serveur annonce sa taille :
 * une prise de plusieurs centaines de mégaoctets ne se télécharge pas en
 * silence.
 */
const telechargerBinaire = async (path: string, avancer?: (part: number) => void): Promise<Blob> => {
  const suivi = Activite.ouvrir({});
  let abouti = false;
  try {
    const res = await fetch(`${WORKER_URL}/api${path}`, { headers: { 'X-Session-Token': getSessionToken() ?? '' } });
    signalerSession(res);
    if (!res.ok) {
      const texte = await res.text();
      let detail = '';
      try { detail = JSON.parse(texte)?.error ?? ''; } catch { detail = texte.slice(0, 200); }
      throw new Error(`Erreur ${res.status}${detail ? ` — ${detail}` : ''}`);
    }
    const total = Number(res.headers.get('content-length')) || 0;
    const type = res.headers.get('content-type') ?? '';
    if (!res.body || !avancer || !total) {
      const blob = await res.blob();
      abouti = true;
      return blob;
    }
    const lecteur = res.body.getReader();
    const morceaux: Uint8Array[] = [];
    let recu = 0;
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      morceaux.push(value);
      recu += value.length;
      avancer(recu / total);
    }
    abouti = true;
    return new Blob(morceaux as BlobPart[], { type });
  } finally {
    suivi.fermer(abouti);
  }
};

export const lirePriseDistante = (contentId: string, role: RolePrise, avancer?: (part: number) => void) =>
  telechargerBinaire(`/montage/${enc(contentId)}/prises/${role}/fichier`, avancer);

export const lireVisuelDistant = (contentId: string, sequence: number, element: number) =>
  telechargerBinaire(`/montage/${enc(contentId)}/visuels/${sequence}/${element}`);
