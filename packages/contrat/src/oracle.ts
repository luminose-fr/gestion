/**
 * Commander l'Oracle (SPEC §14.6.9, lot 7) : le jeu de cartes de Florent, payé
 * chez Stancer à la place du lien Stripe.
 *
 * **Le montant ne vient jamais du navigateur** : il est le prix réglé dans la
 * console (`oracle_prix_centimes`, port compris), multiplié par la quantité.
 * La page envoie qui commande et où livrer ; gestion rend le montant et
 * l'adresse du paiement chez Stancer.
 */
import { z } from 'zod';
import { cle, civilite, email, telephone, LONGUEURS } from './briques.ts';
import { refus } from './reponses.ts';
import { ETATS_PAIEMENT } from './paiement.ts';

const rempli = (max: number) => z.string().max(max).regex(/\S/);

/** La référence d'une commande : tirée au hasard par gestion, elle ne sert qu'à suivre son paiement. */
export const referenceCommande = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

/** Au-delà, ce n'est plus une commande de particulier : Florent la prend au téléphone. */
export const QUANTITE_MAX_ORACLE = 5;

/**
 * `POST /v1/oracle/commande` : qui commande, où livrer, combien. `cle` rend la
 * demande rejouable : la même clé rend la même commande, et le même paiement.
 * `pays` : le code ISO à deux lettres (Colissimo livre la France et l'Europe).
 */
export const commandeOracle = z.strictObject({
  cle,
  /** Comme toutes les coordonnées du site (20/12/2026) ; « Autre » n'est pas envoyé. */
  civilite: civilite.nullable().optional(),
  prenom: rempli(LONGUEURS.prenom),
  nom: rempli(LONGUEURS.nom),
  email,
  /** Obligatoire (Florent, 26/12/2026) : sans lui, l'adresse serait redemandée à la réservation suivante. */
  telephone,
  adresse: rempli(LONGUEURS.adresse),
  complement: z.string().max(LONGUEURS.adresse).nullable().optional(),
  code_postal: rempli(LONGUEURS.code_postal),
  ville: rempli(LONGUEURS.ville),
  pays: z.string().regex(/^[A-Z]{2}$/),
  quantite: z.number().int().min(1).max(QUANTITE_MAX_ORACLE),
  /**
   * L'adresse de facturation, quand elle n'est pas celle de la livraison
   * (10/12/2026) : un cadeau livré à quelqu'un d'autre, une entreprise.
   * Absente, la facture porte l'adresse de livraison.
   */
  facturation: z.strictObject({
    nom: z.string().max(LONGUEURS.nom + LONGUEURS.prenom + 1).nullable().optional(),
    adresse: rempli(LONGUEURS.adresse),
    complement: z.string().max(LONGUEURS.adresse).nullable().optional(),
    code_postal: rempli(LONGUEURS.code_postal),
    ville: rempli(LONGUEURS.ville),
    pays: z.string().regex(/^[A-Z]{2}$/),
  }).nullable().optional(),
  site_web: z.string().max(LONGUEURS.site_web).optional(),
});
export type CommandeOracle = z.infer<typeof commandeOracle>;

/** La réussite : la référence (pour suivre le paiement), le montant fixé par gestion, et l'adresse de Stancer. */
export const reponseCommandeOracle = z.union([
  z.strictObject({
    ok: z.literal(true),
    commande: referenceCommande,
    montant_centimes: z.number().int().min(1),
    port_centimes: z.number().int().min(0),
    paiement: z.enum(['pret', 'recu']),
    url_paiement: z.url({ protocol: /^https$/ }).max(500).optional(),
  }),
  refus,
]);

/**
 * `GET /v1/oracle/prix` (22/12/2026) : le prix à afficher, tel que réglé dans
 * Gestion. Le site n'en écrit aucun lui-même. Sans paramètre : tout autre est refusé.
 */
export const lecturePrixOracle = z.strictObject({});

/** Le prix d'un exemplaire, port compris, et la part du port dans ce prix. */
export const reponsePrixOracle = z.union([
  z.strictObject({ ok: z.literal(true), prix_centimes: z.number().int().min(1), port_centimes: z.number().int().min(0) }),
  refus,
]);

/** `POST /v1/oracle/etat` : au retour de Stancer, la page demande où en est le paiement. */
export const etatCommandeOracle = z.strictObject({ commande: referenceCommande });

export const reponseEtatCommandeOracle = z.union([
  z.strictObject({ ok: z.literal(true), paiement: z.enum(ETATS_PAIEMENT), montant_centimes: z.number().int().min(0) }),
  refus,
]);
