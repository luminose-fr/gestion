/**
 * Les types de la console des clients (SPEC §15.3), tels que les routes les
 * rendent. Une date avec heure voyage avec son décalage
 * (`2026-12-17T09:30:00+01:00`) ; une date sans heure, `AAAA-MM-JJ` ; un
 * montant, en centimes.
 *
 * Rien de ce qui est typé ici n'est gardé par le navigateur (§15.2, règle 5).
 */

export type StatutSeance = 'prevue' | 'realisee' | 'annulee' | 'absent';
export type EtatPaiement = 'a_payer' | 'attente_especes' | 'payee' | 'offerte' | 'annulee';
export type ModeSeance = 'sur_place' | 'visio' | 'appel';
export type StatutInscription = 'retenue' | 'payee' | 'confirmee' | 'expiree' | 'annulee' | 'deconseillee';
export type LieuType = 'sur_place' | 'visio' | 'visio_ou_appel';

/** Une personne liée : par sa fiche, ou par ce qu'elle a envoyé (« à rapprocher », `clientId` vide). */
export type PersonneVue = { clientId: string | null; prenom: string | null; nom: string | null };
export type FicheLiee = { id: string; prenom: string; nom: string };
export type TypeVu = { id: string; cle: string; libelle: string };

export type LigneFiche = {
  id: string; prenom: string; nom: string; ville: string | null;
  nbSeances: number; derniereSeance: string | null; prochaineSeance: string | null;
};
export type PageFiches = { fiches: LigneFiche[]; page: number; suite: boolean };

/** Une ligne de « Récents » ou de « Toutes les fiches » (lot 06). */
export type LigneRecente = {
  id: string; prenom: string; nom: string; ville: string | null; origine: string | null; creeeLe: string;
  derniere: string | null; prochaine: string | null; nbSeances: number; typeProchaine: string | null;
  premiereFois: boolean; aReprogrammer: boolean;
};
/** Les dix fiches créées ou modifiées le plus récemment (29/11/2026), et le compte des fiches. */
export type Recents = { fiches: number; recents: LigneRecente[] };
export type StatutFiche = 'en_cours' | 'en_pause' | 'jamais';
export type TriFiches = 'nom' | 'ville' | 'provenance' | 'seances' | 'derniere' | 'prochaine';
export type FiltresFiches = {
  q?: string; statut?: StatutFiche; ville?: string; provenance?: string; creee?: '30j' | '90j' | 'an';
  tri?: TriFiches; sens?: 'asc' | 'desc'; page?: number;
};
export type ValeurComptee = { valeur: string; n: number };
export type FicheSemblable = { id: string; prenom: string; nom: string; ville: string | null };

/** Ce qu'une création ou une modification de fiche accepte, et rien d'autre (§15.3). */
export type ChampsFiche = Partial<{
  civilite: string | null; prenom: string; nom: string | null; email: string | null; telephone: string | null;
  dateNaissance: string | null; anneeNaissanceEstimee: number | null; naissanceApprox: boolean;
  profession: string | null; adresse: string | null; codePostal: string | null;
  ville: string | null; pays: string | null; origine: string | null; motCleGoogleAds: string | null;
  viaProfessionnelId: string | null; viaClientId: string | null; coupleClientId: string | null;
}>;

export type SeanceDeFiche = {
  id: string; numero: number | null; debut: string; dureeMin: number; type: TypeVu | null; libelleImporte: string | null;
  statut: StatutSeance; etatPaiement: EtatPaiement; montantCentimes: number; mode: ModeSeance | null;
  /** Le motif d'une annulation ou d'une absence (16/12/2026). */
  motif?: string | null;
};
export type InscriptionDeFiche = {
  id: string; statut: StatutInscription; modePaiement: 'carte' | 'virement' | null; retenueJusqua: string | null;
  montantCentimes: number | null; evenement: { id: string; nom: string; debut: string };
};
/** D'un questionnaire, la fiche ne dit que de quoi le retrouver (§15.2, règle 4). */
export type QuestionnaireDeFiche = { id: string; date: string; version: 'complet' | 'suivi' | null; relu: boolean; aRevoir: boolean };

export type Fiche = {
  id: string; civilite: string | null; prenom: string; nom: string; email: string | null; telephone: string | null;
  dateNaissance: string | null; age: number | null; profession: string | null; adresse: string | null;
  /** « Ne saisir que l'âge » (lot 06) : l'année estimée, et le drapeau ; l'âge reste calculé. */
  anneeNaissanceEstimee: number | null; naissanceApprox: boolean;
  codePostal: string | null; ville: string | null; pays: string | null; origine: string | null; motCleGoogleAds: string | null;
  viaProfessionnel: { id: string; nom: string } | null; viaClient: FicheLiee | null; couple: FicheLiee | null;
  aRecommande: FicheLiee[]; creeeLe: string; modifieeLe: string;
  seances: SeanceDeFiche[]; inscriptions: InscriptionDeFiche[];
  /** Nommée ainsi parce que le pluriel du mot est réservé à `sensible.ts` (§14.2, règle 3). */
  listeQuestionnaires: QuestionnaireDeFiche[];
  /**
   * La liste noire (16/12/2026) : `active`, ce qui compte (la réservation en
   * ligne est refusée) ; `forcee`, mise par Florent ; `leveeLe`, les absences
   * non réglées d'avant ne comptent plus ; `motif`, ce qu'il en dit.
   */
  listeNoire?: ListeNoire;
  /** Ses commandes de l'Oracle payées ou expédiées, les plus récentes d'abord (lot 10, 20/12/2026). */
  commandesOracle?: CommandeDeFiche[];
};
export type CommandeDeFiche = {
  id: string; statut: 'payee' | 'expediee'; quantite: number; ville: string; montantCentimes: number; creeeLe: string;
  livraison: { adresse: string; complement: string | null; codePostal: string; ville: string; pays: string };
};
export type ListeNoire = { active: boolean; forcee: boolean; leveeLe: string | null; motif: string | null };
export type GesteListeNoire = 'forcer' | 'lever' | 'regle';

/** `version` : la date de la dernière écriture, ou `null` pour une note qui n'existe pas. Elle se renvoie telle quelle. */
export type NoteFiche = { texte: string; version: number | null };
export type Confiance = {
  civilite: string | null; prenom: string | null; nom: string | null; telephone: string | null; email: string | null;
  misAJourLe: string | null;
};

export type Seance = {
  id: string; debut: string; fin: string; occupeJusqua: string; dureeMin: number; revision: number;
  statut: StatutSeance; etatPaiement: EtatPaiement; montantCentimes: number; mode: ModeSeance | null;
  /** Le règlement choisi par la personne (16/12/2026). */
  modePaiement?: ModeReglement | null;
  listeAttente: boolean; agendaEtat: 'a_ecrire' | 'ecrit' | 'echec'; origine: 'site' | 'console' | 'import';
  type: TypeVu | null; libelleImporte: string | null; personne: PersonneVue;
};
export type MouvementSeance = {
  id: string; nature: 'creee' | 'deplacee' | 'annulee' | 'retablie'; par: 'florent' | 'personne' | 'import';
  ancienDebut: string | null; nouveauDebut: string | null; revision: number; le: string;
};
export type SeanceDetaillee = Seance & {
  creeeLe: string; mouvements: MouvementSeance[];
  /** Le téléphone et l'e-mail de la fiche (25/12/2026) ; `null` sans fiche. */
  contact?: { telephone: string | null; email: string | null };
  /** Refonte, lot 4 : ce qui change l'écran selon le moment. */
  nature?: 'rencontre' | 'seance' | null;
  provenance?: string | null;
  questionnaire?: 'relu' | 'non_relu' | 'pas_recu' | null;
  /** La dernière séance réalisée de la même personne. */
  precedente?: { id: string; debut: string } | null;
  questionnaireId?: string | null;
  /** Le motif d'une annulation ou d'une absence (16/12/2026). */
  motif?: string | null;
  /** Prévue ici, mais effacée à la main dans Google Agenda (25/12/2026). */
  effaceeDeLAgenda?: boolean;
  /** La personne est sur la liste noire. */
  listeNoire?: boolean;
  /** La facture Qonto : `en_cours` quand Qonto n'a pas encore répondu. */
  facture?: { etat: 'creee' | 'en_cours'; numero: string | null; creeeLe: string | null } | null;
  /** Le paiement en ligne (§14.6.6) : la dernière tentative, réussie d'abord. */
  paiementEnLigne?: { prestataire: 'stancer' | 'stripe'; statut: 'cree' | 'reussi' | 'echoue' | 'rembourse'; le: string | null } | null;
};

/**
 * Une séance vue d'Aujourd'hui (refonte, lot 3) : l'état d'une note et d'un
 * questionnaire, jamais leur contenu ; la provenance pour un entretien seulement.
 */
export type SeanceDuJour = Seance & {
  nature: 'rencontre' | 'seance' | null;
  provenance: string | null;
  questionnaire: 'relu' | 'non_relu' | 'pas_recu' | null;
  /** `null` quand la lecture ne le dit pas (la prochaine séance, À traiter). */
  notesEcrites: boolean | null;
  questionnaireId: string | null;
};
/** Un jour de l'Agenda (refonte, lot 5). `libres` : les créneaux de séance libres dans les horaires. */
export type JourAgenda = { date: string; ferme: 'exception' | 'habitude' | null; exception: boolean; libres: number | null; indisponibles: { debut: string; fin: string }[] };
export type ATraiter = { sorte: 'clore' | 'notes' | 'questionnaire' | 'rattacher' | 'agenda'; seance: SeanceDuJour };

/** Un questionnaire de santé, sur son écran seulement (refonte, lot 8). */
export type QuestionnaireSante = {
  id: string; recuLe: string; contexte: string; version: 'complet' | 'suivi' | null;
  clientId: string | null; seanceId: string | null; evenementId: string | null;
  personne: { prenom: string | null; nom: string | null };
  questions: { cle: string; libelle: string; reponse: string; aRegarder: boolean }[];
  informations: string;
  reluLe: string | null; aRevoir: boolean; aRapprocher: boolean;
  /** Moins de 18 ans : l'autorisation d'un parent est à demander. */
  autorisationAObtenir: boolean;
};
export type Aujourdhui = {
  maintenant: string;
  jour: string;
  /** Le soir : la date du lendemain, dont la matinée s'ajoute à la journée. */
  lendemainMatin: string | null;
  journee: SeanceDuJour[];
  prochaine: SeanceDuJour | null;
  aTraiter: ATraiter[];
  /** Les inscriptions à un stage restées sans paiement au-delà du délai réglé (03/12/2026). */
  aContacter?: { inscriptionId: string; evenementId: string; evenement: string; debut: string; personne: { prenom: string | null; nom: string | null } }[];
  /** Deux fiches du même nom et du même téléphone, dont une créée par le site (25/12/2026). */
  jumelles?: { clientId: string; personne: { prenom: string | null; nom: string | null }; depuis: string }[];
  /** Les messages du virement retenus faute de coordonnées bancaires (06/12/2026). */
  virementsEnAttente?: { inscriptionId: string; evenementId: string; evenement: string; debut: string; personne: { prenom: string | null; nom: string | null } }[];
};

/** Les notes d'une séance : un seul texte Markdown (retour de Florent du 27/11/2026). */
export type NotesSeance = {
  texte: string | null;
  /** Les deux champs courts (16/12/2026) : Demande initiale, Intention de la séance. */
  demande: string | null;
  intention: string | null;
  version: number | null;
  /** La demande initiale de la séance précédente de la même personne, proposée quand celle-ci n'en a pas. */
  demandePrecedente: string | null;
  /** Ce qu'une note neuve propose (des titres ; rien pour un entretien). */
  modele: string;
  /** Le questionnaire de santé de la séance, en Markdown. */
  questionnaire: string | null;
  /** Le titre sous lequel un résumé gardé entre dans les notes ; `null` : il n'y entre pas. */
  titreDuResume: string | null;
  importNotion: string | null;
  reponses: { rang: number; question: string; reponse: string }[];
};

export type ModeReglement = 'carte' | 'virement' | 'especes';
export type PoseRendezVous = {
  clientId: string; typeSeanceId: string; debut: string; dureeMin?: number; mode?: ModeSeance; montantCentimes?: number;
  modePaiement?: ModeReglement | null;
};
export type ModificationSeance = Partial<{
  statut: 'realisee' | 'absent'; etatPaiement: EtatPaiement; montantCentimes: number; mode: ModeSeance | null;
  modePaiement: ModeReglement | null; listeAttente: boolean; typeSeanceId: string | null; dureeMin: number;
  motif: string | null;
}>;

export type Evenement = {
  id: string; nom: string; type: string | null; debut: string; fin: string | null; ville: string | null;
  placesTotales: number | null; placesOccupees: number; placesLibres: number | null; prixCentimes: number | null;
  questionnaireRequis: boolean; urlInscription: string | null; publie: boolean;
  /** Payant, inscription sur le site, et pas encore ses conditions : il ne va pas sur le site (25/12/2026). */
  conditionsASaisir?: boolean;
};
export type InscriptionVue = {
  id: string; statut: StatutInscription; modePaiement: 'carte' | 'virement' | null; retenueJusqua: string | null;
  montantCentimes: number | null; origine: 'site' | 'console' | 'import'; le: string; personne: PersonneVue;
  /** Le paiement réussi, s'il y en a un (refonte, lot 8). */
  paiement?: { moyen: 'stancer' | 'stripe' | 'virement' | 'especes' | 'zettle'; le: string | null } | null;
  /** Le questionnaire de la personne pour ce stage : de quoi l'ouvrir, et relu ou non (retours du 28/11, §4). */
  questionnaire?: { id: string; etat: 'relu' | 'non_relu' } | null;
  /** Le code promo utilisé à l'inscription (02/12/2026). */
  codePromo?: string | null;
  /** La facture brouillon dans Qonto, une fois créée. */
  facture?: { numero: string | null } | null;
  /** Restée sans paiement au-delà du délai réglé : Florent la contacte (03/12/2026). */
  aContacter?: boolean;
  /** Le rappel de paiement, s'il est parti. */
  relanceeLe?: string | null;
};
/** Un code promo des stages (02/12/2026) : une réduction en pourcentage OU en euros. */
export type CodePromo = {
  id: string; code: string; reductionPourcent: number | null; reductionCentimes: number | null;
  /** `null` : tous les stages. */
  evenement: { id: string; nom: string | null; debut: string | null } | null;
  finLe: string | null; utilisationsMax: number | null; utilisations: number; actif: boolean; creeLe: string;
};
export type ChampsCodePromo = Partial<{
  code: string; reductionPourcent: number | null; reductionCentimes: number | null; evenementId: string | null;
  finLe: string | null; utilisationsMax: number | null; actif: boolean;
}>;
/** Une ligne de l'écran Paiements (18/12/2026) : séance, stage ou commande de l'Oracle, attendue ou reçue. */
export type LigneEncaissement = {
  nature: 'seance' | 'stage' | 'oracle'; id: string; ancre: string; personne: PersonneVue; libelle: string; date: string;
  montantCentimes: number; mode: 'carte' | 'virement' | 'especes' | null; surPlace: boolean;
  etat: 'attendu' | 'recu'; echu: boolean; absente: boolean; tentative: 'commencee' | 'refusee' | null;
};
export type EvenementDetaille = Evenement & {
  metaDescription: string | null; htmlPermalink: string | null; htmlProgramme: string | null; htmlPrix: string | null;
  htmlConditions: string | null; htmlLieuAdresse: string | null; htmlLieuInstructions: string | null; inscriptions: InscriptionVue[];
  /** Les jours d'un stage de plusieurs jours, chacun avec ses heures ; `null` : `debut`–`fin` suffisent. */
  jours?: { debut: string; fin: string }[] | null;
};
export type ChampsEvenement = Partial<{
  nom: string; type: string | null; debut: string; fin: string | null; ville: string | null;
  placesTotales: number | null; prixCentimes: number | null; questionnaireRequis: boolean; publie: boolean; urlInscription: string | null;
  metaDescription: string | null; htmlPermalink: string | null; htmlProgramme: string | null; htmlPrix: string | null;
  htmlConditions: string | null; htmlLieuAdresse: string | null; htmlLieuInstructions: string | null;
  jours: { debut: string; fin: string }[] | null;
}>;

export type Professionnel = {
  id: string; nom: string; categories: string[]; specialisation: string | null; adresse: string | null;
  codePostal: string | null; ville: string | null; telephone: string | null; email: string | null; siteWeb: string | null;
  note: string | null; connu: boolean; courriers: string[]; personnesRecues: number; modifieLe: string;
  /** La création de la dernière fiche qui le désigne : son « dernier contact » (lot 06, §3). */
  derniereAdresseeLe?: string | null;
};
export type ChampsProfessionnel = Partial<Omit<Professionnel, 'id' | 'personnesRecues' | 'modifieLe' | 'derniereAdresseeLe'>>;

export type TypeReservation = {
  id: string; cle: string; libelle: string; nature: 'rencontre' | 'seance'; dureeMin: number; margeApresMin: number;
  pasMin: number; lieu: LieuType; montantCentimes: number; etatPaiementDefaut: EtatPaiement;
  questionnaireRequis: boolean; conditionsAnnulation: boolean; listeAttenteProposee: boolean;
  fenetreDebutH: number; fenetreFinH: number; reservableEnLigne: boolean; actif: boolean; ordre: number;
};
export type PlageHoraire = { debut: string; fin: string };
export type Reservation = {
  types: TypeReservation[];
  semaine: ({ id: string; jour: number } & PlageHoraire)[];
  /** Une date fermée a une liste vide. */
  dates: { date: string; plages: PlageHoraire[] }[];
  reglages: Record<string, number>;
};
export type ChampsType = Partial<Pick<TypeReservation,
  'libelle' | 'dureeMin' | 'margeApresMin' | 'pasMin' | 'lieu' | 'montantCentimes' | 'fenetreDebutH' | 'fenetreFinH' | 'reservableEnLigne' | 'actif' | 'ordre'
  | 'questionnaireRequis' | 'listeAttenteProposee'>> & { etatPaiementDefaut?: 'a_payer' | 'offerte' };
