/**
 * Envoyer un questionnaire de santé (contrat §3.2).
 *
 * Le schéma dit ce qui est recevable ; il ne dit rien du rattachement — une
 * référence fausse ou échue est un texte bien formé, et le questionnaire est
 * enregistré quand même, « à rapprocher » (SPEC §14.6.1). Le champ piège
 * `site_web` est accepté par le schéma : c'est gestion qui refuse un envoi où
 * il est rempli, sans nommer de champ (`champPiegeRempli`).
 */
import { z } from 'zod';
import { LONGUEURS, cle, reference, identite, coordonnees, confiance } from './briques.ts';
import { refus } from './reponses.ts';

export const CONTEXTES = ['seance', 'decouverte', 'groupe', 'journee_externe'] as const;
export const VERSIONS = ['complet', 'suivi'] as const;

export const reponseQuestion = z.strictObject({
  cle: z.string().regex(new RegExp(`^[a-z0-9._-]{1,${LONGUEURS.reponse_cle}}$`)),
  libelle: z.string().min(1).max(LONGUEURS.reponse_libelle),
  reponse: z.string().max(LONGUEURS.reponse),
});

const champsDuQuestionnaire = z.strictObject({
  cle,
  contexte: z.enum(CONTEXTES),
  version: z.enum(VERSIONS),
  version_formulaire: z.string().regex(new RegExp(`^[A-Za-z0-9._-]{1,${LONGUEURS.version_formulaire}}$`)),
  // Le jeton du lien, tel que la page l'a lu après le `#` (contrat §2).
  reference: reference.optional(),
  // Une journée chez un organisateur : l'identifiant de l'évènement.
  evenement: z.string().regex(new RegExp(`^[A-Za-z0-9_-]{1,${LONGUEURS.evenement}}$`)).optional(),
  // Facultative avec une référence : gestion la lit sur la fiche de la séance (26/12/2026).
  identite: identite.optional(),
  coordonnees: coordonnees.optional(),
  confiance: confiance.optional(),
  reponses: z.array(reponseQuestion).max(LONGUEURS.reponses),
  informations: z.string().max(LONGUEURS.informations).optional(),
  declaration: z.literal(true),
  accord: z.strictObject({ accepte: z.literal(true), version: z.number().int().min(1).max(10_000) }),
  site_web: z.string().max(LONGUEURS.site_web).optional(),
});

export const questionnaire = champsDuQuestionnaire
  .superRefine((q, ctx) => {
    // Jamais les deux : une référence désigne une séance, un évènement une journée.
    if (q.reference !== undefined && q.evenement !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['evenement'], message: 'reference_et_evenement' });
    }
    if (q.identite === undefined && q.reference === undefined) {
      ctx.addIssue({ code: 'custom', path: ['identite'], message: 'identite_absente' });
    }
  });

export type Questionnaire = z.infer<typeof questionnaire>;
export type ReponseQuestion = z.infer<typeof reponseQuestion>;

/**
 * Le champ piège est-il rempli ? Lu sur l'envoi BRUT, avant toute validation :
 * un envoi qui le remplit est refusé `invalide` sans champs, quoi qu'il porte
 * par ailleurs — une personne dont le navigateur l'aurait rempli doit voir une
 * erreur, pas croire son envoi parti (SPEC §14.6.1).
 */
export const champPiegeRempli = (envoi: unknown): boolean => {
  if (typeof envoi !== 'object' || envoi === null) return false;
  const valeur = (envoi as Record<string, unknown>).site_web;
  return valeur !== undefined && valeur !== null && valeur !== '';
};

/**
 * Vérifier le lien d'un questionnaire à l'ouverture de la page (SPEC §14.5,
 * §14.6.1, point 1 — décision du 27/11/2026). Une lecture, pas une commande :
 * pas de clé. La réponse ne dit rien de la séance : `{ ok: true }`, ou le refus
 * `lien_invalide`.
 */
export const lienQuestionnaire = z.strictObject({ reference });
export type LienQuestionnaire = z.infer<typeof lienQuestionnaire>;

/**
 * L'état d'un lien de questionnaire (lot 8 du 13/12/2026, proposition à relire) :
 * `POST /v1/questionnaires/lien/etat`, le même envoi que la vérification — la
 * référence seule, jamais une identité. La réponse dit l'état, et, pour un lien
 * valable, ce que la fiche de la séance porte déjà — en oui ou non, jamais une
 * valeur (Florent, 26/12/2026 : ne pas redemander ce qu'on a) : ni nom, ni date,
 * ni type de séance.
 *
 *   - `valable`     : la page peut s'ouvrir ;
 *   - `deja_rempli` : la séance a déjà son questionnaire (un second envoi resterait possible, mis à part) ;
 *   - `revoque`     : la séance a été annulée, déplacée ou son lien renouvelé ;
 *   - `expire`      : l'échéance du lien est passée.
 *
 * Un lien qui n'a pas été signé par gestion (faux, abîmé, d'un autre usage) reste
 * `lien_invalide` : son état n'appartient à personne.
 */
export const ETATS_LIEN = ['valable', 'deja_rempli', 'revoque', 'expire'] as const;
export type EtatLien = (typeof ETATS_LIEN)[number];
export const connuDeLaFiche = z.strictObject({
  identite: z.boolean(), adresse: z.boolean(), deja_pratique: z.boolean(), profil: z.boolean(), confiance: z.boolean(),
});
export const reponseEtatLien = z.union([
  z.strictObject({ ok: z.literal(true), etat: z.enum(ETATS_LIEN), connu: connuDeLaFiche.optional() }),
  refus,
]);

/**
 * Le questionnaire JOINT à une réservation ou à une inscription (Florent,
 * 15/12/2026 : « le flux est déclenché quand l'inscription est complète »).
 * Le même envoi que `POST /v1/questionnaires`, sans ce que l'envoi qui le porte
 * dit déjà : ni référence ni évènement — gestion le rattache à la séance ou à
 * l'inscription qu'il crée dans le même lot —, ni champ piège. L'identité est
 * facultative : absente, c'est celle de la réservation. Sa `cle` reste la
 * sienne : elle est la mémoire de cet envoi-là.
 */
export const questionnaireJoint = champsDuQuestionnaire
  .omit({ reference: true, evenement: true, site_web: true });
export type QuestionnaireJoint = z.infer<typeof questionnaireJoint>;
