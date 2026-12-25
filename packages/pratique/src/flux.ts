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
  /** Ce que fait l'effet, en une à trois phrases : obligatoire, c'est ce que le panneau dit d'abord. */
  detail: string;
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
  /** Les limites qui le bornent (clés de `reglages`, `LIMITES_FLUX`) : montrées ici, réglées dans Limites. */
  limites?: string[];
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
  ads: 'Google Ads', site: 'Site', a_traiter: 'À traiter', etat: 'Dans Gestion', main: 'À la main',
};

export const QUI: Record<QuiDeclenche, string> = { personne: 'La personne', vous: 'Vous', temps: 'Le temps', gestion: 'Gestion' };

/**
 * Les alertes de Florent (§14.6.4) : un réglage par évènement, un masque
 * (1 e-mail, 2 appareils abonnés, 3 les deux, 0 rien). Chacune se règle sur
 * son module, et nulle part ailleurs (le récapitulatif est parti le 17/12/2026).
 */
export const ALERTES_FLUX: readonly { cle: string; libelle: string }[] = [
  { cle: 'alerte_reservation', libelle: 'Un rendez-vous réservé sur le site ou posé par vous, avec son règlement et son questionnaire' },
  { cle: 'alerte_inscription', libelle: 'Une inscription à un stage faite sur le site, avec son règlement et son questionnaire' },
  { cle: 'alerte_questionnaire', libelle: 'Un questionnaire de santé reçu seul, après la réservation' },
  { cle: 'alerte_questionnaire_manquant', libelle: 'La veille, un questionnaire de santé toujours manquant' },
  { cle: 'alerte_avance', libelle: 'Un rendez-vous déplacé par vous, ou avancé par la personne' },
  { cle: 'alerte_annulation', libelle: 'Une annulation par vous (et, bientôt, par la personne)' },
  { cle: 'alerte_agenda', libelle: 'Un rendez-vous que l’agenda Google n’a pas pu suivre, ou effacé à la main de l’agenda' },
  { cle: 'alerte_paiement', libelle: 'Un paiement en ligne reçu plus tard, seul (séance ou stage)' },
  { cle: 'alerte_paiement_refuse', libelle: 'Un paiement par carte que Stancer a refusé de créer' },
  { cle: 'alerte_virement_attendu', libelle: 'À J-2, un virement choisi pour une séance et pas encore reçu' },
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
  'rappel_virement_avant_h', 'retenue_carte_h', 'relance_inscription_h', 'relance_avant_stage_h', 'a_contacter_inscription_h', 'a_contacter_avant_stage_h',
  'liste_attente_creneau_min_h', 'liste_attente_seance_min_h', 'liste_attente_personnes_max',
] as const;

/** Les réglages dont dépend l'instant d'un rappel déjà inscrit : à l'enregistrement, ils sont recalculés. */
export const REGLAGES_DES_RAPPELS = [
  'rappel_email_avant_h', 'rappel_sms_avant_h', 'rappel_heure', 'rappel_paiement_avant_h', 'rappel_questionnaire_avant_h', 'rappel_virement_avant_h',
] as const;

const MISE_EN_PAGE = { libelle: 'Coordonnées et habillage', adresse: '#reglages/coordonnees' };
const LIMITES = { libelle: 'Les limites, dans Système et services', adresse: '#reglages/limites' };

/**
 * Les limites de sécurité (17/12/2026) : réglées dans Système et services › Limites, et
 * nulle part ailleurs ; le Flux les montre, avec leur valeur, sur le module qu'elles bornent.
 */
export const LIMITES_FLUX: readonly { cle: string; libelle: string }[] = [
  { cle: 'commandes_reservation_max_jour', libelle: 'Réservations venues du site, par 24 heures' },
  { cle: 'commandes_questionnaire_max_jour', libelle: 'Questionnaires de santé venus du site, par 24 heures' },
  { cle: 'commandes_inscription_max_jour', libelle: 'Inscriptions aux stages venues du site, par 24 heures' },
  { cle: 'blocages_max_simultanes', libelle: 'Créneaux et places gardés en même temps' },
  { cle: 'retenues_site_max_evenement', libelle: 'Inscriptions non payées venues du site, par stage' },
  { cle: 'emails_max_jour', libelle: 'E-mails envoyés, par 24 heures' },
  { cle: 'sms_max_jour', libelle: 'SMS envoyés, par 24 heures' },
];

// ─── Rendez-vous ────────────────────────────────────────────────────────────

const RDV: PartieFlux[] = [
  { titre: 'Avant la séance', declencheurs: [
    { id: 'rdv_reserve', qui: 'personne', quand: 'Une personne réserve sur le site', signalements: ['conversion_non_importee'],
      detail: 'La personne envoie sa réservation complète sur luminose.fr : le créneau, ses coordonnées, si le type le demande le questionnaire de santé et, pour une séance payante, son règlement — par carte tout de suite, ou en espèces le jour même (jamais à distance). Rien ne part avant cet envoi. Dès qu’elle choisit son créneau, il lui est gardé quinze minutes, sans rien déclencher. Par carte, le paiement s’ouvre après l’envoi ; une carte qui n’aboutit pas ne défait rien, le rendez-vous reste. Votre alerte est une seule, qui dit tout : le règlement et le questionnaire joint. Elle part tout de suite ; par carte, dès que le paiement a abouti, ou au bout d’un quart d’heure s’il n’aboutit pas. Le reste, dans les cinq minutes.',
      effets: [
        { id: 'rdv_reserve_agenda', nature: 'agenda', libelle: 'Agenda', sous: 'écrit', detail: 'Le rendez-vous s’écrit dans l’agenda Google, avec un lien Meet pour une séance en visio.' },
        { id: 'rdv_reserve_confirmation', nature: 'message', libelle: 'Confirmation', sous: 'e-mail · SMS', message: 'seance_confirmation', canaux: ['email', 'sms'],
          detail: 'Un e-mail et un SMS confirment le rendez-vous à la personne, une fois qu’il est écrit dans l’agenda. Par carte, l’e-mail attend un quart d’heure l’issue du paiement : il dit alors « règlement reçu », ou que la carte n’a pas abouti et redonne le lien ; payé plus tôt, il part aussitôt.',
          contenu: ['lien du questionnaire : si le type le demande et qu’il manque (un rendez-vous posé par vous)', 'le règlement choisi : le lien de paiement (carte), les coordonnées bancaires (un virement, choisi par vous), ou « en espèces, le jour de la séance »', 'phrase sur l’enregistrement : premier échange'] },
        { id: 'rdv_reserve_alerte', nature: 'alerte', libelle: 'Réservation', sous: 'une seule, tout dit', alerte: 'alerte_reservation', detail: 'Une seule alerte pour la réservation : le créneau, le règlement (payé ou non) et, s’il est joint, que le questionnaire est arrivé — sans rien de ce que la personne a écrit. Elle part tout de suite ; par carte, dès que le paiement a abouti, ou au bout d’un quart d’heure s’il n’aboutit pas.' },
        { id: 'rdv_reserve_lettre', nature: 'lettre', libelle: 'Lettre', sous: 'une seule fois', detail: 'La personne est inscrite à la liste de la lettre d’information, dans Brevo, à sa première réservation venue du site. Une seule fois par fiche ; un rendez-vous posé par vous ne le fait jamais.',
          ailleurs: { libelle: 'La liste, dans Services › Brevo', adresse: '#reglages/services/brevo' } },
        { id: 'rdv_reserve_conversion', nature: 'ads', libelle: 'Conversion', sous: '1er rendez-vous', selon: 'rencontre',
          detail: 'Gestion envoie une conversion à Google Ads, pour que les annonces sachent qu’elles ont amené un premier rendez-vous. Hors production, rien ne part.', conditions: ['un premier rendez-vous', 'venu d’une annonce'],
          ailleurs: { libelle: 'Sa valeur, dans Services › Google Ads', adresse: '#reglages/services/google_ads' } },
      ] },
    { id: 'rdv_pose', qui: 'vous', quand: 'Vous posez un rendez-vous',
      detail: 'Depuis Gestion. Pour une séance payante, vous choisissez le règlement que la personne vous a dit — carte, virement, espèces (pas à distance) — et la séance l’attend. La confirmation part toujours : il n’y a pas de case « Prévenir » à la création. Ni lettre, ni conversion.',
      effets: [
        { id: 'rdv_pose_agenda', nature: 'agenda', libelle: 'Agenda', sous: 'écrit', detail: 'Le rendez-vous s’écrit dans l’agenda Google.' },
        { id: 'rdv_pose_confirmation', nature: 'message', libelle: 'Confirmation', sous: 'e-mail · SMS', message: 'seance_confirmation', canaux: ['email', 'sms'],
          detail: 'Un e-mail et un SMS confirment le rendez-vous à la personne : le même texte que pour une réservation sur le site. L’e-mail permet de régler comme elle l’a choisi : le lien de paiement par carte, les coordonnées bancaires pour un virement.' },
        { id: 'rdv_pose_alerte', nature: 'alerte', libelle: 'Rendez-vous posé', sous: 'pour vous', alerte: 'alerte_reservation',
          detail: 'Vous êtes prévenu du rendez-vous que vous venez de poser, comme d’une réservation faite sur le site : une trace sur le téléphone de chaque geste, le vôtre compris.' },
      ] },
    { id: 'rdv_questionnaire', qui: 'personne', quand: 'Le questionnaire de santé arrive', signalements: ['second_questionnaire', 'ecart_fiche'],
      detail: 'Réservé sur le site, un type qui le demande (le breathwork, par exemple) a son questionnaire rempli avant l’envoi : il arrive avec la réservation, jamais l’un sans l’autre. Pour un rendez-vous posé par vous, la personne le remplit par le lien de sa confirmation ou du rappel. Un second questionnaire pour une même séance, ou une fiche qui ne correspond pas, est signalé ici.',
      effets: [
        { id: 'rdv_questionnaire_accuse', nature: 'message', libelle: 'Questionnaire reçu', sous: 'e-mail', message: 'questionnaire_accuse', canaux: ['email'], selon: 'questionnaire',
          detail: 'Un e-mail confirme à la personne que son questionnaire est bien arrivé. Il ne reprend aucune de ses réponses.' },
        { id: 'rdv_questionnaire_alerte', nature: 'alerte', libelle: 'Questionnaire', sous: 's’il arrive seul', alerte: 'alerte_questionnaire', selon: 'questionnaire',
          detail: 'Vous êtes prévenu de son arrivée, jamais de son contenu. Arrivé avec la réservation, il est dit dans l’alerte de la réservation : pas d’alerte de plus.' },
        { id: 'rdv_questionnaire_fiche', nature: 'etat', libelle: 'Fiche complétée', selon: 'questionnaire', detail: 'Les champs vides de la fiche du client se remplissent avec ce que la personne a donné, et la personne de confiance est ajoutée si la fiche n’en a pas. Rien de ce qui est déjà sur la fiche n’est remplacé : un écart (autre téléphone, autre e-mail, autre personne de confiance) est signalé ici.' },
        { id: 'rdv_questionnaire_relire', nature: 'a_traiter', libelle: 'Relire', sous: 'si séance ≤ 7 j', selon: 'questionnaire',
          detail: 'Une tâche « Relire le questionnaire » apparaît dans Aujourd’hui, si la séance a lieu dans les 7 jours.', conditions: ['si la séance est dans les 7 jours'] },
      ] },
    { id: 'rdv_temps', qui: 'temps', quand: 'Avant la séance',
      detail: 'Chaque envoi part à son délai, à l’heure des rappels. Un rappel qui tomberait moins d’une heure après la prise du rendez-vous ne part pas.',
      effets: [
        { id: 'rdv_rappel_paiement', nature: 'message', libelle: 'Rappel paiement', detail: 'Un e-mail rappelle à la personne de régler sa séance, avec le lien de paiement. Les coordonnées bancaires n’y sont que pour un virement, choisi par vous. Il ne part pas si elle a payé, ou choisi les espèces, entre-temps.', sous: 'si non payée', titre: 'Rappel de paiement', message: 'seance_paiement_rappel', canaux: ['email'],
          delais: ['rappel_paiement_avant_h', 'rappel_heure'], selon: 'payant', conditions: ['si la séance est payante', 'ni payée, ni en attente d’espèces', 'pas par virement (rappel ci-dessous)'] },
        { id: 'rdv_rappel_virement', nature: 'message', libelle: 'Rappel virement', detail: 'Le même rappel de paiement, plus près de la séance, pour une personne qui a choisi le virement et dont le virement n’est pas marqué reçu.', sous: 'si virement', titre: 'Rappel du virement', message: 'seance_paiement_rappel', canaux: ['email'],
          delais: ['rappel_virement_avant_h', 'rappel_heure'], selon: 'payant', conditions: ['règlement par virement', 'pas encore marquée payée'] },
        { id: 'rdv_virement_attendu', nature: 'alerte', libelle: 'Virement', sous: 'J-2', titre: 'Virement à vérifier', alerte: 'alerte_virement_attendu', selon: 'payant',
          detail: 'Deux jours avant la séance, à l’heure des rappels, vous êtes prévenu si la personne a choisi le virement et que la séance n’est pas marquée payée : regardez le compte, et marquez-la « payée » si le virement est arrivé.' },
        { id: 'rdv_rappel_email', nature: 'message', libelle: 'Rappel', detail: 'Un e-mail rappelle le rendez-vous à la personne. Il part même si la séance est payée ; il tombe si elle est annulée, et suit la nouvelle date si elle est déplacée.', sous: 'e-mail', titre: 'Rappel par e-mail', message: 'seance_rappel', canaux: ['email'],
          delais: ['rappel_email_avant_h', 'rappel_heure'] },
        { id: 'rdv_rappel_questionnaire', nature: 'message', libelle: 'Rappel quest.', detail: 'Un e-mail redemande le questionnaire de santé, s’il n’est toujours pas arrivé. Une seule fois par séance.', sous: 'si manquant', titre: 'Rappel du questionnaire', message: 'questionnaire_rappel', canaux: ['email'],
          delais: ['rappel_questionnaire_avant_h', 'rappel_heure'], selon: 'questionnaire', conditions: ['si le type le demande', 's’il n’est pas arrivé', 'une seule fois'] },
        { id: 'rdv_rappel_sms', nature: 'message', libelle: 'Rappel', detail: 'Un SMS rappelle le rendez-vous à la personne. Il tombe si la séance est annulée, et suit la nouvelle date si elle est déplacée.', sous: 'SMS', titre: 'Rappel par SMS', message: 'seance_rappel', canaux: ['sms'],
          delais: ['rappel_sms_avant_h', 'rappel_heure'] },
        { id: 'rdv_questionnaire_manquant', nature: 'alerte', libelle: 'Quest. manquant', sous: 'la veille', titre: 'Questionnaire manquant', alerte: 'alerte_questionnaire_manquant',
          selon: 'questionnaire', detail: 'Vous êtes prévenu la veille de la séance si le questionnaire de santé n’est toujours pas arrivé.' },
      ] },
  ] },
  { titre: 'Quand le rendez-vous change', declencheurs: [
    { id: 'rdv_deplace', qui: 'vous', quand: 'Vous déplacez le rendez-vous',
      effets: [
        { id: 'rdv_deplace_agenda', nature: 'agenda', libelle: 'Agenda', detail: 'L’évènement de l’agenda Google prend la nouvelle date.', sous: 'déplacé' },
        { id: 'rdv_deplace_message', nature: 'message', libelle: 'Déplacement', detail: 'Un e-mail et un SMS annoncent la nouvelle date à la personne, si la case « Prévenir la personne » est restée cochée.', sous: 'si « Prévenir »', message: 'seance_deplacement', canaux: ['email', 'sms'],
          conditions: ['si « Prévenir la personne » est cochée (coché par défaut)'] },
        { id: 'rdv_deplace_alerte', nature: 'alerte', libelle: 'Déplacé', sous: 'pour vous', alerte: 'alerte_avance',
          detail: 'Vous êtes prévenu du déplacement : l’ancienne date et la nouvelle.' },
        { id: 'rdv_deplace_rappels', nature: 'etat', libelle: 'Rappels', sous: 'recalculés', detail: 'Les rappels de l’ancienne date tombent ; ceux de la nouvelle s’inscrivent.' },
        { id: 'rdv_deplace_liste', nature: 'etat', libelle: 'Créneau', sous: 'à la liste d’attente', selon: 'liste_attente', detail: 'L’ancien créneau est proposé par e-mail aux personnes de la liste d’attente (voir « Un créneau se libère »). Rien n’est proposé si le nouveau rendez-vous recouvre l’ancien.' },
      ] },
    { id: 'rdv_annule', qui: 'vous', quand: 'Vous annulez',
      effets: [
        { id: 'rdv_annule_agenda', nature: 'agenda', libelle: 'Agenda', detail: 'L’évènement est supprimé de l’agenda Google.', sous: 'retiré' },
        { id: 'rdv_annule_message', nature: 'message', libelle: 'Annulation', detail: 'Un e-mail et un SMS annoncent l’annulation à la personne, si la case « Prévenir la personne » est restée cochée et que la séance est à venir. Les rappels prévus tombent.', sous: 'si « Prévenir »', message: 'seance_annulation', canaux: ['email', 'sms'],
          conditions: ['si « Prévenir la personne » est cochée'] },
        { id: 'rdv_annule_conversion', nature: 'ads', libelle: 'Conversion', detail: 'Si la conversion de ce premier rendez-vous était déjà partie vers Google Ads, Gestion la retire, pour que les annonces ne comptent pas un rendez-vous qui n’a pas eu lieu. Si elle n’était pas encore partie, elle ne part plus.', sous: 'retirée', selon: 'rencontre' },
        { id: 'rdv_annule_alerte', nature: 'alerte', libelle: 'Annulation', sous: 'pour vous', alerte: 'alerte_annulation',
          detail: 'Vous êtes prévenu de l’annulation : qui, et le rendez-vous annulé.' },
        { id: 'rdv_annule_liste', nature: 'etat', libelle: 'Créneau', detail: 'Le créneau libéré est proposé par e-mail aux personnes de la liste d’attente (voir « Un créneau se libère »).', sous: 'à la liste d’attente', selon: 'liste_attente' },
      ] },
    { id: 'rdv_libere', qui: 'gestion', quand: 'Un créneau se libère',
      detail: 'À toutes les personnes concernées en même temps, avec un bouton pour prendre le créneau. S’il est pris entre-temps, le message ne part pas.',
      effets: [
        { id: 'rdv_libere_message', nature: 'message', libelle: 'Créneau libéré', detail: 'Un e-mail propose le créneau à chaque personne qui a coché la liste d’attente et attend un rendez-vous plus tardif, du même type et de même durée — les plus anciennes réservations d’abord, jusqu’au nombre réglé. Tous le reçoivent en même temps ; la première qui clique le prend.', sous: 'e-mail', message: 'creneau_libere', canaux: ['email'], selon: 'liste_attente',
          delais: ['liste_attente_creneau_min_h', 'liste_attente_seance_min_h', 'liste_attente_personnes_max'],
          conditions: ['liste d’attente cochée', 'même type et même durée', 'rendez-vous plus tardif'] },
      ] },
    { id: 'rdv_avance', qui: 'personne', quand: 'Une personne avance son rendez-vous',
      detail: 'Sur un créneau libéré. Son ancien créneau se libère à son tour : l’étape précédente recommence.',
      effets: [
        { id: 'rdv_avance_message', nature: 'message', libelle: 'Rendez-vous avancé', detail: 'Un e-mail et un SMS confirment à la personne son rendez-vous avancé. Ils partent toujours.', sous: 'e-mail · SMS', message: 'seance_avancee', canaux: ['email', 'sms'], selon: 'liste_attente' },
        { id: 'rdv_avance_alerte', nature: 'alerte', libelle: 'Avancé', detail: 'Vous êtes prévenu qu’une personne a pris un créneau libéré et avancé son rendez-vous.', sous: 'pour vous', alerte: 'alerte_avance', selon: 'liste_attente' },
        { id: 'rdv_avance_agenda', nature: 'agenda', libelle: 'Agenda', detail: 'L’évènement de l’agenda Google prend la nouvelle date ; les rappels suivent.', sous: 'déplacé', selon: 'liste_attente' },
        { id: 'rdv_avance_liberation', nature: 'etat', libelle: 'Ancien créneau', detail: 'Le créneau qu’elle quitte se libère à son tour, et il est proposé à la liste d’attente.', sous: 'se libère', selon: 'liste_attente' },
      ] },
    { id: 'rdv_agenda_echec', qui: 'gestion', quand: 'L’agenda Google n’a pas suivi',
      effets: [
        { id: 'rdv_agenda_alerte', nature: 'alerte', libelle: 'Agenda en échec', detail: 'Vous êtes prévenu quand Gestion n’a pas réussi à écrire, déplacer ou retirer un rendez-vous dans l’agenda Google, un quart d’heure après, s’il n’a pas été rattrapé entre-temps. Vous l’êtes aussi quand une séance à venir a été effacée à la main de l’agenda : elle reste prévue, et son écran propose de l’annuler ou de la remettre.', sous: 'pour vous', alerte: 'alerte_agenda' },
        { id: 'rdv_agenda_reessai', nature: 'etat', libelle: 'Réessai', sous: 'automatique', detail: 'Gestion réessaie seul, toutes les cinq minutes, tant que la séance est à venir.' },
      ] },
    { id: 'rdv_annule_personne', qui: 'personne', quand: 'La personne annule elle-même', bientot: true,
      detail: 'Pas encore possible depuis le site : l’alerte est déjà prête.',
      effets: [
        { id: 'rdv_annule_personne_alerte', nature: 'alerte', libelle: 'Annulation', detail: 'Vous serez prévenu quand une personne annulera elle-même. Ce n’est pas encore possible depuis le site.', sous: 'pas encore possible', alerte: 'alerte_annulation', bientot: true },
      ] },
  ] },
  { titre: 'Le paiement et l’après', declencheurs: [
    { id: 'rdv_paie', qui: 'personne', quand: 'La personne paie en ligne', signalements: ['paiement_tardif', 'paiement_ecart'],
      detail: 'Juste après sa réservation, sur la page de paiement, ou plus tard par le lien reçu. Si elle a fermé l’onglet, Gestion relit le paiement seule.',
      effets: [
        { id: 'rdv_paie_etat', nature: 'etat', libelle: 'Payée', detail: 'La séance passe « payée » dans Gestion, une fois le paiement vérifié chez Stancer, au bon montant. Rien ne part à la personne.', selon: 'payant' },
        { id: 'rdv_paie_alerte', nature: 'alerte', libelle: 'Paiement reçu', detail: 'Vous êtes prévenu du paiement reçu plus tard, par le lien. Payé en réservant, il est dans l’alerte de la réservation : pas d’alerte de plus.', sous: 's’il vient plus tard', alerte: 'alerte_paiement', selon: 'payant' },
        { id: 'rdv_paie_facture', nature: 'facture', libelle: 'Facture', sous: 'après la séance', selon: 'payant',
          detail: 'Une facture brouillon se crée dans Qonto à la fin de la séance — tout de suite si elle est déjà passée : Qonto refuse une date future.' },
      ] },
    { id: 'rdv_paiement_refuse', qui: 'gestion', quand: 'Stancer refuse le paiement',
      effets: [{ id: 'rdv_paiement_refuse_alerte', nature: 'alerte', libelle: 'Paiement refusé', detail: 'Vous êtes prévenu quand Stancer refuse de créer le paiement par carte : la personne n’a pas pu payer en ligne.', sous: 'pour vous', alerte: 'alerte_paiement_refuse', selon: 'payant' }] },
    { id: 'rdv_main', qui: 'vous', quand: 'Espèces, virement, terminal', manuel: true,
      effets: [{ id: 'rdv_main_facture', nature: 'main', libelle: 'Facture', sous: 'bouton sur la séance', manuel: true, detail: 'Rien d’automatique : la facture se crée par un bouton, sur l’écran de la séance.' }] },
    { id: 'rdv_apres', qui: 'temps', quand: 'La séance est passée',
      effets: [
        { id: 'rdv_apres_clore', nature: 'a_traiter', libelle: 'Clore la séance', detail: 'Une tâche « Clore la séance » apparaît dans Aujourd’hui pour une séance passée qui est encore « prévue » : dites si elle a eu lieu.', sous: 'si encore « prévue »' },
        { id: 'rdv_apres_notes', nature: 'a_traiter', libelle: 'Écrire les notes', sous: 'pendant 14 jours', detail: 'Une tâche « Écrire les notes » apparaît dans Aujourd’hui pour une séance réalisée sans notes, pendant les 14 jours qui la suivent.' },
      ] },
    { id: 'rdv_sans_fiche', qui: 'gestion', quand: 'Réservation sans fiche reconnue',
      effets: [{ id: 'rdv_sans_fiche_rattacher', nature: 'a_traiter', libelle: 'Rattacher', detail: 'Gestion n’a pas su à quelle fiche relier la réservation : « Rattacher la réservation » apparaît dans Aujourd’hui, pour que vous la reliiez à la bonne personne.' }] },
  ] },
];

// ─── Stages ─────────────────────────────────────────────────────────────────

const STAGES: PartieFlux[] = [
  { titre: 'Le stage', declencheurs: [
    { id: 'st_publie', qui: 'vous', quand: 'Vous publiez ou retirez un stage', signalements: ['site_echec'],
      effets: [{ id: 'st_publie_site', nature: 'site', libelle: 'Page du stage', sous: 'écrite ou retirée',
        detail: 'La page du stage s’écrit sur luminose.fr, ou s’en retire, et se réécrit quand les places restantes changent. Stages à venir seulement ; un refus du site est signalé.',
        ailleurs: { libelle: 'Le site, dans Services', adresse: '#reglages/services/site' } }] },
  ] },
  { titre: 'L’inscription', declencheurs: [
    { id: 'st_gratuit', qui: 'personne', quand: 'Inscription à un stage gratuit',
      detail: 'Si le stage demande le questionnaire de santé, il arrive avec l’inscription : jamais l’un sans l’autre.',
      effets: [
        { id: 'st_gratuit_alerte', nature: 'alerte', libelle: 'Inscription', detail: 'Vous êtes prévenu de l’inscription, tout de suite, avec le questionnaire s’il est joint.', sous: 'pour vous', alerte: 'alerte_inscription' },
        { id: 'st_gratuit_confirmation', nature: 'message', libelle: 'Confirmation', detail: 'Un e-mail confirme l’inscription à la personne, aussitôt.', sous: 'e-mail', message: 'inscription_confirmation', canaux: ['email'] },
        { id: 'st_gratuit_lettre', nature: 'lettre', libelle: 'Lettre', detail: 'La personne est inscrite à la liste de la lettre d’information, dans Brevo. Une seule fois par fiche : si elle y est déjà, rien ne change.', sous: 'une seule fois' },
      ] },
    { id: 'st_carte', qui: 'personne', quand: 'Inscription payée par carte', signalements: ['paiement_tardif', 'paiement_ecart'],
      detail: 'Si le stage demande le questionnaire de santé, la personne le remplit sur le site avant l’envoi : l’inscription et lui arrivent ensemble, puis la page de paiement suit. Une carte qui n’aboutit pas ne perd rien : l’inscription reste, avec sa place.',
      effets: [
        { id: 'st_carte_etat', nature: 'etat', libelle: 'Payée', detail: 'L’inscription passe « payée » une fois le paiement vérifié chez Stancer, au bon montant. Jusque-là, la place est gardée.' },
        { id: 'st_carte_confirmation', nature: 'message', libelle: 'Confirmation', detail: 'Un e-mail confirme l’inscription à la personne, une fois le paiement vérifié.', sous: 'e-mail', message: 'inscription_confirmation', canaux: ['email'] },
        { id: 'st_carte_alerte', nature: 'alerte', libelle: 'Inscription', detail: 'Une seule alerte pour l’inscription et son paiement, dès que le paiement a abouti (au bout d’un quart d’heure sinon, en le disant). Un paiement venu plus tard, par le lien, a la sienne.', sous: 'une seule, tout dit', alerte: 'alerte_inscription' },
        { id: 'st_carte_lettre', nature: 'lettre', libelle: 'Lettre', detail: 'La personne est inscrite à la liste de la lettre d’information, dans Brevo. Une seule fois par fiche : si elle y est déjà, rien ne change.', sous: 'une seule fois' },
      ] },
    { id: 'st_virement', qui: 'personne', quand: 'Inscription « par virement »',
      detail: 'Une alerte pour vous, tout de suite. La place reste gardée. Si le stage demande le questionnaire de santé, il arrive avec l’inscription.',
      effets: [
        { id: 'st_virement_message', nature: 'message', libelle: 'Paiement en attente', detail: 'Un e-mail donne à la personne les coordonnées bancaires du virement, et un lien pour payer plutôt par carte. Il attend tant que l’IBAN n’est pas saisi.', sous: 'e-mail', message: 'inscription_paiement_attente', canaux: ['email'], attendSansIban: true,
          contenu: ['les coordonnées bancaires', 'un lien pour payer plutôt par carte'], ailleurs: MISE_EN_PAGE },
        { id: 'st_virement_alerte', nature: 'alerte', libelle: 'Inscription', detail: 'Vous êtes prévenu de l’inscription, tout de suite : le virement attendu, et le questionnaire s’il est joint.', sous: 'pour vous', alerte: 'alerte_inscription' },
        { id: 'st_virement_iban', nature: 'a_traiter', libelle: 'Saisir l’IBAN', sous: 'tant qu’il manque',
          detail: '« Saisir les coordonnées bancaires » apparaît dans Aujourd’hui tant qu’elles manquent.', ailleurs: MISE_EN_PAGE },
        { id: 'st_virement_lettre', nature: 'lettre', libelle: 'Lettre', detail: 'La personne est inscrite à la liste de la lettre d’information, dans Brevo. Une seule fois par fiche : si elle y est déjà, rien ne change.', sous: 'une seule fois' },
      ] },
    { id: 'st_non_abouti', qui: 'temps', quand: 'Carte commencée, non aboutie',
      effets: [{ id: 'st_non_abouti_message', nature: 'message', libelle: 'Carte non aboutie', detail: 'Si le paiement par carte n’a pas abouti au bout du délai, un e-mail renvoie à la personne le lien de paiement. Une seule fois ; la place reste gardée.', sous: 'e-mail', titre: 'Paiement par carte non abouti',
        message: 'inscription_paiement_carte', canaux: ['email'], delais: ['retenue_carte_h'], contenu: ['le lien de paiement'] }] },
    { id: 'st_impaye', qui: 'temps', quand: 'Toujours pas payée',
      detail: 'Au premier des deux délais. Jamais moins d’un jour après l’inscription. Le rappel part entre l’heure des rappels et 21 h 00. La place reste gardée.',
      effets: [
        { id: 'st_impaye_rappel', nature: 'message', libelle: 'Rappel paiement', detail: 'Un e-mail rappelle à la personne que son inscription n’est pas réglée, qu’elle ait choisi la carte ou le virement. Les coordonnées bancaires n’y sont pas pour une carte. Une seule fois.', sous: 'e-mail', titre: 'Rappel de paiement', message: 'inscription_relance', canaux: ['email'],
          delais: ['relance_inscription_h', 'relance_avant_stage_h'] },
        { id: 'st_impaye_contacter', nature: 'a_traiter', libelle: 'À contacter', titre: 'À contacter', delais: ['a_contacter_inscription_h', 'a_contacter_avant_stage_h'],
          detail: 'L’inscription passe « À contacter », dans Aujourd’hui et sur la ligne de la personne.' },
      ] },
    { id: 'st_inscrit', qui: 'vous', quand: 'Vous inscrivez quelqu’un',
      effets: [{ id: 'st_inscrit_message', nature: 'message', libelle: 'Paiement en attente', detail: 'Si vous choisissez « virement », un e-mail donne les coordonnées bancaires à la personne. Sinon, l’inscription est confirmée sans aucun message. Jamais de lettre d’information.', sous: 'si virement', message: 'inscription_paiement_attente', canaux: ['email'],
        attendSansIban: true, conditions: ['par virement ; sinon, rien ne part'] }] },
    { id: 'st_encaisse', qui: 'vous', quand: 'Vous encaissez à la main',
      effets: [
        { id: 'st_encaisse_confirmation', nature: 'message', libelle: 'Confirmation', detail: 'Quand vous enregistrez un paiement en espèces, par virement ou au terminal, un e-mail confirme l’inscription à la personne.', sous: 'e-mail', message: 'inscription_confirmation', canaux: ['email'] },
        { id: 'st_encaisse_facture', nature: 'facture', libelle: 'Facture', detail: 'Une facture brouillon se crée dans Qonto à la fin du stage, avec celles des autres inscriptions.', sous: 'brouillon' },
      ] },
    { id: 'st_annule', qui: 'vous', quand: 'L’inscription est annulée',
      effets: [
        { id: 'st_annule_message', nature: 'message', libelle: 'Annulation', detail: 'Un e-mail annonce l’annulation à la personne. Gestion ne rembourse rien et ne fait pas sa facture de fin de stage : remboursement et facture, s’il en faut, se font à la main.', sous: 'e-mail', message: 'inscription_annulation', canaux: ['email'] },
        { id: 'st_annule_place', nature: 'etat', libelle: 'Place', detail: 'La place se libère : elle compte de nouveau dans les places restantes, sur la page du site aussi.', sous: 'libérée' },
      ] },
  ] },
  { titre: 'Avant et après', declencheurs: [
    { id: 'st_semaine', qui: 'vous', quand: 'Une à deux semaines avant', manuel: true,
      effets: [{ id: 'st_semaine_infos', nature: 'main', libelle: 'Écrire aux inscrits', sous: 'à la main', manuel: true,
        detail: 'Les infos pratiques, écrites par vous, depuis l’onglet Messages du stage.' }] },
    { id: 'st_fin', qui: 'temps', quand: 'Le stage est terminé',
      effets: [{ id: 'st_fin_factures', nature: 'facture', libelle: 'Factures', sous: 'une par inscription', detail: 'À la fin du stage, une facture brouillon par inscription payée se crée dans Qonto, du montant réellement payé.' }] },
  ] },
];

// ─── Ventes ─────────────────────────────────────────────────────────────────

const VENTES: PartieFlux[] = [
  { titre: 'L’Oracle', declencheurs: [
    { id: 've_commande', qui: 'personne', quand: 'Une commande est payée', signalements: ['paiement_ecart'],
      detail: 'Le montant vient des réglages, jamais de la page. Si la personne a fermé l’onglet, Gestion relit le paiement seule.',
      effets: [
        { id: 've_commande_confirmation', nature: 'message', libelle: 'Confirmation', detail: 'Un e-mail confirme la commande à la personne, avec son adresse de livraison.', sous: 'e-mail', titre: 'Confirmation de commande', message: 'oracle_confirmation', canaux: ['email'] },
        { id: 've_commande_facture', nature: 'facture', libelle: 'Facture', detail: 'Une facture brouillon se crée dans Qonto, datée du jour du paiement : une ligne pour le livre, une pour la livraison, TVA à 5,5 %.', sous: 'livre + livraison' },
        { id: 've_commande_fiche', nature: 'etat', libelle: 'Fiche client', detail: 'Gestion cherche une fiche au même prénom, nom et e-mail que l’acheteur. Il n’y en a pas : il la crée. Il y en a une : la commande s’y ajoute, et la fiche reçoit l’adresse de facturation si elle n’en avait pas. Il y en a plusieurs : la commande reste sans fiche, pour que vous la rattachiez.', sous: 'retrouvée ou créée' },
        { id: 've_commande_lettre', nature: 'lettre', libelle: 'Lettre', detail: 'L’acheteur est inscrit à la liste de la lettre d’information, dans Brevo. Une seule fois par fiche.', sous: 'une seule fois' },
        { id: 've_commande_alerte', nature: 'alerte', libelle: 'Commande', detail: 'Vous êtes prévenu de la commande payée, à expédier.', sous: 'pour vous', alerte: 'alerte_commande' },
      ] },
    { id: 've_refuse', qui: 'gestion', quand: 'Stancer refuse le paiement',
      effets: [{ id: 've_refuse_alerte', nature: 'alerte', libelle: 'Paiement refusé', detail: 'Vous êtes prévenu quand Stancer refuse de créer le paiement par carte : la commande n’a pas pu être payée.', sous: 'pour vous', alerte: 'alerte_paiement_refuse' }] },
    { id: 've_expediee', qui: 'vous', quand: 'Vous marquez « expédiée »', manuel: true,
      effets: [{ id: 've_expediee_rien', nature: 'etat', libelle: 'Rien ne part', detail: 'La commande passe « expédiée » dans la liste des commandes. Aucun message ne part à la personne.', manuel: true }] },
    { id: 've_annulee', qui: 'vous', quand: 'Vous annulez une commande non payée', manuel: true,
      detail: 'Une commande s’enregistre « en attente de paiement » dès que la personne valide le formulaire, avant la page de paiement. Si elle ne va pas au bout (onglet fermé, carte refusée), la commande reste dans la liste ; Gestion relit son paiement pendant sept jours. C’est celle-là que vous pouvez annuler.',
      effets: [{ id: 've_annulee_liste', nature: 'etat', libelle: 'Annulée', sous: 'dans la liste', detail: 'La commande reste dans la liste, marquée « Annulée », et Gestion cesse de relire son paiement. Rien ne part à la personne ; un paiement fait après ne serait pas enregistré.', manuel: true }] },
  ] },
];

// ─── Ce qui vaut pour tout ──────────────────────────────────────────────────

const TOUT: PartieFlux[] = [
  { titre: 'Quand quelque chose coince', declencheurs: [
    { id: 'to_echec', qui: 'gestion', quand: 'Un envoi échoue',
      detail: 'Un e-mail, un SMS, une conversion, une facture ou un ajout à la lettre.',
      effets: [
        { id: 'to_echec_reessais', nature: 'etat', libelle: 'Réessais', detail: 'Une panne passagère du service (indisponible, surchargé) est réessayée toutes les cinq minutes, jusqu’au nombre d’essais réglé. Un refus net ne se réessaie pas. Au bout, l’envoi passe en échec.', sous: 'puis l’échec', ailleurs: { libelle: 'Essais avant l’échec, dans Système et services › Limites', adresse: '#reglages/limites' } },
        { id: 'to_echec_alerte', nature: 'alerte', libelle: 'Échec d’un envoi', detail: 'Vous êtes prévenu de l’envoi qui n’a pas pu partir, pour prévenir la personne autrement.', sous: 'pour vous', alerte: 'alerte_echec' },
      ] },
    { id: 'to_service', qui: 'gestion', quand: 'Un service est déconnecté', signalements: ['canal_en_attente'],
      effets: [{ id: 'to_service_attente', nature: 'etat', libelle: 'Ses envois attendent', detail: 'Les envois de ce canal attendent, sans rien perdre, et partent dès que le service est reconnecté. Le signalement se ferme seul au premier envoi réussi.', sous: 'rien ne se perd', ailleurs: { libelle: 'Services', adresse: '#reglages/services' } }] },
    { id: 'to_limite', qui: 'gestion', quand: 'Une limite est atteinte', signalements: ['borne_atteinte'],
      effets: [
        { id: 'to_limite_attente', nature: 'etat', libelle: 'Le reste attend', detail: 'Au-delà de la limite d’e-mails ou de SMS sur 24 heures, les envois suivants attendent et partent dès que le compte redescend.', sous: 'le lendemain',
          limites: ['emails_max_jour', 'sms_max_jour'], ailleurs: LIMITES },
        { id: 'to_limite_site', nature: 'site', libelle: 'Le site refuse', titre: 'Le site refuse la suite', sous: 'réessayer plus tard',
          detail: 'Au-delà de ce que le site accepte — par 24 heures, par stage, ou de créneaux gardés en même temps —, il répond « trop de demandes » et invite à réessayer plus tard. Rien n’est écrit, rien ne part. Ces limites arrêtent un robot, pas vos visiteurs : ne les baissez qu’en cas d’abus.',
          limites: ['commandes_reservation_max_jour', 'commandes_questionnaire_max_jour', 'commandes_inscription_max_jour', 'blocages_max_simultanes', 'retenues_site_max_evenement'], ailleurs: LIMITES },
      ] },
    { id: 'to_texte', qui: 'gestion', quand: 'Un message n’a pas de texte', signalements: ['modele_absent'],
      effets: [{ id: 'to_texte_attente', nature: 'etat', libelle: 'Il attend', detail: 'Un e-mail sans texte attend, et part dès que le texte est écrit. Un SMS sans texte, lui, ne part pas.', sous: 'signalé' }] },
    { id: 'to_ecart', qui: 'personne', quand: 'Paiement tardif ou d’un autre montant',
      effets: [{ id: 'to_ecart_signale', nature: 'etat', libelle: 'Enregistré, signalé', detail: 'Un paiement d’un autre montant n’est pas compté : il est signalé. Un paiement arrivé sur une inscription déjà rendue est enregistré et signalé, sans reprendre la place : à vous de rembourser ou de réinscrire.', sous: 'place non reprise' }] },
    { id: 'to_retenus', qui: 'vous', quand: 'Vous retenez les messages aux clients',
      effets: [{ id: 'to_retenus_attente', nature: 'etat', libelle: 'Rien ne part', detail: 'Tant que l’interrupteur « Messages aux clients » est coupé, rien ne part aux personnes : les messages attendent la réouverture, et les rappels devenus trop vieux tombent. Vos alertes, elles, partent toujours.', sous: 'tout attend', ailleurs: { libelle: 'L’interrupteur, en tête du Flux', adresse: '#reglages/flux/tout' } }] },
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
  sms_expediteur_absent: { raison: 'Les SMS n’ont pas de nom d’expéditeur.', libelle: 'Le saisir, dans Coordonnées et habillage', adresse: '#reglages/coordonnees' },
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
      lien: { libelle: 'L’interrupteur, en tête du Flux', adresse: '#reglages/flux' }, effets: messages });
  }
  const email = e.canaux.email ? RAISONS_EMAIL[e.canaux.email] ?? { raison: 'Les e-mails ne peuvent pas partir.', libelle: 'Services', adresse: '#reglages/services' } : null;
  if (email) causes.push({ id: 'canal_email', raison: email.raison, lien: { libelle: email.libelle, adresse: email.adresse }, effets: par('email') });
  const sms = e.canaux.sms ? RAISONS_SMS[e.canaux.sms] ?? { raison: 'Les SMS ne peuvent pas partir.', libelle: 'Services', adresse: '#reglages/services' } : null;
  if (sms) causes.push({ id: 'canal_sms', raison: sms.raison, lien: { libelle: sms.libelle, adresse: sms.adresse }, effets: par('sms') });
  if (!e.iban) {
    causes.push({ id: 'iban', raison: 'Les coordonnées bancaires manquent : le message du virement ne part pas.',
      lien: { libelle: 'Les saisir, dans Coordonnées et habillage', adresse: '#reglages/coordonnees' }, effets: messages.filter((x) => x.effet.attendSansIban) });
  }
  // Une seule ligne pour tous les textes absents ; le lien ouvre le premier.
  const sansTexte = messages.filter((x) => x.effet.message && e.textesAbsents.includes(x.effet.message) && x.effet.canaux?.includes('email'));
  if (sansTexte.length) {
    const un = new Set(sansTexte.map((x) => x.effet.message)).size === 1;
    causes.push({ id: 'textes', raison: un ? 'Ce message n’a pas de texte commun : il attend.' : 'Ces messages n’ont pas de texte commun : ils attendent.',
      lien: { libelle: un ? 'L’écrire' : 'Écrire le premier', adresse: `#reglages/flux/texte/${encodeURIComponent(sansTexte[0].effet.message!)}` }, effets: sansTexte });
  }
  if (e.limites.email) causes.push({ id: 'limite_email', raison: 'La limite d’e-mails du jour est atteinte : le reste part demain.',
    lien: LIMITES, effets: par('email') });
  if (e.limites.sms) causes.push({ id: 'limite_sms', raison: 'La limite de SMS du jour est atteinte : le reste part demain.',
    lien: LIMITES, effets: par('sms') });
  return causes.filter((c) => c.effets.length > 0);
};

/** Les modules qui attendent, chacun une fois, avec sa première cause. Le compte de la pastille. */
export const modulesBloques = (e: EtatBloquant): Map<string, { typologie: TypologieFlux; cause: CauseBlocage }> => {
  const m = new Map<string, { typologie: TypologieFlux; cause: CauseBlocage }>();
  for (const cause of causesDeBlocage(e)) for (const x of cause.effets) if (!m.has(x.effet.id)) m.set(x.effet.id, { typologie: x.typologie, cause });
  return m;
};
