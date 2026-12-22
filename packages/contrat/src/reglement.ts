/**
 * Changer de règlement après la réservation (Florent, 21 et 22/12/2026).
 *
 * Une séance réservée « par carte » se règle sur le récapitulatif du site, qui garde un
 * retour vers « Votre règlement ». La réservation est déjà enregistrée : on n'en refait
 * pas une, on change son règlement. Le jeton du paiement désigne la séance ; rien d'autre
 * n'est reçu, rien d'autre n'est rendu. Un stage n'a que la carte : rien à y changer.
 */
import { z } from 'zod';
import { reference } from './briques.ts';
import { refus } from './reponses.ts';

/** `POST /v1/paiement-seance/reglement` : les espèces, pour une séance en présence. */
export const reglementSeance = z.strictObject({
  jeton: reference,
  paiement: z.literal('especes'),
});
export type ReglementSeance = z.infer<typeof reglementSeance>;

/** La réponse : le règlement désormais retenu. */
export const reponseReglement = z.union([
  z.strictObject({ ok: z.literal(true), paiement: z.literal('especes') }),
  refus,
]);
