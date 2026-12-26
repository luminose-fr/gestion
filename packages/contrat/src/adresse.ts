/**
 * L'adresse de facturation dans les parcours du site (Florent, 21/12/2026).
 *
 * Elle est demandée une fois, sur l'écran qui suit les coordonnées, pour toute séance
 * payante et tout stage, quel que soit le règlement — Qonto ne facture pas sans elle.
 * Seules les rencontres offertes s'en passent. Le site demande d'abord à gestion s'il
 * la connaît déjà (`POST /v1/adresse/connue`) ; l'écran ne s'affiche que si non.
 *
 * Les garde-fous : gestion ne dit « connue » que si le prénom, le nom, l'e-mail ET le
 * téléphone désignent une fiche, seule de sa clé, qui a une adresse ; il ne rend jamais
 * l'adresse elle-même. Connaître le nom et l'e-mail de quelqu'un ne suffit donc pas à
 * apprendre qu'il consulte.
 */
import { z } from 'zod';
import { identite, LONGUEURS } from './briques.ts';
import { refus } from './reponses.ts';

/** L'adresse de facturation : rue, code postal et ville, et le pays (la France d'office côté site). */
export const adresseFacturation = z.strictObject({
  adresse: z.string().max(LONGUEURS.adresse).regex(/\S/),
  code_postal: z.string().max(LONGUEURS.code_postal).regex(/^[A-Za-z0-9 -]{2,12}$/),
  ville: z.string().max(LONGUEURS.ville).regex(/\S/),
  pays: z.string().regex(/^[A-Z]{2}$/),
});
export type AdresseFacturation = z.infer<typeof adresseFacturation>;

/** `POST /v1/adresse/connue` : les coordonnées que la personne vient de saisir, et le champ piège. */
export const adresseConnue = z.strictObject({
  identite,
  site_web: z.string().max(LONGUEURS.site_web).optional(),
});
export type AdresseConnue = z.infer<typeof adresseConnue>;

/** La réponse : faut-il demander l'adresse, la personne a-t-elle déjà pratiqué le breathwork avec Florent, sa date de naissance et sa profession, et sa personne de confiance, sont-elles connues. Rien d'autre — aucune valeur. */
export const reponseAdresseConnue = z.union([
  z.strictObject({ ok: z.literal(true), a_demander: z.boolean(), deja_pratique: z.boolean(), profil_connu: z.boolean(), confiance_connue: z.boolean() }),
  refus,
]);
