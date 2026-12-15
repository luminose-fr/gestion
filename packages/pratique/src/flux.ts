/**
 * Le référentiel des automatismes de Gestion (vue « Flux », 15/12/2026 ;
 * passation docs/refonte/09-vue-flux.md, brief 09-brief-vue-flux.md).
 *
 * **Une seule structure, lue par l'écran.** Chaque typologie (Rendez-vous,
 * Stages, Ventes, Ce qui vaut pour tout) se découpe en parties ; chaque partie
 * en déclencheurs (« quand ceci arrive ») ; chaque déclencheur en effets, dans
 * l'ordre. Un effet dit sa nature, et ce qui le relie à ce qui s'exécute : la
 * clé de son message, celle du réglage de son alerte, celles de ses délais.
 *
 * **La vue ne doit jamais mentir.** Un test (workers/api/test/flux.test.ts)
 * confronte ces données à ce qui s'exécute : chaque message de `MESSAGES`,
 * chaque alerte de Florent et chaque délai des réglages apparaît ici, et
 * réciproquement. Un automatisme ajouté sans sa place dans le Flux fait
 * échouer ce test.
 *
 * Aucune donnée de personne : la structure décrit des règles. Pas de logique
 * non plus — la logique se lit dans le code qui exécute, elle ne s'écrit pas
 * depuis l'écran (Florent, 15/12/2026).
 */

export type TypologieFlux = 'rdv' | 'stages' | 'ventes' | 'tout';

/** Qui déclenche : la personne, Florent, le temps, Gestion elle-même. */
export type QuiDeclenche = 'personne' | 'vous' | 'temps' | 'gestion';

/** La nature d'un effet : une icône et un libellé, jamais une couleur. */
export type NatureEffet = 'message' | 'alerte' | 'agenda' | 'facture' | 'lettre' | 'ads' | 'site' | 'a_traiter' | 'etat' | 'main';

export type CanalFlux = 'email' | 'sms';

/**
 * Ce dont dépend un effet quand un type de rendez-vous est choisi : il ne
 * s'applique qu'aux types qui demandent le questionnaire, qui sont payants,
 * qui proposent la liste d'attente, ou aux premiers échanges.
 */
export type SelonLeType = 'questionnaire' | 'payant' | 'liste_attente' | 'rencontre';

/** Les alertes internes que le Flux montre sur l'étape qui les produit. */
export type SorteSignalement =
  | 'ecart_fiche' | 'second_questionnaire' | 'site_echec' | 'canal_en_attente' | 'borne_atteinte'
  | 'modele_absent' | 'paiement_tardif' | 'paiement_ecart' | 'conversion_non_importee';

export type EffetFlux = {
  id: string;
  nature: NatureEffet;
  /** Le libellé du module, sur une ligne. */
  libelle: string;
  /** Le sous-libellé : canal, délai ou condition. Un délai réglable s'y ajoute en tête (« J-3 »). */
  sous?: string;
  /** Le titre du détail, quand le libellé du module est abrégé. */
  titre?: string;
  /** Ce que fait l'effet, en une ou deux phrases. */
  detail?: string;
  /** Ce qu'il contient, s'il y a lieu (des étiquettes). */
  contenu?: string[];
  /** Ses conditions (des étiquettes). */
  conditions?: string[];
  /** Un message à la personne : la clé du modèle (`MESSAGES`), et les canaux qu'il emprunte ICI. */
  message?: string;
  canaux?: CanalFlux[];
  /** Une alerte pour Florent : la clé du réglage de son canal. */
  alerte?: string;
  /** Les délais qui le règlent (clés de `reglages`) ; le premier s'affiche sous le module. */
  delais?: string[];
  /** Ne s'applique qu'à certains types de rendez-vous. */
  selon?: SelonLeType;
  /** Un geste à faire à la main : contour pointillé. */
  manuel?: boolean;
  /** Pas encore possible : estompé. */
  bientot?: boolean;
  /** Il attend sans coordonnées bancaires. */
  attendSansIban?: boolean;
  /** Où il se règle, quand ce n'est pas ici (une adresse de Gestion). */
  ailleurs?: { libelle: string; adresse: string };
};

export type DeclencheurFlux = {
  id: string;
  qui: QuiDeclenche;
  /** « Quand… », deux lignes au plus. */
  quand: string;
  detail?: string;
  effets: EffetFlux[];
  manuel?: boolean;
  bientot?: boolean;
  /** Les signalements qui naissent de cette étape. */
  signalements?: SorteSignalement[];
};

export type PartieFlux = { titre: string; declencheurs: DeclencheurFlux[] };

export const TYPOLOGIES: readonly { id: TypologieFlux; libelle: string; court: string }[] = [
  { id: 'rdv', libelle: 'Rendez-vous', court: 'Rendez-vous' },
  { id: 'stages', libelle: 'Stages', court: 'Stages' },
  { id: 'ventes', libelle: 'Ventes', court: 'Ventes' },
  { id: 'tout', libelle: 'Ce qui vaut pour tout', court: 'Pour tout' },
];

export const NATURES: Record<NatureEffet, string> = {
  message: 'À la personne', alerte: 'Pour vous', agenda: 'Agenda Google', facture: 'Facture', lettre: 'Lettre d’information',
  ads: 'Google Ads', site: 'Site', a_traiter: 'À traiter', etat: 'État', main: 'À la main',
};

export const QUI: Record<QuiDeclenche, string> = { personne: 'La personne', vous: 'Vous', temps: 'Le temps', gestion: 'Gestion' };

/**
 * Les dix alertes de Florent (§14.6.4) : un réglage par évènement, un masque
 * (1 e-mail, 2 appareils abonnés, 3 les deux, 0 rien). Chacune se règle sur
 * son module, et ce récapitulatif les reprend dans « Ce qui vaut pour tout » :
 * le même réglage, pas une copie.
 */
export const ALERTES_FLUX: readonly { cle: string; libelle: string }[] = [
  { cle: 'alerte_reservation', libelle: 'Une réservation faite sur le site' },
  { cle: 'alerte_questionnaire', libelle: 'Un questionnaire de santé reçu' },
  { cle: 'alerte_questionnaire_manquant', libelle: 'La veille, un questionnaire de santé toujours manquant' },
  { cle: 'alerte_avance', libelle: 'Un rendez-vous avancé par la personne' },
  { cle: 'alerte_annulation', libelle: 'Une annulation par la personne (pas encore possible depuis le site)' },
  { cle: 'alerte_agenda', libelle: 'Un rendez-vous que l’agenda Google n’a pas pu suivre' },
  { cle: 'alerte_paiement', libelle: 'Un paiement en ligne reçu (séance ou stage)' },
  { cle: 'alerte_paiement_refuse', libelle: 'Un paiement par carte que Stancer a refusé de créer' },
  { cle: 'alerte_commande', libelle: 'Une commande de l’Oracle payée' },
  { cle: 'alerte_echec', libelle: 'Un e-mail, un SMS, une conversion ou une facture qui n’a pas pu partir' },
];

/** Les canaux d'une alerte, dans l'ordre du sélecteur. */
export const CANAUX_ALERTE: readonly (readonly [number, string])[] = [[3, 'E-mail et notification'], [1, 'E-mail'], [2, 'Notification'], [0, 'Rien']];

/**
 * Les délais réglés dans le Flux, et nulle part ailleurs (ex-Réglages › Règles).
 * Ceux des rappels d'une séance sont inscrits à l'avance : les changer
 * recalcule les rappels déjà programmés (`REGLAGES_DES_RAPPELS`).
 */
export const DELAIS_FLUX = [
  'rappel_email_avant_h', 'rappel_sms_avant_h', 'rappel_heure', 'rappel_paiement_avant_h', 'rappel_questionnaire_avant_h',
  'retenue_carte_h', 'relance_inscription_h', 'relance_avant_stage_h', 'a_contacter_inscription_h', 'a_contacter_avant_stage_h',
  'liste_attente_creneau_min_h', 'liste_attente_seance_min_h', 'liste_attente_personnes_max',
] as const;

/** Les réglages dont dépend l'instant d'un rappel déjà inscrit : à l'enregistrement, ils sont recalculés. */
export const REGLAGES_DES_RAPPELS = ['rappel_email_avant_h', 'rappel_sms_avant_h', 'rappel_heure', 'rappel_paiement_avant_h', 'rappel_questionnaire_avant_h'] as const;

const MISE_EN_PAGE = { libelle: 'Mise en page des e-mails', adresse: '#reglages/flux/mise-en-page' };

// ─── Rendez-vous ────────────────────────────────────────────────────────────

const RDV: PartieFlux[] = [
  { titre: 'Avant la séance', declencheurs: [
    { id: 'rdv_reserve', qui: 'personne', quand: 'Une personne réserve sur le site', signalements: ['conversion_non_importee'],
      detail: 'Le créneau est pris sur luminose.fr. L’alerte part tout de suite ; le reste, dans les cinq minutes.',
      effets: [
        { id: 'rdv_reserve_agenda', nature: 'agenda', libelle: 'Agenda', sous: 'écrit', detail: 'Le rendez-vous s’écrit dans l’agenda Google, avec un lien Meet pour une séance en visio.' },
        { id: 'rdv_reserve_confirmation', nature: 'message', libelle: 'Confirmation', sous: 'e-mail · SMS', message: 'seance_confirmation', canaux: ['email', 'sms'],
          detail: 'Part une fois l’agenda écrit.',
          contenu: ['lien du questionnaire : si le type le demande et qu’il manque', 'lien de paiement : si payante et pas payée', 'phrase sur l’enregistrement : premier échange'] },
        { id: 'rdv_reserve_alerte', nature: 'alerte', libelle: 'Réservation', sous: 'tout de suite', alerte: 'alerte_reservation', detail: 'Vous êtes prévenu de la réservation, sans rien de ce que la personne a écrit.' },
        { id: 'rdv_reserve_lettre', nature: 'lettre', libelle: 'Lettre', sous: 'une seule fois', detail: 'La personne est ajoutée à la liste de la lettre d’information, à sa première réservation venue du site.',
          ailleurs: { libelle: 'La liste, dans Services › Brevo', adresse: '#reglages/services/brevo' } },
        { id: 'rdv_reserve_conversion', nature: 'ads', libelle: 'Conversion', sous: '1er rendez-vous', selon: 'rencontre',
          detail: 'Une conversion est envoyée à Google Ads.', conditions: ['un premier rendez-vous', 'venu d’une annonce'],
          ailleurs: { libelle: 'Sa valeur, dans Services › Google Ads', adresse: '#reglages/services/google_ads' } },
      ] },
    { id: 'rdv_pose', qui: 'vous', quand: 'Vous posez un rendez-vous',
      detail: 'Depuis Gestion. La confirmation part toujours : il n’y a pas de case « Prévenir » à la création. Ni alerte, ni lettre, ni conversion.',
      effets: [
        { id: 'rdv_pose_agenda', nature: 'agenda', libelle: 'Agenda', sous: 'écrit', detail: 'Le rendez-vous s’écrit dans l’agenda Google.' },
        { id: 'rdv_pose_confirmation', nature: 'message', libelle: 'Confirmation', sous: 'e-mail · SMS', message: 'seance_confirmation', canaux: ['email', 'sms'],
          detail: 'Le même texte que pour une réservation sur le site.' },
      ] },
    { id: 'rdv_questionnaire', qui: 'personne', quand: 'Le questionnaire de santé arrive', signalements: ['second_questionnaire', 'ecart_fiche'],
      detail: 'Un second questionnaire pour une même séance, ou une fiche qui ne correspond pas, est signalé ici.',
      effets: [
        { id: 'rdv_questionnaire_accuse', nature: 'message', libelle: 'Questionnaire reçu', sous: 'e-mail', message: 'questionnaire_accuse', canaux: ['email'], selon: 'questionnaire',
          detail: 'Un accusé de réception, sans aucune des réponses.' },
        { id: 'rdv_questionnaire_alerte', nature: 'alerte', libelle: 'Questionnaire', sous: 'pour vous', alerte: 'alerte_questionnaire', selon: 'questionnaire',
          detail: 'Vous êtes prévenu de son arrivée, jamais de son contenu.' },
        { id: 'rdv_questionnaire_fiche', nature: 'etat', libelle: 'Fiche complétée', selon: 'questionnaire', detail: 'Ce qui manquait à la fiche se complète depuis le questionnaire.' },
        { id: 'rdv_questionnaire_relire', nature: 'a_traiter', libelle: 'Relire', sous: 'si séance ≤ 7 j', selon: 'questionnaire',
          detail: '« Relire le questionnaire » apparaît dans Aujourd’hui.', conditions: ['si la séance est dans les 7 jours'] },
      ] },
    { id: 'rdv_temps', qui: 'temps', quand: 'Avant la séance',
      detail: 'Chaque envoi part à son délai, à l’heure des rappels. Un rappel qui tomberait moins d’une heure après la confirmation ne part pas.',
      effets: [
        { id: 'rdv_rappel_paiement', nature: 'message', libelle: 'Rappel paiement', sous: 'si non payée', titre: 'Rappel de paiement', message: 'seance_paiement_rappel', canaux: ['email'],
          delais: ['rappel_paiement_avant_h', 'rappel_heure'], selon: 'payant', conditions: ['si la séance est payante', 'ni payée, ni en attente d’espèces'] },
        { id: 'rdv_rappel_email', nature: 'message', libelle: 'Rappel', sous: 'e-mail', titre: 'Rappel par e-mail', message: 'seance_rappel', canaux: ['email'],
          delais: ['rappel_email_avant_h', 'rappel_heure'] },
        { id: 'rdv_rappel_questionnaire', nature: 'message', libelle: 'Rappel quest.', sous: 'si manquant', titre: 'Rappel du questionnaire', message: 'questionnaire_rappel', canaux: ['email'],
          delais: ['rappel_questionnaire_avant_h', 'rappel_heure'], selon: 'questionnaire', conditions: ['si le type le demande', 's’il n’est pas arrivé', 'une seule fois'] },
        { id: 'rdv_rappel_sms', nature: 'message', libelle: 'Rappel', sous: 'SMS', titre: 'Rappel par SMS', message: 'seance_rappel', canaux: ['sms'],
          delais: ['rappel_sms_avant_h', 'rappel_heure'] },
        { id: 'rdv_questionnaire_manquant', nature: 'alerte', libelle: 'Quest. manquant', sous: 'la veille', titre: 'Questionnaire manquant', alerte: 'alerte_questionnaire_manquant',
          selon: 'questionnaire', detail: 'La veille de la séance, s’il manque encore.' },
      ] },
  ] },
  { titre: 'Quand le rendez-vous change', declencheurs: [
    { id: 'rdv_deplace', qui: 'vous', quand: 'Vous déplacez le rendez-vous',
      effets: [
        { id: 'rdv_deplace_agenda', nature: 'agenda', libelle: 'Agenda', sous: 'déplacé' },
        { id: 'rdv_deplace_message', nature: 'message', libelle: 'Déplacement', sous: 'si « Prévenir »', message: 'seance_deplacement', canaux: ['email', 'sms'],
          conditions: ['si « Prévenir la personne » est cochée (coché par défaut)'] },
        { id: 'rdv_deplace_rappels', nature: 'etat', libelle: 'Rappels', sous: 'recalculés', detail: 'Les rappels de l’ancienne date tombent ; ceux de la nouvelle s’inscrivent.' },
        { id: 'rdv_deplace_liste', nature: 'etat', libelle: 'Créneau', sous: 'à la liste d’attente', selon: 'liste_attente', detail: 'Le créneau quitté est proposé à la liste d’attente.' },
      ] },
    { id: 'rdv_annule', qui: 'vous', quand: 'Vous annulez',
      effets: [
        { id: 'rdv_annule_agenda', nature: 'agenda', libelle: 'Agenda', sous: 'retiré' },
        { id: 'rdv_annule_message', nature: 'message', libelle: 'Annulation', sous: 'si « Prévenir »', message: 'seance_annulation', canaux: ['email', 'sms'],
          conditions: ['si « Prévenir la personne » est cochée'] },
        { id: 'rdv_annule_conversion', nature: 'ads', libelle: 'Conversion', sous: 'retirée', selon: 'rencontre' },
        { id: 'rdv_annule_liste', nature: 'etat', libelle: 'Créneau', sous: 'à la liste d’attente', selon: 'liste_attente' },
      ] },
    { id: 'rdv_libere', qui: 'gestion', quand: 'Un créneau se libère',
      detail: 'À toutes les personnes concernées en même temps, avec un bouton pour prendre le créneau. S’il est pris entre-temps, le message ne part pas.',
      effets: [
        { id: 'rdv_libere_message', nature: 'message', libelle: 'Créneau libéré', sous: 'e-mail', message: 'creneau_libere', canaux: ['email'], selon: 'liste_attente',
          delais: ['liste_attente_creneau_min_h', 'liste_attente_seance_min_h', 'liste_attente_personnes_max'],
          conditions: ['liste d’attente cochée', 'même type et même durée', 'rendez-vous plus tardif'] },
      ] },
    { id: 'rdv_avance', qui: 'personne', quand: 'Une personne avance son rendez-vous',
      detail: 'Sur un créneau libéré. Son ancien créneau se libère à son tour : l’étape précédente recommence.',
      effets: [
        { id: 'rdv_avance_message', nature: 'message', libelle: 'Rendez-vous avancé', sous: 'e-mail · SMS', message: 'seance_avancee', canaux: ['email', 'sms'], selon: 'liste_attente' },
        { id: 'rdv_avance_alerte', nature: 'alerte', libelle: 'Avancé', sous: 'pour vous', alerte: 'alerte_avance', selon: 'liste_attente' },
        { id: 'rdv_avance_agenda', nature: 'agenda', libelle: 'Agenda', sous: 'déplacé', selon: 'liste_attente' },
        { id: 'rdv_avance_liberation', nature: 'etat', libelle: 'Ancien créneau', sous: 'se libère', selon: 'liste_attente' },
      ] },
    { id: 'rdv_agenda_echec', qui: 'gestion', quand: 'L’agenda Google n’a pas suivi',
      effets: [
        { id: 'rdv_agenda_alerte', nature: 'alerte', libelle: 'Agenda en échec', sous: 'pour vous', alerte: 'alerte_agenda' },
        { id: 'rdv_agenda_reessai', nature: 'etat', libelle: 'Réessai', sous: 'automatique', detail: 'Gestion réessaie seule.' },
      ] },
    { id: 'rdv_annule_personne', qui: 'personne', quand: 'La personne annule elle-même', bientot: true,
      detail: 'Pas encore possible depuis le site : l’alerte est déjà prête.',
      effets: [
        { id: 'rdv_annule_personne_alerte', nature: 'alerte', libelle: 'Annulation', sous: 'pas encore possible', alerte: 'alerte_annulation', bientot: true },
      ] },
  ] },
  { titre: 'Le paiement et l’après', declencheurs: [
    { id: 'rdv_paie', qui: 'personne', quand: 'La personne paie en ligne', signalements: ['paiement_tardif', 'paiement_ecart'],
      detail: 'Par le lien reçu. Si elle a fermé l’onglet, Gestion relit le paiement seule.',
      effets: [
        { id: 'rdv_paie_etat', nature: 'etat', libelle: 'Payée', selon: 'payant' },
        { id: 'rdv_paie_alerte', nature: 'alerte', libelle: 'Paiement reçu', sous: 'pour vous', alerte: 'alerte_paiement', selon: 'payant' },
        { id: 'rdv_paie_facture', nature: 'facture', libelle: 'Facture', sous: 'après la séance', selon: 'payant',
          detail: 'Un brouillon dans Qonto, créé après la séance : Qonto refuse une date future.' },
      ] },
    { id: 'rdv_paiement_refuse', qui: 'gestion', quand: 'Stancer refuse le paiement',
      effets: [{ id: 'rdv_paiement_refuse_alerte', nature: 'alerte', libelle: 'Paiement refusé', sous: 'pour vous', alerte: 'alerte_paiement_refuse', selon: 'payant' }] },
    { id: 'rdv_main', qui: 'vous', quand: 'Espèces, virement, terminal', manuel: true,
      effets: [{ id: 'rdv_main_facture', nature: 'main', libelle: 'Facture', sous: 'bouton sur la séance', manuel: true, detail: 'Rien d’automatique : la facture se crée par un bouton, sur l’écran de la séance.' }] },
    { id: 'rdv_apres', qui: 'temps', quand: 'La séance est passée',
      effets: [
        { id: 'rdv_apres_clore', nature: 'a_traiter', libelle: 'Clore la séance', sous: 'si encore « prévue »' },
        { id: 'rdv_apres_notes', nature: 'a_traiter', libelle: 'Écrire les notes', sous: 'après 14 jours', detail: 'Une séance réalisée, sans notes depuis 14 jours.' },
      ] },
    { id: 'rdv_sans_fiche', qui: 'gestion', quand: 'Réservation sans fiche reconnue',
      effets: [{ id: 'rdv_sans_fiche_rattacher', nature: 'a_traiter', libelle: 'Rattacher', detail: '« Rattacher la réservation » apparaît dans Aujourd’hui.' }] },
  ] },
];

// ─── Stages ─────────────────────────────────────────────────────────────────

const STAGES: PartieFlux[] = [
  { titre: 'Le stage', declencheurs: [
    { id: 'st_publie', qui: 'vous', quand: 'Vous publiez ou retirez un stage', signalements: ['site_echec'],
      effets: [{ id: 'st_publie_site', nature: 'site', libelle: 'Page du stage', sous: 'écrite ou retirée',
        detail: 'La page du stage s’écrit ou se retire sur luminose.fr. Stages à venir seulement ; un refus est signalé.',
        ailleurs: { libelle: 'Le site, dans Services', adresse: '#reglages/services/site' } }] },
  ] },
  { titre: 'L’inscription', declencheurs: [
    { id: 'st_gratuit', qui: 'personne', quand: 'Inscription à un stage gratuit',
      effets: [
        { id: 'st_gratuit_confirmation', nature: 'message', libelle: 'Confirmation', sous: 'e-mail', message: 'inscription_confirmation', canaux: ['email'] },
        { id: 'st_gratuit_lettre', nature: 'lettre', libelle: 'Lettre', sous: 'une seule fois' },
      ] },
    { id: 'st_carte', qui: 'personne', quand: 'Inscription payée par carte', signalements: ['paiement_tardif', 'paiement_ecart'],
      detail: 'Le questionnaire de santé est demandé si le stage contient du breathwork.',
      effets: [
        { id: 'st_carte_etat', nature: 'etat', libelle: 'Payée' },
        { id: 'st_carte_confirmation', nature: 'message', libelle: 'Confirmation', sous: 'e-mail', message: 'inscription_confirmation', canaux: ['email'] },
        { id: 'st_carte_alerte', nature: 'alerte', libelle: 'Paiement reçu', sous: 'pour vous', alerte: 'alerte_paiement' },
        { id: 'st_carte_lettre', nature: 'lettre', libelle: 'Lettre', sous: 'une seule fois' },
      ] },
    { id: 'st_virement', qui: 'personne', quand: 'Inscription « par virement »',
      detail: 'Pas d’alerte pour vous. La place reste gardée.',
      effets: [
        { id: 'st_virement_message', nature: 'message', libelle: 'Paiement en attente', sous: 'e-mail', message: 'inscription_paiement_attente', canaux: ['email'], attendSansIban: true,
          contenu: ['les coordonnées bancaires', 'un lien pour payer plutôt par carte'], ailleurs: MISE_EN_PAGE },
        { id: 'st_virement_iban', nature: 'a_traiter', libelle: 'Saisir l’IBAN', sous: 'tant qu’il manque',
          detail: '« Saisir les coordonnées bancaires » apparaît dans Aujourd’hui tant qu’elles manquent.', ailleurs: MISE_EN_PAGE },
        { id: 'st_virement_lettre', nature: 'lettre', libelle: 'Lettre', sous: 'une seule fois' },
      ] },
    { id: 'st_non_abouti', qui: 'temps', quand: 'Carte commencée, non aboutie',
      effets: [{ id: 'st_non_abouti_message', nature: 'message', libelle: 'Carte non aboutie', sous: 'e-mail', titre: 'Paiement par carte non abouti',
        message: 'inscription_paiement_carte', canaux: ['email'], delais: ['retenue_carte_h'], contenu: ['le lien de paiement', 'les coordonnées bancaires'] }] },
    { id: 'st_impaye', qui: 'temps', quand: 'Toujours pas payée',
      detail: 'Au premier des deux délais. Jamais moins d’un jour après l’inscription. Le rappel part entre l’heure des rappels et 21 h. La place reste gardée.',
      effets: [
        { id: 'st_impaye_rappel', nature: 'message', libelle: 'Rappel paiement', sous: 'e-mail', titre: 'Rappel de paiement', message: 'inscription_relance', canaux: ['email'],
          delais: ['relance_inscription_h', 'relance_avant_stage_h'] },
        { id: 'st_impaye_contacter', nature: 'a_traiter', libelle: 'À contacter', titre: 'À contacter', delais: ['a_contacter_inscription_h', 'a_contacter_avant_stage_h'],
          detail: 'L’inscription passe « À contacter », dans Aujourd’hui et sur la ligne de la personne.' },
      ] },
    { id: 'st_inscrit', qui: 'vous', quand: 'Vous inscrivez quelqu’un',
      effets: [{ id: 'st_inscrit_message', nature: 'message', libelle: 'Paiement en attente', sous: 'si virement', message: 'inscription_paiement_attente', canaux: ['email'],
        attendSansIban: true, conditions: ['par virement ; sinon, rien ne part'] }] },
    { id: 'st_encaisse', qui: 'vous', quand: 'Vous encaissez à la main',
      effets: [
        { id: 'st_encaisse_confirmation', nature: 'message', libelle: 'Confirmation', sous: 'e-mail', message: 'inscription_confirmation', canaux: ['email'] },
        { id: 'st_encaisse_facture', nature: 'facture', libelle: 'Facture', sous: 'brouillon' },
      ] },
    { id: 'st_annule', qui: 'vous', quand: 'L’inscription est annulée',
      effets: [
        { id: 'st_annule_message', nature: 'message', libelle: 'Annulation', sous: 'e-mail', message: 'inscription_annulation', canaux: ['email'] },
        { id: 'st_annule_place', nature: 'etat', libelle: 'Place', sous: 'libérée' },
      ] },
  ] },
  { titre: 'Avant et après', declencheurs: [
    { id: 'st_semaine', qui: 'vous', quand: 'Une semaine avant', manuel: true,
      effets: [{ id: 'st_semaine_infos', nature: 'main', libelle: 'Écrire aux inscrits', sous: 'à la main', manuel: true,
        detail: 'Les infos pratiques, écrites par vous, depuis l’onglet Messages du stage.' }] },
    { id: 'st_fin', qui: 'temps', quand: 'Le stage est terminé',
      effets: [{ id: 'st_fin_factures', nature: 'facture', libelle: 'Factures', sous: 'une par inscription', detail: 'Un brouillon par inscription payée, du montant payé.' }] },
  ] },
];

// ─── Ventes ─────────────────────────────────────────────────────────────────

const VENTES: PartieFlux[] = [
  { titre: 'L’Oracle', declencheurs: [
    { id: 've_commande', qui: 'personne', quand: 'Une commande est payée', signalements: ['paiement_ecart'],
      detail: 'Le montant vient des réglages, jamais de la page. Si la personne a fermé l’onglet, Gestion relit le paiement seule.',
      effets: [
        { id: 've_commande_confirmation', nature: 'message', libelle: 'Confirmation', sous: 'e-mail', titre: 'Confirmation de commande', message: 'oracle_confirmation', canaux: ['email'] },
        { id: 've_commande_facture', nature: 'facture', libelle: 'Facture', sous: 'livre + livraison' },
        { id: 've_commande_fiche', nature: 'etat', libelle: 'Fiche client', sous: 'retrouvée ou créée' },
        { id: 've_commande_lettre', nature: 'lettre', libelle: 'Lettre', sous: 'une seule fois' },
        { id: 've_commande_alerte', nature: 'alerte', libelle: 'Commande', sous: 'pour vous', alerte: 'alerte_commande' },
      ] },
    { id: 've_refuse', qui: 'gestion', quand: 'Stancer refuse le paiement',
      effets: [{ id: 've_refuse_alerte', nature: 'alerte', libelle: 'Paiement refusé', sous: 'pour vous', alerte: 'alerte_paiement_refuse' }] },
    { id: 've_expediee', qui: 'vous', quand: 'Vous marquez « expédiée »', manuel: true,
      effets: [{ id: 've_expediee_rien', nature: 'etat', libelle: 'Rien ne part', manuel: true }] },
    { id: 've_annulee', qui: 'vous', quand: 'Vous annulez une commande non payée', manuel: true,
      effets: [{ id: 've_annulee_liste', nature: 'etat', libelle: 'Quitte la liste', manuel: true }] },
  ] },
];

// ─── Ce qui vaut pour tout ──────────────────────────────────────────────────

const TOUT: PartieFlux[] = [
  { titre: 'Quand quelque chose coince', declencheurs: [
    { id: 'to_echec', qui: 'gestion', quand: 'Un envoi échoue',
      detail: 'Un e-mail, un SMS, une conversion, une facture ou un ajout à la lettre.',
      effets: [
        { id: 'to_echec_reessais', nature: 'etat', libelle: 'Réessais', sous: 'puis l’échec', ailleurs: { libelle: 'Essais avant l’échec, dans Réception du site', adresse: '#reglages/reception' } },
        { id: 'to_echec_alerte', nature: 'alerte', libelle: 'Échec d’un envoi', sous: 'pour vous', alerte: 'alerte_echec' },
      ] },
    { id: 'to_service', qui: 'gestion', quand: 'Un service est déconnecté', signalements: ['canal_en_attente'],
      effets: [{ id: 'to_service_attente', nature: 'etat', libelle: 'Ses envois attendent', sous: 'rien ne se perd', ailleurs: { libelle: 'Services', adresse: '#reglages/services' } }] },
    { id: 'to_limite', qui: 'gestion', quand: 'Une limite par jour est atteinte', signalements: ['borne_atteinte'],
      effets: [{ id: 'to_limite_attente', nature: 'etat', libelle: 'Le reste attend', sous: 'le lendemain', ailleurs: { libelle: 'Limites, dans Réception du site', adresse: '#reglages/reception' } }] },
    { id: 'to_texte', qui: 'gestion', quand: 'Un message n’a pas de texte', signalements: ['modele_absent'],
      effets: [{ id: 'to_texte_attente', nature: 'etat', libelle: 'Il attend', sous: 'signalé' }] },
    { id: 'to_ecart', qui: 'personne', quand: 'Paiement tardif ou d’un autre montant',
      effets: [{ id: 'to_ecart_signale', nature: 'etat', libelle: 'Enregistré, signalé', sous: 'place non reprise' }] },
    { id: 'to_retenus', qui: 'vous', quand: 'Vous retenez les messages aux clients',
      effets: [{ id: 'to_retenus_attente', nature: 'etat', libelle: 'Rien ne part', sous: 'tout attend', ailleurs: { libelle: 'L’interrupteur, dans Réception du site', adresse: '#reglages/reception' } }] },
  ] },
];

export const FLUX: Record<TypologieFlux, PartieFlux[]> = { rdv: RDV, stages: STAGES, ventes: VENTES, tout: TOUT };

/** Tous les effets, avec leur typologie et leur déclencheur : de quoi les retrouver par leur identifiant. */
export const effetsDuFlux = (): { typologie: TypologieFlux; declencheur: DeclencheurFlux; effet: EffetFlux }[] =>
  (Object.keys(FLUX) as TypologieFlux[]).flatMap((typologie) =>
    FLUX[typologie].flatMap((p) => p.declencheurs.flatMap((declencheur) => declencheur.effets.map((effet) => ({ typologie, declencheur, effet })))));

/** Tous les déclencheurs, avec leur typologie. */
export const declencheursDuFlux = (): { typologie: TypologieFlux; declencheur: DeclencheurFlux }[] =>
  (Object.keys(FLUX) as TypologieFlux[]).flatMap((typologie) => FLUX[typologie].flatMap((p) => p.declencheurs.map((declencheur) => ({ typologie, declencheur }))));

// ─── Ce qui attend ──────────────────────────────────────────────────────────

/**
 * Ce que le serveur dit de ce qui empêche un envoi de partir
 * (`GET /api/messages/flux`, `clients/flux.ts`) : la forme lue par l'écran.
 */
export type EtatBloquant = {
  envoisOuverts: boolean;
  canaux: { email: string | null; sms: string | null };
  iban: boolean;
  limites: { email: boolean; sms: boolean };
  textesAbsents: string[];
};

/** Une cause : pourquoi des modules attendent, et où le corriger. */
export type CauseBlocage = {
  id: string;
  raison: string;
  lien: { libelle: string; adresse: string };
  /** Les modules concernés, dans l'ordre du Flux. */
  effets: { typologie: TypologieFlux; effet: EffetFlux; declencheur: DeclencheurFlux }[];
};

const RAISONS_EMAIL: Record<string, CauseBlocage['lien'] & { raison: string }> = {
  google_non_relie: { raison: 'Le compte Google n’est pas relié : aucun e-mail ne part.', libelle: 'Relier Google', adresse: '#reglages/services/google' },
  gmail_droit_absent: { raison: 'Google est relié sans le droit d’envoyer les e-mails.', libelle: 'Donner ce droit, dans Services › Google', adresse: '#reglages/services/google' },
  acces_refuse: { raison: 'Google a refusé l’accès au dernier passage.', libelle: 'Relier de nouveau Google', adresse: '#reglages/services/google' },
  detournement_absent: { raison: 'La recette n’a pas d’adresse où détourner les e-mails.', libelle: 'La saisir, dans Recette', adresse: '#reglages/recette' },
};
const RAISONS_SMS: Record<string, CauseBlocage['lien'] & { raison: string }> = {
  brevo_cle_absente: { raison: 'Brevo n’a pas de clé : aucun SMS ne part.', libelle: 'La saisir, dans Services › Brevo', adresse: '#reglages/services/brevo' },
  sms_expediteur_absent: { raison: 'Les SMS n’ont pas de nom d’expéditeur.', libelle: 'Le saisir, dans la mise en page', adresse: '#reglages/flux/mise-en-page' },
  acces_refuse: { raison: 'Brevo a refusé l’accès au dernier passage.', libelle: 'Vérifier la clé, dans Services › Brevo', adresse: '#reglages/services/brevo' },
  detournement_absent: { raison: 'La recette n’a pas de numéro où détourner les SMS.', libelle: 'Le saisir, dans Recette', adresse: '#reglages/recette' },
};

/**
 * Les envois qui attendent, cause par cause (« N envois attendent »). Un module
 * peut attendre pour plusieurs causes ; il ne compte qu'une fois dans
 * `modulesBloques`. Seuls les messages à la personne sont concernés : les
 * alertes de Florent ont leurs propres canaux, réglés dans Alertes.
 */
export const causesDeBlocage = (e: EtatBloquant): CauseBlocage[] => {
  const messages = effetsDuFlux().filter((x) => x.effet.nature === 'message' && x.effet.message);
  const par = (canal: CanalFlux) => messages.filter((x) => x.effet.canaux?.includes(canal));
  const causes: CauseBlocage[] = [];
  if (!e.envoisOuverts) {
    causes.push({ id: 'retenus', raison: 'Les messages aux clients sont retenus : rien ne part.',
      lien: { libelle: 'L’interrupteur, dans Réception du site', adresse: '#reglages/reception' }, effets: messages });
  }
  const email = e.canaux.email ? RAISONS_EMAIL[e.canaux.email] ?? { raison: 'Les e-mails ne peuvent pas partir.', libelle: 'Services', adresse: '#reglages/services' } : null;
  if (email) causes.push({ id: 'canal_email', raison: email.raison, lien: { libelle: email.libelle, adresse: email.adresse }, effets: par('email') });
  const sms = e.canaux.sms ? RAISONS_SMS[e.canaux.sms] ?? { raison: 'Les SMS ne peuvent pas partir.', libelle: 'Services', adresse: '#reglages/services' } : null;
  if (sms) causes.push({ id: 'canal_sms', raison: sms.raison, lien: { libelle: sms.libelle, adresse: sms.adresse }, effets: par('sms') });
  if (!e.iban) {
    causes.push({ id: 'iban', raison: 'Les coordonnées bancaires manquent : le message du virement ne part pas.',
      lien: { libelle: 'Les saisir, dans la mise en page', adresse: '#reglages/flux/mise-en-page' }, effets: messages.filter((x) => x.effet.attendSansIban) });
  }
  // Une seule ligne pour tous les textes absents ; le lien ouvre le premier.
  const sansTexte = messages.filter((x) => x.effet.message && e.textesAbsents.includes(x.effet.message) && x.effet.canaux?.includes('email'));
  if (sansTexte.length) {
    const un = new Set(sansTexte.map((x) => x.effet.message)).size === 1;
    causes.push({ id: 'textes', raison: un ? 'Ce message n’a pas de texte commun : il attend.' : 'Ces messages n’ont pas de texte commun : ils attendent.',
      lien: { libelle: un ? 'L’écrire' : 'Écrire le premier', adresse: `#reglages/flux/texte/${encodeURIComponent(sansTexte[0].effet.message!)}` }, effets: sansTexte });
  }
  if (e.limites.email) causes.push({ id: 'limite_email', raison: 'La limite d’e-mails du jour est atteinte : le reste part demain.',
    lien: { libelle: 'Les limites, dans Réception du site', adresse: '#reglages/reception' }, effets: par('email') });
  if (e.limites.sms) causes.push({ id: 'limite_sms', raison: 'La limite de SMS du jour est atteinte : le reste part demain.',
    lien: { libelle: 'Les limites, dans Réception du site', adresse: '#reglages/reception' }, effets: par('sms') });
  return causes.filter((c) => c.effets.length > 0);
};

/** Les modules qui attendent, chacun une fois, avec sa première cause. Le compte de la pastille. */
export const modulesBloques = (e: EtatBloquant): Map<string, { typologie: TypologieFlux; cause: CauseBlocage }> => {
  const m = new Map<string, { typologie: TypologieFlux; cause: CauseBlocage }>();
  for (const cause of causesDeBlocage(e)) for (const x of cause.effets) if (!m.has(x.effet.id)) m.set(x.effet.id, { typologie: x.typologie, cause });
  return m;
};
