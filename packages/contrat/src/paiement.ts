/**
 * Payer (contrat §3.3, §3.4 ; SPEC §14.6.6) : s'inscrire à un stage et le
 * payer ; payer une séance par le lien reçu — les deux chez Stancer (v3.11).
 *
 * **Le montant ne vient jamais du navigateur** : celui d'un stage est le prix
 * de l'évènement, celui d'une séance son montant dans la console. Le site n'en
 * envoie aucun, et un champ de trop est refusé (objets stricts).
 */
import { z } from 'zod';
import { cle, identite, coordonnees, dateAvecDecalage, reference, LONGUEURS } from './briques.ts';
import { refus } from './reponses.ts';
import { questionnaireJoint } from './questionnaire.ts';
import { adresseFacturation } from './adresse.ts';
import { email } from './briques.ts';

/** L'identifiant d'un évènement, tel que la page de l'évènement le porte. */
export const idEvenement = z.string().regex(new RegExp(`^[A-Za-z0-9_-]{1,${LONGUEURS.evenement}}$`));

/** La référence d'une inscription : tirée au hasard par gestion, elle ne sert qu'à suivre et régler celle-ci. */
export const referenceInscription = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

/** L'état d'un paiement, vu de la page : arrivé, pas encore, ou manqué. */
export const ETATS_PAIEMENT = ['recu', 'en_cours', 'echoue'] as const;

// ─── S'inscrire à un stage (contrat §3.3) ───────────────────────────────────

/** Un code promo tel que la personne le tape : gestion le met en capitales. */
export const codePromo = z.string().trim().regex(/^[A-Za-z0-9_-]{2,40}$/);

/**
 * `POST /v1/inscriptions`. `paiement` : `carte` — la page de Stancer suit —
 * ou `virement` (03/12/2026) — l'inscription est enregistrée, la personne
 * reçoit le RIB et un lien pour payer par carte. Dans les deux cas la place est
 * gardée, sans échéance : une inscription vaut sans paiement. Le questionnaire
 * d'un stage passe par `POST /v1/questionnaires` avec `evenement`, à l'étape
 * d'avant ; `questionnaire_envoi` est la clé de cet envoi : elle rattache le
 * questionnaire à l'inscription (SPEC §14.6.6) — elle ne prouve que d'avoir
 * fait l'envoi, et ne dit rien de personne. `code_promo` : la réduction,
 * recalculée par gestion ; un code qui ne vaut pas est refusé (`code_invalide`).
 */
export const inscription = z.strictObject({
  cle,
  evenement: idEvenement,
  identite,
  coordonnees: coordonnees.optional(),
  // Le questionnaire de santé, joint quand le stage le demande : l'inscription et
  // lui naissent ensemble, ou rien (Florent, 15/12/2026). `questionnaire_envoi` (la
  // clé d'un envoi fait à l'étape d'avant) reste lu, mais ne suffit plus à un stage
  // qui demande le questionnaire.
  questionnaire: questionnaireJoint.optional(),
  questionnaire_envoi: cle.optional(),
  // Le jeton de la place gardée (blocage.ts), qu'il libère.
  blocage: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).optional(),
  code_promo: codePromo.optional(),
  paiement: z.enum(['carte', 'virement']),
  // L'adresse de facturation (Florent, 21/12/2026) : exigée quand gestion ne la connaît pas
  // déjà (adresse.ts), quel que soit le règlement. Elle complète une fiche qui n'en a pas.
  adresse: adresseFacturation.optional(),
  provenance: z.strictObject({
    utm: z.record(z.string().max(30), z.string().max(200)).optional(),
  }).optional(),
  site_web: z.string().max(LONGUEURS.site_web).optional(),
});
export type Inscription = z.infer<typeof inscription>;

/**
 * La réussite : la référence de l'inscription, le montant fixé par gestion et,
 * par carte, l'adresse du paiement chez Stancer ; par virement, rien de plus.
 * Un stage gratuit n'a rien à payer : `paiement.mode` vaut `aucun`, et
 * l'inscription est confirmée d'emblée. `retenue_jusqua` n'est plus rendu
 * (03/12/2026 : la place ne s'échoit plus) ; il reste lu, pour un rejeu.
 */
export const reponseInscription = z.union([
  z.strictObject({
    ok: z.literal(true),
    inscription: referenceInscription,
    montant_centimes: z.number().int().min(1),
    retenue_jusqua: dateAvecDecalage.optional(),
    paiement: z.strictObject({ mode: z.literal('carte'), url_paiement: z.url({ protocol: /^https$/ }).max(500) }),
  }),
  z.strictObject({
    ok: z.literal(true),
    inscription: referenceInscription,
    montant_centimes: z.number().int().min(1),
    paiement: z.strictObject({ mode: z.literal('virement') }),
  }),
  z.strictObject({
    ok: z.literal(true),
    inscription: referenceInscription,
    montant_centimes: z.literal(0),
    paiement: z.strictObject({ mode: z.literal('aucun') }),
  }),
  refus,
]);

/**
 * `POST /v1/inscriptions/code-promo` : ce que le code ferait, sans rien écrire
 * ni garder de place. Le montant est celui de gestion ; un code à 100 % rend
 * `0`, et l'inscription se confirme sans paiement.
 */
export const verificationCodePromo = z.strictObject({
  evenement: idEvenement,
  code: codePromo,
  site_web: z.string().max(LONGUEURS.site_web).optional(),
});

export const reponseCodePromo = z.union([
  z.strictObject({
    ok: z.literal(true),
    code: z.string().min(2).max(40),
    montant_centimes: z.number().int().min(0),
    reduction_centimes: z.number().int().min(0),
  }),
  refus,
]);

/** `POST /v1/inscriptions/etat` : la page de retour demande où en est le paiement. */
export const etatInscription = z.strictObject({ inscription: referenceInscription });

export const reponseEtatInscription = z.union([
  z.strictObject({ ok: z.literal(true), paiement: z.enum(ETATS_PAIEMENT) }),
  refus,
]);

/**
 * `POST /v1/inscriptions/paiement` (03/12/2026) : payer une inscription par
 * carte, sans redonner ses coordonnées. Par le lien des e-mails (`jeton`, lu
 * après le « # ») ou, juste après un paiement manqué, par la référence que la
 * page tient déjà (`inscription`). Une inscription expirée ou annulée reprend
 * sa place s'il en reste ; sinon `journee_complete`.
 */
export const paiementInscription = z.union([
  z.strictObject({ jeton: reference }),
  z.strictObject({ inscription: referenceInscription }),
]);

/** La réussite : la référence (pour suivre le paiement), un libellé, le montant, et l'adresse de Stancer. */
export const reponsePaiementInscription = z.union([
  z.strictObject({
    ok: z.literal(true),
    inscription: referenceInscription,
    libelle: z.string().min(1).max(200),
    montant_centimes: z.number().int().min(0),
    paiement: z.enum(['pret', 'recu']),
    url_paiement: z.url({ protocol: /^https$/ }).max(500).optional(),
  }),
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
 * paiement ne se prépare. `sur_place` : la séance a lieu en présence — la page
 * n'y demande pas le pays de l'adresse, la France (Florent, 07/12/2026) ; à distance,
 * elle le demande.
 */
export const reponsePaiementSeance = z.union([
  z.strictObject({
    ok: z.literal(true),
    libelle: z.string().min(1).max(200),
    montant_centimes: z.number().int().min(1),
    adresse_requise: z.boolean(),
    sur_place: z.boolean().optional(),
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
