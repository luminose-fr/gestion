/**
 * Un créneau libéré (parcours de Florent du 06/12/2026) : la personne en liste
 * d'attente avance elle-même son rendez-vous, par le lien de l'e-mail
 * « Un créneau s'est libéré plus tôt ».
 *
 * **Le lien ne sert qu'à cela** : ce rendez-vous, vers ce créneau. Il ne permet
 * ni d'annuler, ni de choisir une autre date, ni de lire autre chose que les
 * deux dates, le type de rendez-vous, sa durée et son lieu.
 *
 * **Ouvrir la page ne change rien** (`POST /v1/creneau-libere`, une lecture) :
 * une messagerie qui ouvre les liens d'un e-mail toute seule ne doit pas
 * prendre le créneau. Seul le bouton « Confirmer le changement »
 * (`POST /v1/creneau-libere/confirmer`, une commande, avec sa clé) déplace le
 * rendez-vous : premier arrivé, premier servi.
 */
import { z } from 'zod';
import { cle, reference, dateAvecDecalage, LONGUEURS } from './briques.ts';
import { refus } from './reponses.ts';

/** `POST /v1/creneau-libere` : le jeton du lien, lu après le `#`. */
export const lectureCreneauLibere = z.strictObject({ jeton: reference });

/** `POST /v1/creneau-libere/confirmer` : le même jeton, et la clé de l'envoi (un double clic ne déplace qu'une fois). */
export const confirmationCreneauLibere = z.strictObject({ cle, jeton: reference });

/** Ce que la page montre du rendez-vous : son type, sa durée, son lieu — inchangés par le déplacement. */
const rendezVous = {
  seance: z.string().min(1).max(120),
  duree_min: z.number().int().min(1).max(1440),
  lieu: z.string().min(1).max(200),
};

/**
 * Les états, chacun avec sa phrase sur la page :
 *
 *   - `propose` — le créneau est libre : « Aujourd'hui » et « Nouveau créneau ».
 *     `paiement_url` : la séance n'est pas réglée et le nouveau créneau est à
 *     moins de trois jours — la page dit que le règlement est à faire avant ;
 *   - `deplace` — c'est fait (la réponse de la confirmation, ou la page rouverte
 *     après) : la nouvelle date ;
 *   - `pris` — une autre personne a confirmé avant ; `expire` — le créneau est
 *     passé, ou trop proche pour être encore proposé : dans les deux cas, la
 *     personne garde son rendez-vous, `actuel` ;
 *   - `change` — le rendez-vous a été déplacé ou annulé depuis l'envoi : le lien
 *     ne lui correspond plus.
 *
 * Un lien abîmé, faux ou trop ancien : le refus `lien_invalide`.
 */
export const reponseCreneauLibere = z.union([
  z.strictObject({
    ok: z.literal(true), etat: z.literal('propose'), actuel: dateAvecDecalage, propose: dateAvecDecalage, ...rendezVous,
    paiement_url: z.url({ protocol: /^https?$/ }).max(LONGUEURS.reference + 200).optional(),
  }),
  z.strictObject({ ok: z.literal(true), etat: z.literal('deplace'), nouveau: dateAvecDecalage, ...rendezVous }),
  z.strictObject({ ok: z.literal(true), etat: z.enum(['pris', 'expire']), actuel: dateAvecDecalage }),
  z.strictObject({ ok: z.literal(true), etat: z.literal('change') }),
  refus,
]);
export type ReponseCreneauLibere = z.infer<typeof reponseCreneauLibere>;
