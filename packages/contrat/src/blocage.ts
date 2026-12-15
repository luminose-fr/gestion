/**
 * Garder un créneau ou une place pendant qu'on finit de s'inscrire (Florent,
 * 15/12/2026 : « tout créneau pris et bloqué pour disons 15 min jusqu'à
 * finalisation »).
 *
 * Au premier écran, le site demande à gestion de garder le créneau choisi — ou
 * une place du stage. Gestion rend un jeton et l'heure jusqu'à laquelle il vaut ;
 * pendant ce temps, le créneau n'est plus proposé aux autres et la place ne leur
 * compte plus. **Rien ne part** : ni agenda, ni alerte, ni message, et la demande
 * ne porte rien de la personne. L'envoi final rend le jeton (`blocage`), qui
 * libère ce qu'il gardait ; un jeton échu ne protège plus rien, sans rien
 * empêcher pour autant. `remplace` : le jeton d'un choix précédent, libéré dans
 * le même geste — changer d'heure ne garde pas deux créneaux.
 */
import { z } from 'zod';
import { dateAvecDecalage } from './briques.ts';
import { refus } from './reponses.ts';
import { cleType } from './reservation.ts';
import { idEvenement } from './paiement.ts';

/** Le jeton d'un blocage : tiré au hasard par gestion, il ne dit rien. */
export const jetonBlocage = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

/** La durée d'un blocage, en minutes. */
export const MINUTES_DE_BLOCAGE = 15;

/** `POST /v1/reservation/blocage` : garder un créneau. */
export const blocageCreneau = z.strictObject({ type: cleType, debut: dateAvecDecalage, remplace: jetonBlocage.optional() });
export type BlocageCreneau = z.infer<typeof blocageCreneau>;

/** `POST /v1/inscriptions/blocage` : garder une place d'un stage. */
export const blocagePlace = z.strictObject({ evenement: idEvenement, remplace: jetonBlocage.optional() });
export type BlocagePlace = z.infer<typeof blocagePlace>;

/** Le jeton, et l'instant où il cesse de valoir. Un créneau déjà pris : `creneau_pris` ; un stage plein : `journee_complete`. */
export const reponseBlocage = z.union([
  z.strictObject({ ok: z.literal(true), blocage: jetonBlocage, jusqua: dateAvecDecalage }),
  refus,
]);
