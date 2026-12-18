/**
 * Réserver (contrat §3.1) : lire les créneaux libres d'un type, puis réserver.
 *
 * Phase R1 (SPEC §14.12) : la lecture des types (`GET /v1/reservation/types`)
 * et le créneau libéré viendront plus tard — les pages du site connaissent
 * leur type.
 */
import { z } from 'zod';
import { cle, identite, dateAvecDecalage, dateSansHeure, reference, LONGUEURS } from './briques.ts';
import { refus } from './reponses.ts';
import { questionnaireJoint } from './questionnaire.ts';

/** La clé d'un type de séance (`seance`, `rencontre`…), telle que la table `types_seance` la porte. */
export const cleType = z.string().regex(/^[a-z0-9_-]{1,40}$/);

/**
 * `GET /v1/reservation/creneaux?type=…&du=…&au=…[&blocage=…]` — les paramètres de l'adresse,
 * lus en objet. `blocage` : le jeton du créneau que la personne se garde déjà (blocage.ts) ;
 * sans lui, une page rechargée ne verrait plus le créneau qu'elle a elle-même gardé.
 */
export const lectureCreneaux = z.strictObject({
  type: cleType, du: dateSansHeure, au: dateSansHeure,
  blocage: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).optional(),
});
export type LectureCreneaux = z.infer<typeof lectureCreneaux>;

/** Au plus 62 jours par lecture (contrat §2), bornes comprises. */
export const JOURS_MAX_PAR_LECTURE = 62;

/** La réponse : les débuts libres, avec leur décalage. Rien d'autre — ni nom, ni motif. */
export const reponseCreneaux = z.union([
  z.strictObject({ ok: z.literal(true), creneaux: z.array(dateAvecDecalage).max(2000) }),
  refus,
]);

/** Une réponse à une question posée à la réservation. */
export const reponseReservation = z.strictObject({
  rang: z.number().int().min(1).max(50),
  question: z.string().min(1).max(500),
  reponse: z.string().max(2000),
});

/** Les règlements qu'une séance payante propose (16/12/2026). */
export const MODES_DE_REGLEMENT = ['carte', 'virement', 'especes'] as const;
export type ModeDeReglement = (typeof MODES_DE_REGLEMENT)[number];

/** `POST /v1/reservation` (contrat §3.1). */
export const reservation = z.strictObject({
  cle,
  type: cleType,
  debut: dateAvecDecalage,
  identite,
  mode: z.enum(['sur_place', 'visio', 'appel']).nullable().optional(),
  reponses: z.array(reponseReservation).max(50).optional(),
  conditions: z.strictObject({ acceptees: z.literal(true), version: z.number().int().min(1).max(10_000) }).optional(),
  liste_attente: z.boolean().optional(),
  // Le questionnaire de santé, joint quand le type le demande : la séance et lui
  // naissent ensemble, ou rien (Florent, 15/12/2026).
  questionnaire: questionnaireJoint.optional(),
  // Le jeton du créneau gardé (blocage.ts), qu'il libère.
  blocage: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).optional(),
  // Le règlement choisi, pour une séance payante (Florent, 16/12/2026) : par carte, tout
  // de suite ; par virement, dès que possible ; en espèces, le jour de la séance — jamais
  // pour une séance à distance. Absent : rien n'est choisi, la séance attend un paiement.
  paiement: z.enum(MODES_DE_REGLEMENT).optional(),
  // L'adresse de facturation, exigée avec le virement (Florent, 18/12/2026) : Qonto ne facture
  // pas sans elle. La carte la demande sur sa page de paiement ; les espèces s'en passent.
  // Elle complète une fiche qui n'en a pas, jamais n'en remplace une.
  adresse: z.strictObject({
    adresse: z.string().max(LONGUEURS.adresse).regex(/\S/),
    code_postal: z.string().max(LONGUEURS.code_postal).regex(/^[A-Za-z0-9 -]{2,12}$/),
    ville: z.string().max(LONGUEURS.ville).regex(/\S/),
    pays: z.string().regex(/^[A-Z]{2}$/),
  }).optional(),
  provenance: z.strictObject({
    clic: z.strictObject({ type: z.string().max(20), id: z.string().max(200), date: dateSansHeure }).optional(),
    utm: z.record(z.string().max(30), z.string().max(200)).optional(),
  }).optional(),
  site_web: z.string().max(200).optional(),
});
export type Reservation = z.infer<typeof reservation>;

/**
 * La réussite : la référence — le jeton qui rattache un questionnaire à cette
 * séance —, le début et la fin. Re-sérialisée par la porte depuis ce schéma.
 */
export const reponseReserver = z.union([
  z.strictObject({
    ok: z.literal(true), reference, debut: dateAvecDecalage, fin: dateAvecDecalage,
    // Lot 9 du 13/12/2026 : un premier échange seulement — l'identifiant de la séance, pour la conversion.
    numeroDeCommande: z.string().regex(/^[A-Za-z0-9-]{1,64}$/).optional(),
    // Par carte (16/12/2026) : la page de paiement de cette séance, où le site mène tout de suite.
    paiement: z.strictObject({ mode: z.literal('carte'), url_paiement: z.url({ protocol: /^https$/ }).max(1000) }).optional(),
  }),
  refus,
]);
