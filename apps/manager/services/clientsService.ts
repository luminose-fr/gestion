/**
 * Les routes de la console des clients (SPEC §15.3) : une fonction par route.
 *
 * **Ni cache, ni stockage** (§15.2, règle 5) : rien de ce qui passe ici n'est
 * écrit dans `localStorage`, `sessionStorage`, IndexedDB ni un cache de
 * service. L'état vit dans la mémoire de la page, chez l'écran qui l'a demandé.
 *
 * Un refus arrive en `ErreurClients` : son statut, et le message de la route
 * (`error`), qu'un écran affiche tel quel — « Ce créneau chevauche un autre
 * rendez-vous. », « Cette note a été modifiée ailleurs… ». Un 409 sur une note
 * se reconnaît à son statut : l'écran garde le texte saisi.
 *
 * Une recherche de personne part dans le corps d'un `POST`, jamais dans une
 * adresse (§15.2, règle 3).
 */
import { WORKER_URL } from '../constants';
import { getSessionToken, signalerSession } from '../auth';
import { toutOublier } from '../lib/memoire';
import type { EtatBloquant, MiseEnPage, SorteSignalement } from '@luminose/pratique';
import type {
  PageFiches, FicheSemblable, ChampsFiche, Fiche, NoteFiche, Confiance,
  Seance, SeanceDetaillee, NotesSeance, PoseRendezVous, ModificationSeance,
  Evenement, EvenementDetaille, ChampsEvenement, Professionnel, ChampsProfessionnel,
  Reservation, ChampsType, PlageHoraire, Aujourdhui, JourAgenda, QuestionnaireSante, LigneEncaissement,
  Recents, LigneRecente, FiltresFiches, ValeurComptee, CodePromo, ChampsCodePromo, GesteListeNoire,
} from '../types-clients';

/** Un refus ou une panne d'une route des clients. `champs` : les champs en défaut d'une entrée invalide. */
export class ErreurClients extends Error {
  constructor(message: string, readonly statut: number, readonly champs: string[] = []) {
    super(message);
    this.name = 'ErreurClients';
  }
  /** La base des clients n'est pas reliée à cet environnement. */
  get nonReliee(): boolean { return this.statut === 409 && /n'est pas reliée/.test(this.message); }
}

const LECTURES_EN_POST = /^\/(clients\/(recherche|toutes|semblables)|oracle\/liste)\b/;

const appel = async <T>(chemin: string, methode = 'GET', corps?: unknown): Promise<T> => {
  const res = await fetch(`${WORKER_URL}/api${chemin}`, {
    method: methode,
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
    headers: { 'Content-Type': 'application/json', 'X-Session-Token': getSessionToken() ?? '' },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  signalerSession(res);
  // Une écriture rend caduc ce que les écrans ont gardé en mémoire (lib/memoire.ts). Les
  // recherches passent en POST pour ne pas mettre un nom dans l'adresse : elles ne changent rien.
  if (methode !== 'GET' && !LECTURES_EN_POST.test(chemin)) toutOublier();
  const texte = await res.text();
  let donnees: any = null;
  try { donnees = texte ? JSON.parse(texte) : null; } catch { /* réponse non-JSON */ }
  if (!res.ok) throw new ErreurClients(donnees?.error ?? `Erreur ${res.status}`, res.status, donnees?.champs ?? []);
  return donnees as T;
};

const id = (valeur: string) => encodeURIComponent(valeur);

// ── Les fiches ───────────────────────────────────────────────────────────

export const rechercherFiches = (q: string, page = 0) => appel<PageFiches>('/clients/recherche', 'POST', { q, page });
/** « Récents » : les dix fiches créées ou modifiées le plus récemment ; le compte des fiches. */
export const lireRecents = () => appel<Recents>('/clients/recents');
/** « Toutes les fiches », filtrée et triée, 50 par page. La recherche part dans le corps (§15.2, règle 3). */
export const lireToutes = (filtres: FiltresFiches) => appel<{ fiches: LigneRecente[]; total: number; suite: boolean }>('/clients/toutes', 'POST', filtres);
/** Les origines et les villes déjà utilisées, avec leur nombre, les plus fréquentes d'abord. */
export const lireValeursFiches = () => appel<{ origines: ValeurComptee[]; villes: ValeurComptee[] }>('/clients/valeurs');
/** Les fiches qu'un professionnel a adressées : nom et date de la fiche. */
export const personnesAdressees = (proId: string) =>
  appel<{ personnes: { id: string; prenom: string; nom: string; creeeLe: string }[] }>(`/professionnels/${id(proId)}/adressees`);
export const fichesSemblables = (saisie: { prenom: string; nom: string; email: string }) =>
  appel<{ fiches: FicheSemblable[] }>('/clients/semblables', 'POST', saisie);
export const creerFiche = (champs: ChampsFiche & { prenom: string }) => appel<{ id: string }>('/clients', 'POST', champs);
export const lireFiche = (ficheId: string) => appel<Fiche>(`/clients/${id(ficheId)}`);

/** L'effacement d'une personne (règle 8, S4) : ce qui partirait, puis le geste, confirmé par le nom. */
export type BilanEffacement = { seances: number; inscriptions: number; sante: number; paiements: number };
export const apercuEffacement = (ficheId: string) => appel<BilanEffacement>(`/clients/${id(ficheId)}/effacement`);
export const effacerLaPersonne = (ficheId: string, confirmation: string) =>
  appel<BilanEffacement>(`/clients/${id(ficheId)}/effacement`, 'POST', { confirmation });
export const modifierFiche = (ficheId: string, champs: ChampsFiche) => appel<{ id: string }>(`/clients/${id(ficheId)}`, 'PATCH', champs);
export const lireNoteFiche = (ficheId: string) => appel<NoteFiche>(`/clients/${id(ficheId)}/notes`);
/** `version` : celle reçue à la lecture. Un 409 dit que la note a changé ailleurs. */
export const ecrireNoteFiche = (ficheId: string, texte: string, version: number | null) =>
  appel<{ version: number }>(`/clients/${id(ficheId)}/notes`, 'PUT', { texte, version });
export const lireConfiance = (ficheId: string) => appel<{ confiance: Confiance | null }>(`/clients/${id(ficheId)}/confiance`);
export const ecrireConfiance = (ficheId: string, confiance: Omit<Confiance, 'misAJourLe'>) =>
  appel<{ id: string }>(`/clients/${id(ficheId)}/confiance`, 'PUT', confiance);

// ── Les séances ──────────────────────────────────────────────────────────

/** `du`, `au` : `AAAA-MM-JJ`, 62 jours au plus. Des dates, pas des personnes : elles vont dans l'adresse. */
export const seancesDeLaPeriode = (du: string, au: string) =>
  appel<{ seances: Seance[] }>(`/seances?du=${encodeURIComponent(du)}&au=${encodeURIComponent(au)}`);
/** Un questionnaire de santé, et ses deux décisions (refonte, lot 8). */
export const lireQuestionnaireSante = (qid: string) => appel<QuestionnaireSante>(`/sante/${id(qid)}`);
export const marquerQuestionnaireRelu = (qid: string) => appel<{ id: string }>(`/sante/${id(qid)}/relu`, 'POST');
export const marquerQuestionnaireARevoir = (qid: string) => appel<{ id: string }>(`/sante/${id(qid)}/a-revoir`, 'POST');
/** Ce qui attend une fiche : les réservations et les envois de santé reçus sans fiche (lot 8). */
export type ARattacher = {
  seances: (Seance & { email: string | null; telephone: string | null })[];
  sante: { id: string; recuLe: string; contexte: string; prenom: string | null; nom: string | null; email: string | null }[];
  /** Deux fiches pour la même personne ? `id` : la fiche que le site a créée. */
  jumelles?: { id: string; prenom: string; nom: string; fiches: { id: string; prenom: string; nom: string; email: string | null; telephone: string | null; creeeLe: string }[] }[];
};
export const marquerJumellesVues = (clientId: string) => appel<{ id: string }>(`/clients/${id(clientId)}/jumelles/vu`, 'POST');
export const lireARattacher = () => appel<ARattacher>('/seances/a-rattacher');
export const rattacherSeance = (seanceId: string, clientId: string) => appel<{ id: string }>(`/seances/${id(seanceId)}/rattacher`, 'POST', { clientId });
export const rattacherEnvoiSante = (qid: string, clientId: string) => appel<{ id: string }>(`/sante/${id(qid)}/rattacher`, 'POST', { clientId });

/** L'écran Paiements : séances, stages et Oracle, attendus ou reçus (trois mois), avec leur mode. */
export const lirePaiements = () => appel<{ lignes: LigneEncaissement[] }>('/seances/paiements');
/** Les jours d'une période pour l'Agenda : fermés ou non, et les créneaux libres. 62 jours au plus. */
export const disponibilites = (du: string, au: string) =>
  appel<{ jours: JourAgenda[]; agendaLu: boolean }>(`/seances/disponibilites?du=${encodeURIComponent(du)}&au=${encodeURIComponent(au)}`);
/** Les heures libres d'un type, du jour `du` au jour `au` (62 jours au plus) ; `sauf` : la séance qu'on déplace. */
export const creneauxLibres = (typeId: string, du: string, au: string, sauf?: string, horsPlanning = false) =>
  appel<{ creneaux: string[]; agendaLu: boolean }>(`/seances/creneaux?type=${encodeURIComponent(typeId)}&du=${encodeURIComponent(du)}&au=${encodeURIComponent(au)}${sauf ? `&sauf=${encodeURIComponent(sauf)}` : ''}${horsPlanning ? '&horsPlanning=1' : ''}`);
/** SPEC §16 : une tranche de son → son texte. Rien n'est gardé. */
export const transcrireTranche = (seanceId: string, audio: string) =>
  appel<{ texte: string; duree: number | null }>(`/seances/${id(seanceId)}/enregistrement/tranche`, 'POST', { audio });
/** Le texte assemblé → le résumé proposé ; seul le résumé est rangé. */
export const resumerEnregistrement = (seanceId: string, transcription: string, dureeS: number | null) =>
  appel<{ id: string; resume: string; etat: 'propose' }>(`/seances/${id(seanceId)}/enregistrement/resume`, 'POST', { transcription, dureeS });
export type ResumeSeance = { id: string; seanceId: string; resume: string; etat: 'propose' | 'garde'; dureeS: number | null; creeLe: string; seanceDebut?: string; typeLibelle?: string | null };
export const lireResumesSeance = (seanceId: string) => appel<{ resumes: ResumeSeance[] }>(`/seances/${id(seanceId)}/resumes`);
export const lireResumesFiche = (clientId: string) => appel<{ resumes: ResumeSeance[] }>(`/clients/${id(clientId)}/resumes`);
export const garderResume = (resumeId: string, resume: string) => appel<{ id: string }>(`/seances/resumes/${id(resumeId)}`, 'PATCH', { resume });
export const ecarterResume = (resumeId: string) => appel<{ id: string }>(`/seances/resumes/${id(resumeId)}`, 'DELETE');
export const lireSeance = (seanceId: string) => appel<SeanceDetaillee>(`/seances/${id(seanceId)}`);
/** L'écran Aujourd'hui : la journée, la prochaine séance, À traiter — une lecture. */
export const lireAujourdhui = () => appel<Aujourdhui>('/seances/aujourdhui');
/** Les séances de la journée elle-même — la lecture y ajoute le lendemain matin, le soir. Les annulées n'y sont pas. */
export const seancesDuJour = (a: Aujourdhui) => a.journee.filter((s) => s.debut.slice(0, 10) === a.jour);
export const lireNotesSeance = (seanceId: string) => appel<NotesSeance>(`/seances/${id(seanceId)}/notes`);
export const ecrireNotesSeance = (
  seanceId: string, notes: { texte: string | null; demande: string | null; intention: string | null }, version: number | null,
) => appel<{ version: number }>(`/seances/${id(seanceId)}/notes`, 'PUT', { ...notes, version });
export const poserRendezVous = (pose: PoseRendezVous) => appel<{ id: string }>('/seances', 'POST', pose);
/** `prevenir` : « Prévenir la personne (e-mail et SMS) », cochée par défaut (lot 07). */
export const deplacerSeance = (seanceId: string, debut: string, revision: number, prevenir = true) =>
  appel<{ id: string }>(`/seances/${id(seanceId)}/deplacer`, 'POST', { debut, revision, prevenir });
/** `fait: false` : la séance n'était plus prévue — rien n'a changé. */
/** Réécrire dans Google Agenda une séance qui en a été effacée à la main. */
export const remettreDansLAgenda = (seanceId: string) => appel<{ id: string }>(`/seances/${id(seanceId)}/agenda`, 'POST');
export const annulerSeance = (seanceId: string, prevenir = true, motif?: string | null) =>
  appel<{ id: string; fait: boolean }>(`/seances/${id(seanceId)}/annuler`, 'POST', motif === undefined ? { prevenir } : { prevenir, motif });
/** La liste noire d'une fiche : un geste (forcer, lever, revenir à la règle) avec son motif ; sans geste, le motif seul. */
export const changerListeNoire = (clientId: string, geste: GesteListeNoire | null, motif: string | null) =>
  appel<{ id: string }>(`/clients/${id(clientId)}/liste-noire`, 'PUT', geste ? { geste, motif } : { motif });
export const remettreAPrevue = (seanceId: string) => appel<{ id: string }>(`/seances/${id(seanceId)}/prevoir`, 'POST');
export const modifierSeance = (seanceId: string, champs: ModificationSeance) =>
  appel<{ id: string }>(`/seances/${id(seanceId)}`, 'PATCH', champs);
/** Le lien de paiement d'une séance (§14.6.6) : à copier dans un message. Rien n'est rangé. */
export const lienPaiementSeance = (seanceId: string) => appel<{ lien: string }>(`/seances/${id(seanceId)}/lien-paiement`, 'POST');
/** La facture brouillon dans Qonto (le bac à sable hors production). Une fois par séance. */
export const creerFactureSeance = (seanceId: string) =>
  appel<{ id: string; numero: string | null; bacASable: boolean }>(`/seances/${id(seanceId)}/facture`, 'POST');

// ── Les évènements et les inscriptions ───────────────────────────────────

/** `site` : ce qui manque pour que la console écrive les stages sur le site (§14.6.9). */
export type EtatDuSite = 'pret' | 'sans_branche' | 'sans_jeton' | 'hors_production';
export const listeEvenements = () => appel<{ evenements: Evenement[]; site?: EtatDuSite }>('/evenements');
export const lireEvenement = (evenementId: string) => appel<EvenementDetaille>(`/evenements/${id(evenementId)}`);
export const creerEvenement = (champs: ChampsEvenement & { nom: string; debut: string }) => appel<{ id: string }>('/evenements', 'POST', champs);
export const modifierEvenement = (evenementId: string, champs: ChampsEvenement) =>
  appel<{ id: string }>(`/evenements/${id(evenementId)}`, 'PATCH', champs);
export const supprimerEvenement = (evenementId: string) => appel<{ id: string }>(`/evenements/${id(evenementId)}`, 'DELETE');
/** `virement` : la place est retenue en attendant le virement, et la personne reçoit « Paiement en attente » (lot 07). */
export const inscrire = (evenementId: string, clientId: string, virement = false) =>
  appel<{ id: string }>(`/evenements/${id(evenementId)}/inscriptions`, 'POST', virement ? { clientId, virement } : { clientId });
export const changerStatutInscription = (inscriptionId: string, statut: 'annulee' | 'deconseillee' | 'confirmee') =>
  appel<{ id: string }>(`/inscriptions/${id(inscriptionId)}`, 'PATCH', { statut });
/** Un stage payé en espèces ou par virement : le paiement, et l'ordre de la facture brouillon. */
export const encaisserInscription = (inscriptionId: string, moyen: 'zettle' | 'especes' | 'virement') =>
  appel<{ id: string }>(`/inscriptions/${id(inscriptionId)}/paiement`, 'POST', { moyen });

/** Le lien de paiement d'une inscription (03/12/2026) : à copier dans un message. Rien n'est rangé. */
export const lienPaiementInscription = (inscriptionId: string) =>
  appel<{ lien: string }>(`/inscriptions/${id(inscriptionId)}/lien-paiement`, 'POST');
/** « Contactée » : l'inscription sort de « À contacter ». */
export const inscriptionContactee = (inscriptionId: string) =>
  appel<{ id: string }>(`/inscriptions/${id(inscriptionId)}/contactee`, 'POST');

/** La facture brouillon d'un stage dans Qonto, à la demande (sinon, une fois le stage passé). */
export const facturerInscription = (inscriptionId: string) =>
  appel<{ id: string; numero: string | null; bacASable: boolean }>(`/inscriptions/${id(inscriptionId)}/facture`, 'POST');

/** Les codes promo des stages (02/12/2026). */
export const listeCodesPromo = () => appel<{ codes: CodePromo[] }>('/inscriptions/codes-promo');
export const creerCodePromo = (champs: ChampsCodePromo & { code: string }) => appel<{ id: string }>('/inscriptions/codes-promo', 'POST', champs);
export const modifierCodePromo = (codeId: string, champs: ChampsCodePromo) =>
  appel<{ id: string }>(`/inscriptions/codes-promo/${id(codeId)}`, 'PATCH', champs);

// ── Les professionnels ───────────────────────────────────────────────────

export const listeProfessionnels = () => appel<{ professionnels: Professionnel[] }>('/professionnels');
export const creerProfessionnel = (champs: ChampsProfessionnel & { nom: string }) => appel<{ id: string }>('/professionnels', 'POST', champs);
export const modifierProfessionnel = (proId: string, champs: ChampsProfessionnel) =>
  appel<{ id: string }>(`/professionnels/${id(proId)}`, 'PATCH', champs);
export const supprimerProfessionnel = (proId: string) => appel<{ id: string }>(`/professionnels/${id(proId)}`, 'DELETE');

// ── Les réglages de la réservation ───────────────────────────────────────

export const lireReservation = () => appel<Reservation>('/reservation');
export const modifierType = (typeId: string, champs: ChampsType) => appel<{ id: string }>(`/reservation/types/${id(typeId)}`, 'PATCH', champs);
export type MiseEnPageLue = { valeurs: MiseEnPage; version: number; modifieLe: number | null };
export const ordonnerTypes = (ids: string[]) => appel<{ types: number }>('/reservation/types/ordre', 'PUT', { ids });
export const remplacerSemaine = (plages: ({ jour: number } & PlageHoraire)[]) =>
  appel<{ plages: number }>('/reservation/semaine', 'PUT', { plages });
/** Une liste vide ferme la journée. */
export const poserDate = (date: string, plages: PlageHoraire[]) =>
  appel<{ date: string; fermee: boolean }>(`/reservation/dates/${encodeURIComponent(date)}`, 'PUT', { plages });
export const rendreDateALaSemaine = (date: string) => appel<{ date: string }>(`/reservation/dates/${encodeURIComponent(date)}`, 'DELETE');
export const modifierReglages = (valeurs: Record<string, number>) => appel<{ reglages: number }>('/reservation/reglages', 'PATCH', valeurs);

// ── L'agenda Google (SPEC §14.12) ────────────────────────────────────────

/** `gmail` : la connexion donne aussi le droit d'envoyer les e-mails (v3.19). */
export type EtatAgenda = { clientPose: boolean; relie: boolean; compte: string | null; gmail: boolean };
export const lireAgenda = () => appel<EtatAgenda>('/agenda');

/** Réglages › Alertes (§14.6.9) : la clé publique VAPID (`null` : en attente) et les appareils abonnés, par empreinte. */
export type EtatAppareils = { clePublique: string | null; appareils: { id: string; nom: string; depuis: number }[] };
export const lireAppareils = () => appel<EtatAppareils>('/appareils');
export const abonnerAppareil = (a: { adresse: string; p256dh: string; auth: string; nom: string }) => appel<{ id: string }>('/appareils', 'POST', a);
export const retirerAppareil = (id: string) => appel<{ ok: true }>(`/appareils/${encodeURIComponent(id)}`, 'DELETE');
export const essayerAppareil = (id: string) => appel<{ deposee: boolean; perime: boolean }>(`/appareils/${encodeURIComponent(id)}/essai`, 'POST');

/** L'Oracle (lot 10, 20/12/2026) : une ligne de la liste des commandes. */
export type StatutCommande = 'en_attente' | 'payee' | 'expediee' | 'annulee';
export type OngletCommandes = 'a_expedier' | 'expediees' | 'toutes';
export type TriCommandes = 'date' | 'personne' | 'ville' | 'qte' | 'montant' | 'etat';
export type FiltreCommandes = { onglet?: OngletCommandes; q?: string; tri?: TriCommandes; sens?: 'asc' | 'desc'; page?: number };
export type LigneCommande = {
  id: string; statut: StatutCommande; prenom: string; nom: string; ville: string; quantite: number; montantCentimes: number;
  test: boolean; creeeLe: number; clientId: string | null;
  /** La commande a créé la fiche : « · nouvelle fiche » suit le nom. */
  ficheCreee: boolean;
};
export type ListeCommandes = {
  /** `sans_page` : la page de commande n'est pas réglée (`PAGE_ORACLE`), le site ne peut rien commander. */
  page: 'pret' | 'sans_page';
  onglet: OngletCommandes; tri: TriCommandes; sens: 'asc' | 'desc';
  comptes: { aExpedier: number; expediees: number; toutes: number };
  chiffres: { exemplairesDuMois: number; montantDuMoisCentimes: number; commandesPayees: number };
  total: number; suite: boolean; commandes: LigneCommande[];
};
/** La page d'une commande. Les montants sont ceux de la commande, jamais les prix d'aujourd'hui. */
export type Commande = {
  id: string; statut: StatutCommande; test: boolean; prenom: string; nom: string; email: string; telephone: string | null;
  quantite: number; prixCentimes: number; portCentimes: number; montantCentimes: number;
  /** Les lignes de l'étiquette : le nom, l'adresse, le code postal et la ville. */
  livraison: string[];
  /** `null` : identique à la livraison. */
  facturation: string[] | null;
  creeeLe: number; payeeLe: number | null; expedieeLe: number | null; annuleeLe: number | null;
  numeroSuivi: string | null; stancerPaiementId: string | null; confirmationEnvoyee: boolean;
  facture: { id: string; numero: string | null; creeeLe: number | null; qonto: { etat: 'brouillon' | 'finalisee' | 'annulee' | 'illisible'; url: string | null } } | null;
  fiche: {
    id: string; prenom: string; nom: string; civilite: string | null; email: string | null; telephone: string | null;
    creeeLe: number; creeeParLaCommande: boolean; seances: number;
  } | null;
  journal: { geste: 'expediee' | 'remise_a_expedier'; numeroSuivi: string | null; le: number }[];
};
export const lireComptesOracle = () => appel<{ page: 'pret' | 'sans_page'; comptes: ListeCommandes['comptes'] }>('/oracle');
export const lireCommandesOracle = (f: FiltreCommandes) => appel<ListeCommandes>('/oracle/liste', 'POST', f);
export const lireCommandeOracle = (id: string) => appel<Commande>(`/oracle/${encodeURIComponent(id)}`);
export const marquerCommandeExpediee = (id: string, numeroSuivi: string | null) =>
  appel<{ ok: true }>(`/oracle/${encodeURIComponent(id)}/expediee`, 'POST', { numeroSuivi });
export const remettreCommandeAExpedier = (id: string) => appel<{ ok: true }>(`/oracle/${encodeURIComponent(id)}/a-expedier`, 'POST');
export const annulerCommandeOracle = (id: string) => appel<{ ok: true }>(`/oracle/${encodeURIComponent(id)}/annuler`, 'POST');
export const poserClientAgenda = (clientId: string, clientSecret: string) => appel<EtatAgenda>('/agenda/client', 'PUT', { clientId, clientSecret });
export type AgendaGoogle = { id: string; nom: string; principal: boolean; ecriture: boolean };
export type ChoixAgendas = { agendas: AgendaGoogle[]; lecture: string[]; ecriture: string };
export const lireAgendas = () => appel<ChoixAgendas>('/agenda/agendas');
export const choisirAgendas = (lecture: string[], ecriture: string) => appel<{ lecture: string[]; ecriture: string }>('/agenda/agendas', 'PUT', { lecture, ecriture });
export const oublierAgenda = () => appel<{ relie: false }>('/agenda', 'DELETE');
/** Une navigation, pas un appel : Google affiche sa page d'autorisation, puis revient. */
export const adresseConnexionAgenda = () => `${WORKER_URL}/api/agenda/connexion`;


// ── Les messages qui partent seuls (Réglages › Messages, lot 07) ─────────

export type CanalMessage = 'email' | 'sms';
export type EtatMessage = 'commun' | 'adapte' | 'off';
export type MessageDefini = {
  cle: string; groupe: 'rdv' | 'stage' | 'oracle'; libelle: string; canaux: CanalMessage[]; quand: string; variables: string[];
};
/** Un texte : la version courante d'un (message, canal, cible). `cible` : `commun`, `type:<id>`, `format:<type>`, `evenement:<id>`. */
export type TexteMessage = { cle: string; canal: CanalMessage; cible: string; version: number; objet: string; corps: string; modifieLe: number };
export type EtatMessageCible = { cle: string; cible: string; etat: EtatMessage };
export type TypeMessage = { id: string; libelle: string; lieu: string; montantCentimes: number; offert: boolean; questionnaire: boolean };
export type Messages = {
  messages: MessageDefini[]; champs: Record<string, string>; textes: TexteMessage[]; etats: EtatMessageCible[];
  types: TypeMessage[]; formats: { valeur: string; libelle: string }[]; reglages: Record<string, number>; miseEnPage: MiseEnPageLue;
};
export const lireMessages = () => appel<Messages>('/messages');
/** Les textes et états propres à une cible (un évènement), que la lecture générale ne porte pas. */
export const lireMessagesCible = (cible: string) =>
  appel<{ textes: TexteMessage[]; etats: EtatMessageCible[] }>(`/messages/cible/${encodeURIComponent(cible)}`);
export const lireVersionsMessage = (cle: string, canal: CanalMessage, cible: string) =>
  appel<{ versions: { version: number; objet: string; corps: string; modifieLe: number }[] }>(
    `/messages/${id(cle)}/versions?canal=${canal}&cible=${encodeURIComponent(cible)}`);
/** Une nouvelle version, si `version` est toujours la dernière ; sinon 409. Un texte adapté rend sa cible « adaptée ». */
export const ecrireMessage = (cle: string, t: { canal: CanalMessage; cible: string; objet: string | null; corps: string; version: number }) =>
  appel<{ cle: string; version: number }>(`/messages/${id(cle)}`, 'PUT', t);
export const changerEtatMessage = (cle: string, cible: string, etat: EtatMessage) =>
  appel<{ etat: EtatMessage }>(`/messages/${id(cle)}/etat`, 'PUT', { cible, etat });
/** La mise en page commune des e-mails ; même règle de version que les messages. */
export const ecrireMiseEnPage = (miseEnPage: MiseEnPage, version: number) =>
  appel<{ version: number }>('/messages/mise-en-page', 'PUT', { miseEnPage, version });

/**
 * La vue Flux (15/12/2026) : ce qui empêche les envois de partir, et les
 * signalements ouverts — une sorte, une date, l'objet à ouvrir, jamais un nom.
 */
export type SignalementFlux = {
  id: string; sorte: SorteSignalement; le: number; typologie: 'rdv' | 'stages' | 'ventes' | null;
  voir: { espace: 'seance' | 'stage' | 'oracle'; id: string | null } | null; quoi: string | null;
};
export type EtatFlux = EtatBloquant & { enAttente: { email: number; sms: number }; signalements: SignalementFlux[] };
export const lireFlux = () => appel<EtatFlux>('/messages/flux');
export const marquerSignalementVu = (signalementId: string) => appel<{ id: string }>(`/messages/signalements/${id(signalementId)}/vu`, 'POST');
/** Un délai de rappel changé recalcule les rappels déjà programmés : le bilan revient avec la réponse. */
export type BilanRappels = { deplaces: number; annules: number; ajoutes: number };
export const modifierReglagesFlux = (valeurs: Record<string, number>) =>
  appel<{ reglages: number; rappels: BilanRappels | null }>('/reservation/reglages', 'PATCH', valeurs);

/** L'onglet Messages d'un stage : ce qui part seul, le journal, les dernières infos pratiques. */
export type MessagesEvenement = {
  automatiques: { cle: string; source: 'evenement' | 'format' | 'commun' | 'off'; envois: number }[];
  envois: { id: string; cle: string; etat: string; motif: string | null; quand: number; personne: { inscriptionId: string; clientId: string | null; prenom: string; nom: string } }[];
  infos: { objet: string; corps: string; depuisUnAutre: boolean; version: number };
};
export const lireMessagesEvenement = (evenementId: string) => appel<MessagesEvenement>(`/evenements/${id(evenementId)}/messages`);
export const ecrireAuxInscrits = (evenementId: string, objet: string, corps: string, version: number) =>
  appel<{ version: number; inscrits: number }>(`/evenements/${id(evenementId)}/messages/inscrits`, 'POST', { objet, corps, version });
