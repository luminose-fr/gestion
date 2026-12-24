/**
 * La porte publique (SPEC §14.5) : `POST /v1/questionnaires` et
 * `POST /v1/questionnaires/lien`.
 *
 * **Avant d'appeler gestion**, dans cet ordre : l'origine, le type, la taille,
 * la limite de fréquence, le champ piège, le schéma du contrat. Tout refus de la
 * porte se dit sans appeler gestion. **Gestion revalide** : la porte protège
 * gestion du bruit, gestion ne fait confiance à personne (§14.3) ; l'envoi lui
 * est donc confié tel qu'il est arrivé, pas tel que la porte l'a lu.
 *
 * **Ce qu'elle rend** est re-sérialisé depuis `reponseSansDonnee` : un champ de
 * plus venu de gestion est une panne, pas un corps à relayer (règle 4).
 */
import {
  invalide, refuser, valider, champPiegeRempli, reponseSansDonnee, reponseReserver, reponseCreneaux, reponseEtatLien,
  questionnaire as schemaQuestionnaire, lienQuestionnaire as schemaLien, reservation as schemaReservation,
  lectureCreneaux, inscriptionNewsletter, type PortePublique, type Reponse,
  inscription as schemaInscription, etatInscription as schemaEtatInscription, paiementSeance as schemaPaiementSeance,
  etatPaiementSeance as schemaEtatPaiementSeance, reponseInscription, reponseEtatInscription, reponsePaiementSeance,
  paiementInscription as schemaPaiementInscription, reponsePaiementInscription,
  reponseEtatPaiementSeance, adressePaiementSeance as schemaAdressePaiementSeance, reponseAdressePaiementSeance,
  adresseConnue as schemaAdresseConnue, reponseAdresseConnue,
  reglementSeance as schemaReglementSeance, reglementInscription as schemaReglementInscription, reponseReglement,
  verificationCodePromo, reponseCodePromo,
  lectureCreneauLibere, confirmationCreneauLibere, reponseCreneauLibere,
  blocageCreneau, blocagePlace, reponseBlocage,
  lecturePrixOracle, reponsePrixOracle,
  commandeOracle as schemaCommandeOracle, reponseCommandeOracle, etatCommandeOracle as schemaEtatCommandeOracle, reponseEtatCommandeOracle,
} from '@luminose/contrat';
import type { Env, Limiteur } from './env.ts';
import { entetesPublics, origineAdmise, origineARendre, originesAdmises } from './cors.ts';
import { typeJson, lireCorps, avecDelai, type Lecture } from './bornes.ts';
import { limiteAtteinte } from './limite.ts';
import { json, vide, panne, journaliser } from './reponses.ts';

/** Au-delà, gestion est en panne pour la porte. */
export const DELAI_MS = 10_000;

export type RoutePublique = {
  /** La clé de la limite de fréquence ; jamais le nom d'une table. */
  nom: 'questionnaire' | 'lien' | 'creneaux' | 'reservation' | 'newsletter' | 'inscription' | 'paiement' | 'creneau' | 'blocage' | 'adresse' | 'prix';
  limiteur: (env: Env) => Limiteur | undefined;
  piege: boolean;
  schema: Parameters<typeof valider>[0];
  appeler: (gestion: PortePublique, envoi: unknown) => Promise<Reponse>;
  /** Ce que la porte re-sérialise de la réponse de gestion ; un champ de plus est une panne. */
  reponse: { safeParse: (x: unknown) => { success: true; data: unknown } | { success: false } };
};

export const QUESTIONNAIRE: RoutePublique = {
  nom: 'questionnaire',
  limiteur: (env) => env.LIMITE_QUESTIONNAIRES,
  piege: true,
  schema: schemaQuestionnaire,
  appeler: (g, envoi) => g.questionnaire(envoi),
  reponse: reponseSansDonnee,
};

export const LIEN: RoutePublique = {
  nom: 'lien',
  limiteur: (env) => env.LIMITE_LIENS,
  piege: false,
  schema: schemaLien,
  appeler: (g, envoi) => g.lienQuestionnaire(envoi),
  reponse: reponseSansDonnee,
};

/** `POST /v1/questionnaires/lien/etat` (lot 8 du 13/12/2026) : l'état du lien, et rien d'autre. */
export const ETAT_LIEN: RoutePublique = {
  nom: 'lien',
  limiteur: (env) => env.LIMITE_LIENS,
  piege: false,
  schema: schemaLien,
  appeler: (g, envoi) => g.etatLienQuestionnaire(envoi),
  reponse: reponseEtatLien,
};

/** `POST /v1/reservation` (contrat §3.1, phase R1). */
export const RESERVATION: RoutePublique = {
  nom: 'reservation',
  limiteur: (env) => env.LIMITE_RESERVATIONS,
  piege: true,
  schema: schemaReservation,
  appeler: (g, envoi) => g.reserver(envoi),
  reponse: reponseReserver,
};

/**
 * `POST /v1/reservation/blocage` et `POST /v1/inscriptions/blocage` (15/12/2026) :
 * garder un créneau ou une place quinze minutes. Leur propre limite, par
 * adresse : un robot qui garderait tout fermerait l'agenda. Gestion borne en
 * plus le nombre de blocages vivants, toutes adresses confondues.
 */
export const BLOCAGE_CRENEAU: RoutePublique = {
  nom: 'blocage',
  limiteur: (env) => env.LIMITE_BLOCAGES,
  piege: false,
  schema: blocageCreneau,
  appeler: (g, envoi) => g.bloquerCreneau(envoi),
  reponse: reponseBlocage,
};

export const BLOCAGE_PLACE: RoutePublique = {
  nom: 'blocage',
  limiteur: (env) => env.LIMITE_BLOCAGES,
  piege: false,
  schema: blocagePlace,
  appeler: (g, envoi) => g.bloquerPlace(envoi),
  reponse: reponseBlocage,
};

/**
 * `GET /v1/reservation/creneaux?type=…&du=…&au=…` (contrat §3.1, phase R1) :
 * une lecture, sans corps. Les paramètres de l'adresse sont lus en objet, puis
 * suivent le même chemin qu'un envoi — sans type ni taille de corps à vérifier.
 */
export const CRENEAUX: RoutePublique = {
  nom: 'creneaux',
  limiteur: (env) => env.LIMITE_CRENEAUX,
  piege: false,
  schema: lectureCreneaux,
  appeler: (g, lecture) => g.creneaux(lecture),
  reponse: reponseCreneaux,
};

/**
 * `POST /v1/newsletter` (SPEC §14.12, point 2) : l'inscription à la lettre
 * d'information, qui remplace le formulaire de Brevo et son reCAPTCHA. La
 * limite de fréquence et le champ piège en tiennent lieu.
 */
export const NEWSLETTER: RoutePublique = {
  nom: 'newsletter',
  limiteur: (env) => env.LIMITE_NEWSLETTER,
  piege: true,
  schema: inscriptionNewsletter,
  appeler: (g, envoi) => g.newsletter(envoi),
  reponse: reponseSansDonnee,
};

/** `POST /v1/inscriptions` (contrat §3.3, SPEC §14.6.6) : la réponse porte l'adresse du paiement chez Stancer ; jamais un montant reçu. */
export const INSCRIPTION: RoutePublique = {
  nom: 'inscription',
  limiteur: (env) => env.LIMITE_INSCRIPTIONS,
  piege: true,
  schema: schemaInscription,
  appeler: (g, envoi) => g.inscrire(envoi),
  reponse: reponseInscription,
};

/**
 * `POST /v1/inscriptions/code-promo` : la limite des inscriptions (10 par
 * minute et par adresse) — un code ne se devine pas à coups d'essais.
 */
export const CODE_PROMO: RoutePublique = {
  nom: 'inscription',
  limiteur: (env) => env.LIMITE_INSCRIPTIONS,
  piege: true,
  schema: verificationCodePromo,
  appeler: (g, envoi) => g.codePromo(envoi),
  reponse: reponseCodePromo,
};

/** `POST /v1/inscriptions/etat`. La même limite que les autres lectures d'un paiement. */
export const ETAT_INSCRIPTION: RoutePublique = {
  nom: 'paiement',
  limiteur: (env) => env.LIMITE_PAIEMENTS,
  piege: false,
  schema: schemaEtatInscription,
  appeler: (g, envoi) => g.etatInscription(envoi),
  reponse: reponseEtatInscription,
};

/**
 * `POST /v1/inscriptions/paiement` (03/12/2026) : payer une inscription par le
 * lien reçu. La limite des paiements : la page le demande une fois, puis l'état.
 */
export const PAIEMENT_INSCRIPTION: RoutePublique = {
  nom: 'paiement',
  limiteur: (env) => env.LIMITE_PAIEMENTS,
  piege: false,
  schema: schemaPaiementInscription,
  appeler: (g, envoi) => g.paiementInscription(envoi),
  reponse: reponsePaiementInscription,
};

/** `POST /v1/paiement-seance` (contrat §3.4). */
export const PAIEMENT_SEANCE: RoutePublique = {
  nom: 'paiement',
  limiteur: (env) => env.LIMITE_PAIEMENTS,
  piege: false,
  schema: schemaPaiementSeance,
  appeler: (g, envoi) => g.paiementSeance(envoi),
  reponse: reponsePaiementSeance,
};

/** `POST /v1/paiement-seance/adresse` : l'adresse de facturation, quand la fiche n'en a pas. */
export const ADRESSE_PAIEMENT_SEANCE: RoutePublique = {
  nom: 'paiement',
  limiteur: (env) => env.LIMITE_PAIEMENTS,
  piege: true,
  schema: schemaAdressePaiementSeance,
  appeler: (g, envoi) => g.adressePaiementSeance(envoi),
  reponse: reponseAdressePaiementSeance,
};

/**
 * `POST /v1/adresse/connue` (21/12/2026) : faut-il demander l'adresse de facturation.
 * Une lecture, à la limite des liens : le site l'appelle une fois par parcours.
 */
export const ADRESSE_CONNUE: RoutePublique = {
  nom: 'adresse',
  limiteur: (env) => env.LIMITE_LIENS,
  piege: true,
  schema: schemaAdresseConnue,
  appeler: (g, envoi) => g.adresseConnue(envoi),
  reponse: reponseAdresseConnue,
};

/**
 * `POST /v1/paiement-seance/reglement` et `POST /v1/inscriptions/reglement` (21/12/2026) :
 * passer aux espèces une séance réservée par carte, au virement une inscription à un stage.
 * La limite des paiements.
 */
export const REGLEMENT_SEANCE: RoutePublique = {
  nom: 'paiement',
  limiteur: (env) => env.LIMITE_PAIEMENTS,
  piege: false,
  schema: schemaReglementSeance,
  appeler: (g, envoi) => g.reglementSeance(envoi),
  reponse: reponseReglement,
};
export const REGLEMENT_INSCRIPTION: RoutePublique = {
  nom: 'paiement',
  limiteur: (env) => env.LIMITE_PAIEMENTS,
  piege: false,
  schema: schemaReglementInscription,
  appeler: (g, envoi) => g.reglementInscription(envoi),
  reponse: reponseReglement,
};

/** `POST /v1/paiement-seance/etat`. */
export const ETAT_PAIEMENT_SEANCE: RoutePublique = {
  nom: 'paiement',
  limiteur: (env) => env.LIMITE_PAIEMENTS,
  piege: false,
  schema: schemaEtatPaiementSeance,
  appeler: (g, envoi) => g.etatPaiementSeance(envoi),
  reponse: reponseEtatPaiementSeance,
};

/** `POST /v1/creneau-libere` : ce que propose le lien d'un créneau libéré. Une lecture. */
export const CRENEAU_LIBERE: RoutePublique = {
  nom: 'creneau',
  limiteur: (env) => env.LIMITE_LIENS,
  piege: false,
  schema: lectureCreneauLibere,
  appeler: (g, envoi) => g.creneauLibere(envoi),
  reponse: reponseCreneauLibere,
};

/** `POST /v1/creneau-libere/confirmer` : avancer son rendez-vous, premier arrivé, premier servi. */
export const CONFIRMER_CRENEAU: RoutePublique = {
  nom: 'creneau',
  limiteur: (env) => env.LIMITE_LIENS,
  piege: false,
  schema: confirmationCreneauLibere,
  appeler: (g, envoi) => g.confirmerCreneauLibere(envoi),
  reponse: reponseCreneauLibere,
};

/** `GET /v1/oracle/prix` (22/12/2026) : le prix que le site affiche. Une lecture, sous la limite de celle des créneaux. */
export const PRIX_ORACLE: RoutePublique = {
  nom: 'prix',
  limiteur: (env) => env.LIMITE_CRENEAUX,
  piege: false,
  schema: lecturePrixOracle,
  appeler: (g, lecture) => g.prixOracle(lecture),
  reponse: reponsePrixOracle,
};

/** `POST /v1/oracle/commande` (lot 7) : commander l'Oracle. La limite des paiements, et le champ piège. */
export const COMMANDE_ORACLE: RoutePublique = {
  nom: 'paiement',
  limiteur: (env) => env.LIMITE_PAIEMENTS,
  piege: true,
  schema: schemaCommandeOracle,
  appeler: (g, envoi) => g.commanderOracle(envoi),
  reponse: reponseCommandeOracle,
};

/** `POST /v1/oracle/etat` : au retour de Stancer, où en est le paiement de la commande. */
export const ETAT_COMMANDE_ORACLE: RoutePublique = {
  nom: 'paiement',
  limiteur: (env) => env.LIMITE_PAIEMENTS,
  piege: false,
  schema: schemaEtatCommandeOracle,
  appeler: (g, envoi) => g.etatCommandeOracle(envoi),
  reponse: reponseEtatCommandeOracle,
};

export const porterPublique = async (requete: Request, env: Env, route: RoutePublique): Promise<Response> => {
  // Sans origine du site, la porte ne sait pas qui admettre : une panne, pas une porte ouverte.
  if (!env.ORIGINE_SITE) { journaliser('porte.non_configuree'); return panne(); }
  const admises = originesAdmises(env);
  const entetes = entetesPublics(origineARendre(requete, admises));

  // 1. L'origine.
  if (!origineAdmise(requete, admises)) return vide(403, entetes);
  // 2 et 3. Le type et la taille d'un envoi (POST) ; une lecture (GET) n'a que les paramètres de son adresse.
  let lecture: Lecture;
  if (requete.method === 'GET') {
    const { searchParams } = new URL(requete.url);
    lecture = { etat: 'lu', valeur: Object.fromEntries(searchParams) };
  } else {
    if (!typeJson(requete)) return vide(415, entetes);
    lecture = await lireCorps(requete);
  }
  if (lecture.etat === 'trop_gros') return vide(413, entetes);
  if (lecture.etat === 'illisible') return json(invalide(), entetes);

  // 4. La limite de fréquence. Sans limiteur, une panne : jamais une porte sans limite.
  const limiteur = route.limiteur(env);
  if (!limiteur) { journaliser('porte.non_configuree'); return panne(entetes); }
  try {
    if (await limiteAtteinte(limiteur, requete, route.nom)) return json(refuser('trop_de_demandes'), entetes);
  } catch {
    journaliser('porte.limite');
    return panne(entetes);
  }

  // 5. Le champ piège : une erreur visible, sans champ nommé (§14.6.1, point 4).
  if (route.piege && champPiegeRempli(lecture.valeur)) return json(invalide(), entetes);
  // 6. Le schéma : les noms des champs, aucune valeur.
  const v = valider(route.schema, lecture.valeur);
  if (!v.valide) return json(v.refus, entetes);

  // Gestion.
  const gestion = env.GESTION_PUBLIQUE;
  if (!gestion) { journaliser('porte.non_reliee'); return panne(entetes); }
  let recu: unknown;
  try {
    recu = await avecDelai(route.appeler(gestion, lecture.valeur), DELAI_MS);
  } catch (erreur) {
    journaliser(erreur instanceof Error && erreur.message === 'porte.delai' ? 'porte.delai' : 'porte.panne');
    return panne(entetes);
  }
  const r = route.reponse.safeParse(recu);
  if (!r.success) { journaliser('porte.reponse_hors_schema'); return panne(entetes); }
  return json(r.data, entetes);
};
