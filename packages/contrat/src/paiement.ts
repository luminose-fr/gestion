/**
 * Payer (contrat §3.3, §3.4 ; SPEC §14.6.6) : s'inscrire à un stage et le
 * payer par Stripe ; payer une séance par le lien de Stancer.
 *
 * **Le montant ne vient jamais du navigateur** : celui d'un stage est le prix
 * de l'évènement, celui d'une séance son montant dans la console. Le site n'en
 * envoie aucun, et un champ de trop est refusé (objets stricts).
 */
import { z } from 'zod';
import { cle, identite, coordonnees, dateAvecDecalage, reference, LONGUEURS } from './briques.ts';
import { refus } from './reponses.ts';
import { email } from './briques.ts';

/** L'identifiant d'un évènement, tel que la page de l'évènement le porte. */
export const idEvenement = z.string().regex(new RegExp(`^[A-Za-z0-9_-]{1,${LONGUEURS.evenement}}$`));

/** La référence d'une inscription : tirée au hasard par gestion, elle ne sert qu'à suivre et régler celle-ci. */
export const referenceInscription = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

/** L'état d'un paiement, vu de la page : arrivé, pas encore, ou manqué. */
export const ETATS_PAIEMENT = ['recu', 'en_cours', 'echoue'] as const;

// ─── S'inscrire à un stage (contrat §3.3) ───────────────────────────────────

/**
 * `POST /v1/inscriptions`. Dans ce lot : le paiement par carte seulement, et
 * sans questionnaire — celui d'un stage passe par `POST /v1/questionnaires`
 * avec `evenement` (SPEC §14.6.6, « Pas encore »).
 */
export const inscription = z.strictObject({
  cle,
  evenement: idEvenement,
  identite,
  coordonnees: coordonnees.optional(),
  questionnaire: z.null().optional(),
  paiement: z.literal('carte'),
  provenance: z.strictObject({
    utm: z.record(z.string().max(30), z.string().max(200)).optional(),
  }).optional(),
  site_web: z.string().max(LONGUEURS.site_web).optional(),
});
export type Inscription = z.infer<typeof inscription>;

/**
 * La réussite : la référence de l'inscription, le montant fixé par gestion,
 * l'échéance de la place gardée et le secret que Stripe.js attend pour payer.
 * Un stage gratuit n'a rien à payer : `paiement.mode` vaut `aucun`, et
 * l'inscription est confirmée d'emblée.
 */
export const reponseInscription = z.union([
  z.strictObject({
    ok: z.literal(true),
    inscription: referenceInscription,
    montant_centimes: z.number().int().min(1),
    retenue_jusqua: dateAvecDecalage,
    paiement: z.strictObject({ mode: z.literal('carte'), secret_stripe: z.string().regex(/^pi_[A-Za-z0-9]+_secret_[A-Za-z0-9]+$/) }),
  }),
  z.strictObject({
    ok: z.literal(true),
    inscription: referenceInscription,
    montant_centimes: z.literal(0),
    paiement: z.strictObject({ mode: z.literal('aucun') }),
  }),
  refus,
]);

/** `POST /v1/inscriptions/etat` : la page de retour demande où en est le paiement. */
export const etatInscription = z.strictObject({ inscription: referenceInscription });

export const reponseEtatInscription = z.union([
  z.strictObject({ ok: z.literal(true), paiement: z.enum(ETATS_PAIEMENT) }),
  refus,
]);

// ─── Payer une séance (contrat §3.4) ────────────────────────────────────────

/** `POST /v1/paiement-seance` et `…/etat` : le jeton du lien, lu après le `#`. */
export const paiementSeance = z.strictObject({ jeton: reference });
export const etatPaiementSeance = paiementSeance;

/**
 * La réussite : de quoi afficher la page (un libellé, le montant) et, quand
 * Stancer l'a rendue, l'adresse où payer. `recu` : la séance est déjà réglée.
 * `adresse_requise` : la fiche n'a pas d'adresse, que Qonto exige pour la facture
 * (§14.6.6) — la page la demande (`POST /v1/paiement-seance/adresse`) avant que le
 * paiement ne se prépare.
 */
export const reponsePaiementSeance = z.union([
  z.strictObject({
    ok: z.literal(true),
    libelle: z.string().min(1).max(200),
    montant_centimes: z.number().int().min(1),
    adresse_requise: z.boolean(),
    paiement: z.enum(['pret', 'en_preparation', 'recu']),
    url_paiement: z.url({ protocol: /^https$/ }).max(500).optional(),
  }),
  refus,
]);

/**
 * `POST /v1/paiement-seance/adresse` (contrat §3.4) : l'adresse de facturation,
 * quand la fiche n'en a pas. Elle ne remplit que des champs vides : la porte ne
 * modifie jamais une fiche existante (§14.4).
 */
export const adressePaiementSeance = z.strictObject({
  cle,
  jeton: reference,
  adresse: z.string().max(LONGUEURS.adresse).regex(/\S/),
  code_postal: z.string().max(LONGUEURS.code_postal).regex(/^[A-Za-z0-9 -]{2,12}$/),
  ville: z.string().max(LONGUEURS.ville).regex(/\S/),
  pays: z.string().regex(/^[A-Z]{2}$/),
  site_web: z.string().max(LONGUEURS.site_web).optional(),
});
export type AdressePaiementSeance = z.infer<typeof adressePaiementSeance>;

export const reponseAdressePaiementSeance = z.union([
  z.strictObject({ ok: z.literal(true), paiement: z.literal('en_preparation') }),
  refus,
]);

export const reponseEtatPaiementSeance = z.union([
  z.strictObject({ ok: z.literal(true), paiement: z.enum(ETATS_PAIEMENT), montant_centimes: z.number().int().min(0) }),
  refus,
]);

// ─── Ce que Make reçoit pour Stancer (contrat §4.1) ─────────────────────────

/**
 * `paiement.stancer.creer` : le client à facturer — son identifiant Stancer
 * s'il en a déjà un —, le montant, le libellé, et l'adresse de retour. Make
 * crée le client s'il le faut, puis le paiement (`/v2/payment_intents`), et
 * confirme avec l'identifiant du paiement, son adresse, le client et le montant.
 */
export const paiementStancerCreer = z.strictObject({
  ordre: z.string().min(1).max(64),
  type: z.literal('paiement.stancer.creer'),
  client: z.strictObject({
    stancer_id: z.string().max(200).nullable(),
    nom: z.string().min(1).max(170),
    email,
    /** L'identifiant de la fiche dans gestion : `external_id` chez Stancer. */
    reference: z.string().min(1).max(64),
  }),
  montant_centimes: z.number().int().min(1),
  devise: z.literal('eur'),
  description: z.string().min(1).max(200),
  /** Une référence de commande, sans signification : `order_id` chez Stancer. */
  commande: z.string().regex(/^[A-Za-z0-9]{1,36}$/),
  retour_url: z.url({ protocol: /^https$/ }).max(500),
});
export type PaiementStancerCreer = z.infer<typeof paiementStancerCreer>;

/** `paiement.stancer.verifier` : relire chez Stancer l'état d'un paiement. Make rend son statut brut et son montant. */
export const paiementStancerVerifier = z.strictObject({
  ordre: z.string().min(1).max(64),
  type: z.literal('paiement.stancer.verifier'),
  paiement: z.string().min(1).max(200),
});
export type PaiementStancerVerifier = z.infer<typeof paiementStancerVerifier>;
