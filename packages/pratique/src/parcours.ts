/**
 * Les parcours, type par type (Florent, 26/12/2026 : « Oui, dans Flux, par type »).
 *
 * Le référentiel `FLUX` dit ce qui part, déclencheur par déclencheur. Il ne disait pas le
 * chemin d'une personne, ni ses « si… alors » : l'adresse demandée ou non, la carte refusée,
 * le questionnaire court ou complet. Ici, un parcours entier par type de rendez-vous, de
 * stage et de vente, du premier clic à l'après.
 *
 * **Un parcours se calcule, il ne s'écrit pas type par type.** Un seul tronc ; les réglages du
 * type (payant, questionnaire, lieu, liste d'attente, réservable en ligne) allument ou
 * éteignent les étapes. Un type ajouté dans Gestion a donc aussitôt son diagramme.
 *
 * **Chaque envoi mène à son module du Flux** (`effet`) : c'est là que vivent son texte, son
 * délai et son canal. Un test confronte les deux, dans les deux sens : aucun renvoi mort, et
 * aucun module des rendez-vous, des stages ou des ventes absent de tous les parcours.
 *
 * Les étapes du site (écrans, questions) n'ont pas de module : elles vivent dans le dépôt du
 * site. Un changement de parcours là-bas se reporte ici.
 */
import { heurePleine } from './ecriture.ts';

/** Qui agit, ou ce qui part. */
export type Acteur = 'site' | 'email' | 'sms' | 'message' | 'alerte' | 'vous' | 'gestion' | 'fin';

export const ACTEURS: Record<Acteur, string> = {
  site: 'La personne', email: 'E-mail', sms: 'SMS', message: 'E-mail et SMS', alerte: 'Alerte pour vous',
  vous: 'À vous de faire', gestion: 'Gestion', fin: 'Fin',
};

/** Une suite : qui, quoi, et le module du Flux qui la porte. */
export type Suite = { acteur: Acteur; texte: string; effet?: string };

export type Noeud =
  | { forme: 'etape'; acteur: Acteur; titre: string; detail?: string; effet?: string }
  | { forme: 'liste'; titre: string; lignes: Suite[] }
  | { forme: 'si'; question: string; branches: Branche[] }
  | { forme: 'regles'; lignes: Regle[] };
/** `fin` : la branche s'arrête là, elle ne rejoint pas la suite. */
export type Branche = { libelle: string; suite: Noeud[]; fin?: boolean };
/** Quand, si (absent : toujours), alors. `coupe` : son délai est à zéro. */
export type Regle = { quand: string; si?: string; alors: Suite[]; coupe?: boolean };
export type Phase = { titre: string; note?: string; noeuds: Noeud[] };

/** Les colonnes du tableau d'ensemble, dans l'ordre du parcours. */
export const ETAPES_PARCOURS = ['Entrée', 'Adresse', 'Questionnaire', 'Règlement', 'Confirmation', 'Avant', 'Liste d’attente', 'Après'] as const;

export type Parcours = {
  /** Dans l'adresse de l'écran : `#reglages/flux/parcours/<id>`. */
  id: string;
  famille: 'rdv' | 'stages' | 'ventes';
  nom: string;
  faits: string[];
  /** Une case par colonne d'`ETAPES_PARCOURS` ; `null` : l'étape n'existe pas pour ce parcours. */
  cases: (string | null)[];
  phases: Phase[];
};

/** Ce qu'un parcours lit d'un type de rendez-vous. */
export type TypeDuParcours = {
  cle: string; libelle: string; nature: 'rencontre' | 'seance'; dureeMin: number; lieu: 'sur_place' | 'visio' | 'visio_ou_appel';
  montantCentimes: number; etatPaiementDefaut: string; questionnaireRequis: boolean; conditionsAnnulation: boolean;
  listeAttenteProposee: boolean; fenetreDebutH: number; reservableEnLigne: boolean;
};
/** Les réglages, par clé (délais, heure des rappels, limites, prix de l'Oracle). */
export type ReglagesDuParcours = Record<string, number>;

export const FAMILLES_PARCOURS: Record<Parcours['famille'], string> = { rdv: 'Rendez-vous', stages: 'Stages', ventes: 'Ventes' };

// ─── De quoi écrire un parcours ─────────────────────────────────────────────

type Peut<T> = T | false | null | undefined;
const oui = <T>(l: Peut<T>[]): T[] => l.filter(Boolean) as T[];
const etape = (acteur: Acteur, titre: string, detail?: string, effet?: string): Noeud => ({ forme: 'etape', acteur, titre, detail, effet });
const liste = (titre: string, lignes: Peut<Suite>[]): Noeud => ({ forme: 'liste', titre, lignes: oui(lignes) });
const branche = (libelle: string, suite: Peut<Noeud>[] = [], fin = false): Branche => ({ libelle, suite: oui(suite), fin });
const selon = (question: string, branches: Peut<Branche>[]): Noeud => ({ forme: 'si', question, branches: oui(branches) });
const regles = (lignes: Peut<Regle>[]): Noeud => ({ forme: 'regles', lignes: oui(lignes) });
const s = (acteur: Acteur, texte: string, effet?: string): Suite => ({ acteur, texte, effet });

const pluriel = (n: number, un: string, des: string) => `${n} ${n > 1 ? des : un}`;
const enJours = (h: number) => Math.max(1, Math.round(h / 24));
const duree = (min: number) => min < 60 ? `${min} minutes` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`; // une durée, pas une heure du jour
const delaiLu = (h: number) => (h >= 48 && h % 24 === 0 ? pluriel(h / 24, 'jour', 'jours') : `${h} h`);
const euros = (centimes: number) => `${(centimes / 100).toLocaleString('fr-FR', { minimumFractionDigits: centimes % 100 ? 2 : 0 })} €`;

/** « J-3 », et la règle coupée quand le délai est à zéro. */
const avant = (r: ReglagesDuParcours, cle: string): Pick<Regle, 'quand' | 'coupe'> =>
  (r[cle] ?? 0) > 0 ? { quand: `J-${enJours(r[cle])}` } : { quand: 'Coupé', coupe: true };

/** « 3 jours après l'inscription, ou J-7 » : le premier des deux ; l'un des deux peut être coupé. */
const deuxDelais = (r: ReglagesDuParcours, apres: string, avantStage: string): Pick<Regle, 'quand' | 'coupe'> => {
  const a = r[apres] ?? 0;
  const b = r[avantStage] ?? 0;
  if (!a && !b) return { quand: 'Coupé', coupe: true };
  const dits = oui([a > 0 && `${pluriel(enJours(a), 'jour', 'jours')} après l’inscription`, b > 0 && `J-${enJours(b)}`]);
  return { quand: dits.length > 1 ? `${dits[0]}, ou ${dits[1]} si c’est plus tôt` : dits[0] };
};

// ─── Les étapes communes du site ────────────────────────────────────────────

const ADRESSE = selon('Gestion connaît-il déjà son adresse ?', [
  branche('Oui', [etape('gestion', 'L’écran « Votre adresse » est sauté', 'Même prénom, nom, e-mail et téléphone que sur sa fiche.')]),
  branche('Non', [etape('site', 'Elle donne son adresse', 'Elle complète sa fiche.')]),
]);

const QUESTIONNAIRE = selon('A-t-elle déjà fait du breathwork avec vous ?', [
  branche('Gestion sait que oui', [etape('site', 'Questionnaire court', 'La question est sautée. Il faut le même nom, e-mail et téléphone que sur sa fiche, et un breathwork passé.')]),
  branche('Elle répond oui', [etape('site', 'Questionnaire court', 'Un rappel, sa santé, puis « rien n’a changé » ou « je mets à jour » : elle ne remplit que ce qui a changé.')]),
  branche('Elle répond non', [etape('site', 'Questionnaire complet', 'Avertissement, santé, naissance, profession, adresse, personne de confiance, déclaration. Ce que sa fiche porte déjà n’est pas redemandé.')]),
]);

const AGE = selon('Quel âge a-t-elle, d’après sa date de naissance ?', [
  branche('Moins de 16 ans', [etape('fin', 'Elle ne peut pas continuer', 'Le site l’invite à vous appeler : l’âge peut être revu au cas par cas.')], true),
  branche('16 ou 17 ans', [etape('site', 'Écran « Autorisation parentale »', 'Elle continue. À vous de voir l’autorisation avec elle.')]),
  branche('18 ans ou plus'),
]);

// ─── Un rendez-vous ─────────────────────────────────────────────────────────

/** Où le site mène à ce type ; un type sans page connue n'en dit rien. */
const ENTREES: Record<string, string> = {
  rencontre: 'Prendre rendez-vous, puis Nouveau client.',
  rencontre_breathwork: 'La page « Découvrir le breathwork ».',
  seance: 'Déjà client, Séance adulte ou adolescent, En présence.',
  seance_distance: 'Déjà client, Séance adulte ou adolescent, À distance.',
  seance_enfant: 'Déjà client, Séance enfant.',
  seance_breathwork: 'Déjà client, Séance de respiration holotropique.',
};

export const parcoursDuRendezVous = (t: TypeDuParcours, r: ReglagesDuParcours): Parcours => {
  // Les mêmes règles que la porte de réservation : payante si le type est « à payer » et a un prix.
  const payant = t.etatPaiementDefaut === 'a_payer' && t.montantCentimes > 0;
  const surPlace = t.lieu === 'sur_place';
  const sante = t.questionnaireRequis;
  const attente = t.listeAttenteProposee;
  const premier = t.nature === 'rencontre';
  const enfant = t.cle === 'seance_enfant';
  const auParent = enfant ? ', au parent' : '';
  const nom = premier ? 'l’échange' : 'la séance';

  const site = oui<Noeud>([
    etape('site', 'Elle choisit un créneau', `Au plus tôt dans ${delaiLu(t.fenetreDebutH)}. Le créneau lui est gardé 15 minutes.`),
    enfant ? etape('site', 'Coordonnées de l’enfant, puis du parent', 'Prénom, nom et âge de l’enfant. L’e-mail et le téléphone sont ceux du parent.')
      : etape('site', 'Elle donne ses coordonnées', `Civilité, prénom, nom, e-mail, téléphone.${t.lieu === 'visio_ou_appel' ? ' Elle choisit la visio ou le téléphone.' : ''}`),
    t.cle === 'rencontre' && etape('site', 'Elle répond aux trois questions', 'Ce qui l’amène, ses autres approches, son engagement sur plusieurs séances.'),
    payant && ADRESSE,
    sante && (premier ? etape('site', 'Questionnaire de santé complet', 'La question « déjà fait du breathwork avec moi ? » ne se pose pas : c’est une découverte.') : QUESTIONNAIRE),
    sante && AGE,
    payant && (surPlace ? selon('Comment règle-t-elle ?', [branche('Par carte'), branche('En espèces, le jour même')])
      : etape('site', 'Le règlement se fait par carte', 'Pas de choix à distance : ni espèces, ni virement.')),
    etape('site', 'Elle vérifie et envoie', oui([
      t.conditionsAnnulation && 'Elle accepte les conditions d’annulation.',
      attente && 'Elle peut cocher la liste d’attente, pour venir plus tôt.',
      'Rien n’est enregistré avant cet envoi.',
    ]).join(' ')),
    regles([
      { quand: 'À l’envoi', si: 'Si le créneau a été pris, les 15 minutes passées', alors: [s('site', 'Le site le dit. Elle choisit une autre heure, ses réponses restent. Resté libre, le créneau est à elle.')] },
      { quand: 'À l’envoi', si: 'Si la réception est coupée, ou si elle est sur la liste noire', alors: [s('site', 'Le site refuse sans dire pourquoi, et affiche votre téléphone.')] },
      { quand: 'À l’envoi', si: 'Si trop de demandes arrivent en 24 h', alors: [s('site', 'Le site invite à réessayer plus tard.')] },
    ]),
    liste('Envoyé : ce que Gestion fait', [
      s('gestion', 'Sa fiche est retrouvée, complétée ou créée. Si plusieurs fiches correspondent, elle est à rattacher dans Aujourd’hui.', 'rdv_sans_fiche_rattacher'),
      s('gestion', `Le rendez-vous s’écrit dans l’agenda Google${surPlace ? '' : ', avec un lien Meet en visio'}.`, 'rdv_reserve_agenda'),
      s('message', `Confirmation${enfant ? ' au parent' : ''}.${payant ? ' Par carte, l’e-mail attend le paiement, 15 minutes au plus ; le SMS part aussitôt.' : ''}`, 'rdv_reserve_confirmation'),
      sante && s('email', 'Questionnaire bien reçu.', 'rdv_questionnaire_accuse'),
      sante && s('gestion', 'Les champs vides de sa fiche se remplissent avec le questionnaire.', 'rdv_questionnaire_fiche'),
      s('alerte', `Une seule, qui dit tout.${payant ? ' Par carte, elle attend le paiement, 15 minutes au plus.' : ''}`, 'rdv_reserve_alerte'),
      s('gestion', 'Lettre d’information, une seule fois par personne.', 'rdv_reserve_lettre'),
      premier && s('gestion', 'Conversion Google Ads, si c’est son premier rendez-vous et qu’elle vient d’une annonce.', 'rdv_reserve_conversion'),
    ]),
    payant && selon('Que devient le règlement ?', [
      branche('Carte acceptée', [etape('gestion', 'La séance est « payée »', 'La confirmation le dit.', 'rdv_paie_etat')]),
      branche('Carte refusée ou abandonnée', [etape('email', 'La confirmation redonne le lien', `Le rendez-vous reste. Elle peut réessayer${surPlace ? ' ou passer aux espèces' : ''}.`, 'rdv_reserve_confirmation')]),
      surPlace && branche('Espèces', [etape('gestion', '« En attente d’espèces »', 'Ni lien, ni rappel de paiement.')]),
    ]),
  ]);

  const pose = oui<Noeud>([
    etape('vous', 'Vous posez le rendez-vous', 'Vous choisissez la personne, le type et l’heure, sans délai minimum.'),
    payant && selon('Quel règlement avez-vous noté ?', [
      branche('Carte, ou rien', [etape('email', 'Le lien de paiement', surPlace ? 'Sans choix noté, la confirmation ajoute que les espèces sont possibles.' : undefined, 'rdv_pose_confirmation')]),
      branche('Virement', [etape('email', 'Votre IBAN', undefined, 'rdv_pose_confirmation')]),
      surPlace && branche('Espèces', [etape('email', '« Le jour de la séance »', undefined, 'rdv_pose_confirmation')]),
    ]),
    liste('Ce que Gestion fait', [
      s('gestion', 'Le rendez-vous s’écrit dans l’agenda Google.', 'rdv_pose_agenda'),
      s('message', `Confirmation${enfant ? ' au parent' : ''}, toujours.${sante ? ' Elle porte le lien du questionnaire, s’il manque.' : ''}`, 'rdv_pose_confirmation'),
      s('alerte', 'La trace du rendez-vous posé.', 'rdv_pose_alerte'),
    ]),
    sante && selon('Remplit-elle le questionnaire ?', [
      branche('Oui', [etape('email', 'Bien reçu', undefined, 'rdv_questionnaire_accuse'), etape('alerte', 'Questionnaire arrivé', undefined, 'rdv_questionnaire_alerte')]),
      branche('Pas encore', [etape('gestion', 'Elle est relancée', `Voir « Avant ${nom} ».`)]),
    ]),
  ]);

  const phases: Phase[] = [
    ...(t.reservableEnLigne ? [{ titre: 'La personne réserve sur le site', note: ENTREES[t.cle], noeuds: site }] : []),
    { titre: t.reservableEnLigne ? 'Ou vous le posez dans Gestion' : 'Vous le posez dans Gestion', note: t.reservableEnLigne ? undefined : 'Ce type ne se réserve pas sur le site.', noeuds: pose },
    { titre: `Avant ${nom}`, note: `Les rappels partent à ${heurePleine(r.rappel_heure || 8)}. Un rappel qui tomberait moins d’une heure après la réservation ne part pas.`, noeuds: [regles([
      payant && { ...avant(r, 'rappel_paiement_avant_h'), si: 'Si elle n’a pas payé (par carte, ou sans choix noté)', alors: [s('email', 'Rappel de paiement, avec le lien.', 'rdv_rappel_paiement')] },
      sante && { quand: 'Dès J-7', si: 'Si vous n’avez pas relu le questionnaire', alors: [s('vous', '« Relire le questionnaire », dans Aujourd’hui.', 'rdv_questionnaire_relire')] },
      payant && { ...avant(r, 'rappel_virement_avant_h'), si: 'Si un virement est attendu et pas reçu', alors: [s('email', 'Rappel du virement, avec votre IBAN.', 'rdv_rappel_virement')] },
      { ...avant(r, 'rappel_email_avant_h'), alors: [s('email', `Rappel du rendez-vous${auParent}.`, 'rdv_rappel_email')] },
      sante && { ...avant(r, 'rappel_questionnaire_avant_h'), si: 'Si le questionnaire manque (rendez-vous posé par vous)', alors: [s('email', 'Rappel du questionnaire, une seule fois.', 'rdv_rappel_questionnaire')] },
      { ...avant(r, 'rappel_sms_avant_h'), alors: [s('sms', `Rappel du rendez-vous${auParent}.`, 'rdv_rappel_sms')] },
      payant && { quand: 'J-2', si: 'Si le virement n’est toujours pas reçu', alors: [s('alerte', 'Regardez votre compte, puis marquez la séance « payée ».', 'rdv_virement_attendu')] },
      sante && { quand: 'La veille', si: 'Si le questionnaire manque toujours', alors: [s('alerte', 'Questionnaire manquant.', 'rdv_questionnaire_manquant')] },
    ])] },
    { titre: 'Si quelque chose change', noeuds: [regles([
      { quand: 'Vous déplacez', si: 'Si « Prévenir la personne » est cochée', alors: [s('message', 'La nouvelle date.', 'rdv_deplace_message')] },
      { quand: 'Vous déplacez', alors: oui([
        s('gestion', 'L’agenda suit.', 'rdv_deplace_agenda'), s('gestion', 'Les rappels sont recalculés.', 'rdv_deplace_rappels'),
        attente && s('gestion', 'L’ancien créneau va à la liste d’attente.', 'rdv_deplace_liste'), s('alerte', 'La trace du déplacement.', 'rdv_deplace_alerte')]) },
      { quand: 'Vous annulez', si: 'Si « Prévenir la personne » est cochée', alors: [s('message', 'Annulation.', 'rdv_annule_message')] },
      { quand: 'Vous annulez', alors: oui([
        s('gestion', 'L’agenda se vide, les rappels tombent.', 'rdv_annule_agenda'), premier && s('gestion', 'La conversion Google Ads est retirée.', 'rdv_annule_conversion'),
        attente && s('gestion', 'Le créneau va à la liste d’attente.', 'rdv_annule_liste'), s('alerte', 'La trace de l’annulation.', 'rdv_annule_alerte')]) },
      payant && { quand: 'Vous annulez', si: 'Si elle avait déjà payé', alors: [s('vous', 'Rembourser : Gestion ne le fait pas.')] },
      { quand: 'Elle veut annuler ou déplacer', alors: [s('vous', 'Pas encore possible sur le site : elle vous écrit ou vous appelle.', 'rdv_annule_personne_alerte')] },
      attente && { quand: 'Un créneau se libère', si: `S’il est dans ${delaiLu(r.liste_attente_creneau_min_h ?? 48)} ou plus, et que d’autres attendent la même séance plus tard`,
        alors: [s('email', `Proposé à ${pluriel(r.liste_attente_personnes_max ?? 8, 'personne', 'personnes')} au plus, en même temps.`, 'rdv_libere_message')] },
      attente && { quand: 'Elle prend ce créneau', si: 'Si elle est la première', alors: [
        s('message', 'Son rendez-vous est avancé.', 'rdv_avance_message'), s('gestion', 'L’agenda suit.', 'rdv_avance_agenda'),
        s('gestion', 'Son ancien créneau est proposé à son tour.', 'rdv_avance_liberation'), s('alerte', 'Rendez-vous avancé.', 'rdv_avance_alerte')] },
      attente && { quand: 'Elle prend ce créneau', si: 'S’il vient d’être pris', alors: [s('site', 'Le site le dit. Elle garde son rendez-vous.')] },
      payant && { quand: 'Elle paie plus tard', si: 'Par le lien reçu', alors: [s('gestion', 'La séance passe « payée ».', 'rdv_paie_etat'), s('alerte', 'Paiement reçu.', 'rdv_paie_alerte')] },
      payant && { quand: 'Elle ne peut pas payer', si: 'Si Stancer refuse de créer le paiement', alors: [s('alerte', 'Paiement refusé.', 'rdv_paiement_refuse_alerte')] },
      { quand: 'L’agenda ne suit pas', si: 'Si Google ne répond pas', alors: [s('gestion', 'Nouvel essai toutes les 5 minutes.', 'rdv_agenda_reessai'), s('alerte', 'Au bout de 15 minutes.', 'rdv_agenda_alerte')] },
      { quand: 'L’agenda ne suit pas', si: 'Si vous effacez le rendez-vous dans Google', alors: [s('alerte', 'Il reste prévu : à vous de l’annuler ou de le remettre.', 'rdv_agenda_alerte')] },
    ])] },
    { titre: `Après ${nom}`, noeuds: [
      etape('vous', '« Clore la séance », dans Aujourd’hui', 'Tant qu’elle est encore « prévue ».', 'rdv_apres_clore'),
      selon('A-t-elle eu lieu ?', [
        branche('Oui', [
          etape('vous', '« Écrire les notes »', 'Dans Aujourd’hui, pendant 14 jours.', 'rdv_apres_notes'),
          payant && selon('Comment a-t-elle réglé ?', [
            branche('En ligne', [etape('gestion', 'Facture en brouillon', 'Créée dans Qonto à la fin de la séance.', 'rdv_paie_facture')]),
            branche('Autrement', [etape('vous', 'Bouton « facture »', 'Sur la séance. Rien d’automatique.', 'rdv_main_facture')]),
          ]),
          t.cle === 'seance_breathwork' && etape('vous', 'Posez la séance d’intégration', 'Une à deux semaines après. Rien ne vous le rappelle.'),
        ]),
        branche('Non, elle est absente', [payant ? selon('Avait-elle réglé ?', [
          branche('Oui', [etape('gestion', 'Rien de plus')]),
          branche('Non', [etape('gestion', 'Liste noire', 'Plus de rendez-vous en ligne tant qu’elle n’a pas réglé, ou que vous ne l’avez pas levée.')]),
        ]) : etape('gestion', 'Rien de plus', 'Rien n’était dû.')]),
      ]),
    ] },
  ];

  const jours = oui([
    payant && (r.rappel_paiement_avant_h ?? 0) > 0 && `J-${enJours(r.rappel_paiement_avant_h)} si impayée`,
    (r.rappel_email_avant_h ?? 0) > 0 && `J-${enJours(r.rappel_email_avant_h)}`,
    (r.rappel_sms_avant_h ?? 0) > 0 && `J-${enJours(r.rappel_sms_avant_h)}`,
  ]);
  return {
    id: t.cle, famille: 'rdv', nom: t.libelle, phases,
    faits: oui([duree(t.dureeMin), { sur_place: 'Sur place', visio: 'Visio', visio_ou_appel: 'Visio ou téléphone' }[t.lieu], payant ? euros(t.montantCentimes) : 'Rien à régler',
      sante && 'Questionnaire de santé', attente && 'Liste d’attente']),
    cases: [
      t.reservableEnLigne ? 'Site ou vous' : 'Vous uniquement',
      payant && t.reservableEnLigne ? 'Si inconnue' : null,
      sante ? (premier ? 'Complet' : 'Court ou complet') : null,
      payant ? (surPlace ? 'Carte, espèces' : 'Carte') : null,
      enfant ? 'E-mail et SMS au parent' : 'E-mail et SMS',
      jours.length ? jours.join(', ') : null,
      attente ? 'Oui' : null,
      oui(['Notes', payant && 'facture', t.cle === 'seance_breathwork' && 'intégration']).join(', '),
    ],
  };
};

// ─── Un stage ───────────────────────────────────────────────────────────────

/** Ce qui change un stage n'est pas son thème, ce sont ses réglages : le prix, le questionnaire, l'organisateur. */
const unStage = (x: { id: string; nom: string; faits: string[]; sante: boolean; payant: boolean }, r: ReglagesDuParcours): Parcours => {
  const { sante, payant } = x;
  const carte = r.retenue_carte_h ?? 1;
  const site = oui<Noeud>([
    etape('site', 'Elle donne ses coordonnées', 'Sa place est gardée 15 minutes.'),
    ADRESSE,
    sante && QUESTIONNAIRE,
    sante && AGE,
    payant ? etape('site', 'Elle vérifie, choisit son règlement et envoie', 'Un code promo possible. Elle accepte les conditions d’annulation. Pas d’espèces.')
      : etape('site', 'Elle vérifie et envoie', 'Rien à régler. Si « Questionnaire de santé » est coché, il vient avant cet écran.'),
    regles([
      { quand: 'À l’envoi', si: 'Si la dernière place vient de partir', alors: [s('site', 'Le site dit que c’est complet.')] },
      { quand: 'À l’envoi', si: 'Si la réception est coupée', alors: [s('site', 'Le site refuse et affiche votre téléphone.')] },
      { quand: 'À l’envoi', si: 'Si elle est sur la liste noire', alors: [s('gestion', 'Rien ne la bloque : la liste noire ne vaut que pour les rendez-vous.')] },
      { quand: 'À l’envoi', si: `Si ${r.retenues_site_max_evenement ?? 8} inscriptions non payées attendent déjà`, alors: [s('site', 'Le site invite à réessayer plus tard.')] },
    ]),
    liste('Envoyé : ce que Gestion fait', [
      s('gestion', 'Sa fiche est retrouvée, complétée ou créée.'),
      s('gestion', 'Lettre d’information, une seule fois par personne.', payant ? 'st_carte_lettre' : 'st_gratuit_lettre'),
      sante && s('email', 'Questionnaire bien reçu.', 'rdv_questionnaire_accuse'),
      !payant && s('email', 'Confirmation, aussitôt.', 'st_gratuit_confirmation'),
      !payant && s('alerte', 'Nouvelle inscription.', 'st_gratuit_alerte'),
    ]),
    payant && selon('Quel règlement a-t-elle choisi ?', [
      branche('Carte acceptée', [
        etape('gestion', 'Inscription « payée »', undefined, 'st_carte_etat'),
        etape('email', 'Confirmation', undefined, 'st_carte_confirmation'), etape('alerte', 'Inscrite et payée', undefined, 'st_carte_alerte')]),
      branche('Carte refusée ou abandonnée', [
        etape('alerte', 'Au bout de 15 minutes', 'Inscrite, pas encore payée.', 'st_carte_alerte'),
        etape('email', `Au bout de ${delaiLu(carte)}`, '« Carte non aboutie », avec le lien. La place reste gardée.', 'st_non_abouti_message')]),
      branche('Virement', [
        etape('email', 'Votre IBAN', 'Avec un lien pour payer plutôt par carte.', 'st_virement_message'),
        etape('alerte', 'Virement attendu', undefined, 'st_virement_alerte')]),
    ]),
    payant && regles([{ quand: 'Virement', si: 'Si votre IBAN n’est pas saisi', alors: [s('vous', 'Le saisir : l’e-mail attend.', 'st_virement_iban')] }]),
    sante && selon('Est-ce son premier breathwork avec vous ?', [
      branche('Oui', [etape('vous', 'Appelez-la pour l’entretien préalable', 'La page de fin et l’e-mail de confirmation le lui annoncent.')]),
      branche('Non', [etape('gestion', 'Rien n’est annoncé')]),
    ]),
  ]);
  const phases: Phase[] = oui<Phase>([
    { titre: 'Vous publiez le stage', noeuds: [selon('Qu’avez-vous réglé ?', [
      payant && branche('Conditions d’annulation vides', [etape('vous', '« À saisir »', 'Le stage n’est pas sur le site.')], true),
      branche('Complet', [etape('site', 'Pas de bouton', 'Le site dit que c’est complet.')], true),
      branche('Publié, avec des places', [etape('gestion', 'La page s’écrit sur le site', 'Elle suit les places restantes.', 'st_publie_site')]),
    ])] },
    { titre: 'La personne s’inscrit sur le site', note: 'Un stage n’envoie aucun SMS.', noeuds: site },
    { titre: 'Ou vous l’inscrivez dans Gestion', noeuds: oui([
      payant ? selon('Quel règlement avez-vous noté ?', [
        branche('Virement', [etape('email', 'Votre IBAN', undefined, 'st_inscrit_message')]),
        branche('Autre', [etape('gestion', 'Inscription confirmée', 'Aucun message ne part.')]),
      ]) : etape('gestion', 'Inscription confirmée', 'Aucun message ne part.'),
      sante && etape('vous', 'Demandez-lui le questionnaire', 'Aucun rappel ne part à la personne.'),
    ]) },
    payant && { titre: 'Tant que ce n’est pas payé', note: 'La place reste gardée jusqu’à ce que vous la rendiez.', noeuds: [regles([
      { ...deuxDelais(r, 'relance_inscription_h', 'relance_avant_stage_h'), si: 'Si elle n’a pas payé', alors: [s('email', 'Rappel de paiement, une seule fois.', 'st_impaye_rappel')] },
      { ...deuxDelais(r, 'a_contacter_inscription_h', 'a_contacter_avant_stage_h'), si: 'Si elle n’a toujours pas payé', alors: [s('vous', '« À contacter », dans Aujourd’hui.', 'st_impaye_contacter')] },
      { quand: 'Vous encaissez', si: 'En espèces, par virement ou au terminal', alors: [s('email', 'Confirmation.', 'st_encaisse_confirmation')] },
      { quand: 'Elle paie plus tard', si: 'Par le lien reçu', alors: [s('email', 'Confirmation.', 'st_carte_confirmation'), s('alerte', 'Paiement reçu.', 'rdv_paie_alerte')] },
    ])] },
    { titre: 'Avant le stage', note: 'Aucun rappel ne part seul aux inscrits.', noeuds: [regles([
      { quand: '1 à 2 semaines avant', alors: [s('vous', 'Écrire aux inscrits les informations pratiques. Le site les leur annonce.', 'st_semaine_infos')] },
      sante && { quand: 'La veille', si: 'Si un questionnaire manque', alors: [s('alerte', 'Questionnaire manquant.', 'rdv_questionnaire_manquant')] },
    ])] },
    { titre: 'Si quelque chose change', noeuds: [regles([
      { quand: 'Vous désinscrivez', alors: [s('email', 'Annulation.', 'st_annule_message'), s('gestion', 'La place redevient libre, sur le site aussi.', 'st_annule_place')] },
      payant && { quand: 'Vous désinscrivez', si: 'Si elle avait payé', alors: [s('vous', 'Rembourser : Gestion ne le fait pas, ni sa facture.')] },
      payant && { quand: 'Désinscrite, elle paie', si: 'S’il reste une place', alors: [s('gestion', 'Elle est réinscrite.')] },
      payant && { quand: 'Désinscrite, elle paie', si: 'Si le stage est complet', alors: [s('gestion', 'Le site le lui dit. Un paiement déjà parti est enregistré et signalé.')] },
      { quand: 'Vous changez la date', alors: [s('vous', 'Prévenir les inscrits : Gestion ne le fait pas.')] },
    ])] },
    payant && { titre: 'Après le stage', noeuds: [regles([{ quand: 'À la fin', si: 'Payée en ligne', alors: [s('gestion', 'Une facture en brouillon, dans Qonto.', 'st_fin_factures')] },
      { quand: 'À la fin', si: 'Encaissée à la main', alors: [s('gestion', 'Une facture en brouillon, dans Qonto.', 'st_encaisse_facture')] }])] },
  ]);
  return {
    id: x.id, famille: 'stages', nom: x.nom, faits: x.faits, phases,
    cases: ['Site ou vous', 'Si inconnue', sante ? 'Court ou complet' : payant ? null : 'Si vous le cochez', payant ? 'Carte, virement' : null,
      payant ? 'E-mail, une fois payé' : 'E-mail, aussitôt', sante ? 'Entretien la première fois, infos à la main' : 'Infos à la main', null, payant ? 'Facture' : null],
  };
};

export const parcoursDesStages = (r: ReglagesDuParcours): Parcours[] => [
  unStage({ id: 'stage-breathwork', nom: 'Stage de breathwork holotropique', faits: ['Payant', 'Questionnaire de santé'], sante: true, payant: true }, r),
  unStage({ id: 'stage-sans-questionnaire', nom: 'Stage de méditation ou d’hypnose', faits: ['Payant', 'Sans questionnaire'], sante: false, payant: true }, r),
  unStage({ id: 'stage-gratuit', nom: 'Stage gratuit', faits: ['Rien à régler', 'Questionnaire seulement si vous le cochez'], sante: false, payant: false }, r),
  {
    id: 'stage-organisateur', famille: 'stages', nom: 'Stage chez un organisateur', faits: ['Une adresse d’inscription est saisie'],
    cases: ['Chez lui', null, null, null, null, null, null, null],
    phases: [{ titre: 'La personne s’inscrit', noeuds: [
      etape('site', 'Elle clique sur le bouton d’inscription'),
      etape('fin', 'Elle part chez l’organisateur', 'Même si « Questionnaire de santé » est coché. Gestion ne reçoit rien : ni fiche, ni message, ni alerte, ni facture.'),
    ] }],
  },
];

// ─── Une vente ──────────────────────────────────────────────────────────────

export const parcoursDeLOracle = (r: ReglagesDuParcours): Parcours => ({
  id: 'oracle', famille: 'ventes', nom: 'Oracle de mes ressources',
  faits: oui([r.oracle_prix_centimes > 0 && euros(r.oracle_prix_centimes), r.oracle_port_centimes > 0 && `Port ${euros(r.oracle_port_centimes)}`]),
  cases: ['Site', 'Livraison', null, 'Carte', 'E-mail', null, null, 'Facture, envoi à la main'],
  phases: [
    { titre: 'La personne commande', noeuds: [
      etape('site', 'Elle remplit la commande', 'Coordonnées, téléphone et adresse de livraison.'),
      selon('Le paiement par carte aboutit-il ?', [
        branche('Oui', [
          liste('Ce que Gestion fait', [
            s('email', 'Confirmation de commande.', 've_commande_confirmation'), s('gestion', 'Facture en brouillon, tout de suite.', 've_commande_facture'),
            s('gestion', 'Sa fiche est retrouvée, complétée ou créée.', 've_commande_fiche'), s('gestion', 'Lettre d’information, une seule fois.', 've_commande_lettre'),
            s('alerte', 'Commande à expédier.', 've_commande_alerte')]),
          etape('vous', 'Vous expédiez, et marquez « expédiée »', 'Aucun message ne part à la personne.', 've_expediee_rien'),
        ]),
        branche('Non', [
          etape('gestion', 'La commande reste « Non payée »', 'Aucun message ne part. Gestion relit le paiement pendant 7 jours.'),
          etape('vous', 'Vous pouvez l’annuler', undefined, 've_annulee_liste')], true),
      ]),
    ] },
    { titre: 'Si le paiement ne se lance pas', noeuds: [
      regles([{ quand: 'Elle ne peut pas payer', si: 'Si Stancer refuse de créer le paiement', alors: [s('alerte', 'Paiement refusé.', 've_refuse_alerte')] }]),
    ] },
  ],
});

/**
 * La typographie se pose ici, une fois : les textes s'écrivent plus haut avec des espaces
 * ordinaires, et ni « » », ni « ? » ne passent seuls à la ligne dans une branche étroite.
 */
const typographie = (x: string) => x.replace(/ ([?!;])/g, '\u202f$1').replace(/ :/g, '\u00a0:').replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»').replace(/\bJ-(\d)/g, 'J\u2011$1').replace(/e-mail/g, 'e\u2011mail').replace(/E-mail/g, 'E\u2011mail')
  .replace(/(\d) (€|h|min|ans|jours?|minutes?|personnes?|mois)(?![a-zà-ÿ])/g, '$1\u00a0$2').replace(/(\d)\u00a0h (\d\d)/g, '$1\u00a0h\u00a0$2');
/** Tout texte du parcours, sauf ce qui sert de clé : l'identifiant, la famille, la forme, l'acteur, le renvoi. */
const CLES = ['id', 'famille', 'forme', 'acteur', 'effet'];
const typographier = <T>(x: T, cle = ''): T =>
  (typeof x === 'string' ? (CLES.includes(cle) ? x : typographie(x))
    : Array.isArray(x) ? x.map((y) => typographier(y))
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typographier(v, k)]))
    : x) as T;

/** Tous les parcours, dans l'ordre de l'écran : les types de rendez-vous reçus, les stages, les ventes. */
export const tousLesParcours = (types: readonly TypeDuParcours[], r: ReglagesDuParcours): Parcours[] =>
  typographier([...types.map((t) => parcoursDuRendezVous(t, r)), ...parcoursDesStages(r), parcoursDeLOracle(r)]);

/** Les modules du Flux auxquels un parcours renvoie, chacun une fois. */
export const effetsDuParcours = (p: Parcours): string[] => {
  const vus = new Set<string>();
  const voir = (l: readonly Noeud[]): void => l.forEach((n) => {
    if (n.forme === 'etape') { if (n.effet) vus.add(n.effet); }
    else if (n.forme === 'liste') n.lignes.forEach((x) => x.effet && vus.add(x.effet));
    else if (n.forme === 'si') n.branches.forEach((b) => voir(b.suite));
    else n.lignes.forEach((x) => x.alors.forEach((y) => y.effet && vus.add(y.effet)));
  });
  p.phases.forEach((f) => voir(f.noeuds));
  return [...vus];
};
