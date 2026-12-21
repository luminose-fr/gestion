/**
 * Changer de règlement après la réservation (Florent, 21/12/2026).
 *
 * Une séance ou une inscription réservée « par carte » mène à la page de paiement. Elle
 * y a un retour vers « Vérifiez et confirmez », comme les autres pages, et le lien
 * « Régler plutôt par virement » : la réservation est déjà enregistrée, on n'en refait
 * pas une, on change son règlement. Le jeton du paiement (séance) ou la référence de
 * l'inscription désigne l'objet ; rien d'autre n'est reçu, rien d'autre n'est rendu.
 */
import { z } from 'zod';
import { reference } from './briques.ts';
import { refus } from './reponses.ts';
import { referenceInscription } from './paiement.ts';

/** `POST /v1/paiement-seance/reglement` : le virement, ou les espèces pour une séance en présence. */
export const reglementSeance = z.strictObject({
  jeton: reference,
  paiement: z.enum(['virement', 'especes']),
});
export type ReglementSeance = z.infer<typeof reglementSeance>;

/** `POST /v1/inscriptions/reglement` : le virement, pour une inscription par carte pas encore payée. */
export const reglementInscription = z.strictObject({
  inscription: referenceInscription,
  paiement: z.literal('virement'),
});
export type ReglementInscription = z.infer<typeof reglementInscription>;

/** La réponse : le règlement désormais retenu. */
export const reponseReglement = z.union([
  z.strictObject({ ok: z.literal(true), paiement: z.enum(['virement', 'especes']) }),
  refus,
]);
