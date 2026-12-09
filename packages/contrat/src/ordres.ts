/**
 * Les ordres (contrat §4 ; SPEC §14.6, §14.6.9) : ce que gestion doit faire
 * dehors, et les messages qu'il compose au départ pour les remettre lui-même
 * — Gmail, Brevo (v3.19, 09/12/2026). Aucun intermédiaire ne reçoit plus rien : ces schémas
 * décrivent ce que gestion vérifie avant d'appeler un service.
 */
import { z } from 'zod';
import { email } from './briques.ts';

/** Les sortes d'ordres, liste du contrat §4.1. La table `ordres` porte la même en CHECK. */
export const SORTES_ORDRE = [
  'message.email',
  'message.sms',
  'conversion.importer',
  'conversion.retirer',
  'contact.brevo',
  'client.comptabilite',
  'paiement.stancer.creer',
  'paiement.stancer.verifier',
  'facture.qonto.creer',
  'notification.florent',
] as const;
export type SorteOrdre = (typeof SORTES_ORDRE)[number];

/** Un code court, jamais un texte libre : il se range et se journalise sans risque. */
export const code = z.string().regex(/^[a-z0-9_.-]{1,64}$/);

/** Un e-mail composé, tel que gestion le remet à Gmail (contrat §4.1, SPEC §14.6.9). */
export const messageEmail = z.strictObject({
  ordre: z.string().min(1).max(64),
  type: z.literal('message.email'),
  destinataire: z.strictObject({ nom: z.string().max(170), email }),
  objet: z.string().min(1).max(300),
  html: z.string().max(100_000),
  texte: z.string().max(100_000),
  pieces: z
    .array(z.strictObject({ nom: z.string().min(1).max(120), type: z.string().min(1).max(120), contenu: z.string().max(500_000) }))
    .max(5),
});
export type MessageEmail = z.infer<typeof messageEmail>;

/**
 * Un SMS composé, tel que gestion le remet à Brevo (contrat §4.1, SPEC §14.6.3,
 * §14.6.9). Le numéro est déjà au format international (`+33…`). L'expéditeur
 * est un réglage de la mise en page, pas une donnée de l'ordre.
 */
export const messageSms = z.strictObject({
  ordre: z.string().min(1).max(64),
  type: z.literal('message.sms'),
  destinataire: z.strictObject({ nom: z.string().max(170), telephone: z.string().regex(/^\+[1-9]\d{7,14}$/) }),
  // Quatre SMS au plus : au-delà, ce n'est plus un rappel.
  texte: z.string().min(1).max(612),
});
export type MessageSms = z.infer<typeof messageSms>;
