/**
 * Changer de règlement après la réservation (Florent, 21, 22 et 24/12/2026).
 *
 * Une séance ou une inscription réservée « par carte » se règle sur le récapitulatif du
 * site, où le règlement peut encore changer : les espèces pour une séance en présence, le
 * virement pour un stage — jamais le virement pour une séance. La réservation est déjà
 * enregistrée : on n'en refait pas une. Le jeton du paiement (séance) ou la référence de
 * l'inscription désigne l'objet ; rien d'autre n'est reçu, rien d'autre n'est rendu.
 */
import { z } from 'zod';
import { reference } from './briques.ts';
import { refus } from './reponses.ts';
import { referenceInscription } from './paiement.ts';

/** `POST /v1/paiement-seance/reglement` : les espèces, pour une séance en présence. */
export const reglementSeance = z.strictObject({
  jeton: reference,
  paiement: z.literal('especes'),
});
export type ReglementSeance = z.infer<typeof reglementSeance>;

/** `POST /v1/inscriptions/reglement` : le virement, pour une inscription par carte pas encore payée. */
export const reglementInscription = z.strictObject({
  inscription: referenceInscription,
  paiement: z.literal('virement'),
});
export type ReglementInscription = z.infer<typeof reglementInscription>;

/**
 * La réponse : le règlement désormais retenu. `recu` : la carte vient d'être débitée, le
 * règlement ne change pas — le site mène à la fin d'un paiement abouti (25/12/2026).
 */
export const reponseReglement = z.union([
  z.strictObject({ ok: z.literal(true), paiement: z.enum(['virement', 'especes', 'recu']) }),
  refus,
]);
