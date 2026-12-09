/**
 * La lettre d'information du site (SPEC §14.12, point 2 ; SPEC §14.5).
 *
 * L'inscription passait par le formulaire de Brevo, gardé par reCAPTCHA ; elle
 * passe désormais par la porte publique, qui a sa limite de fréquence et son
 * champ piège (`site_web`) : reCAPTCHA quitte le site, et avec lui une origine
 * de Google.
 */
import { z } from 'zod';
import { email, LONGUEURS } from './briques.ts';

/** `POST /v1/newsletter` : une adresse, et le champ piège. Rien d'autre. */
export const inscriptionNewsletter = z.strictObject({
  email,
  site_web: z.string().max(LONGUEURS.site_web).optional(),
});
export type InscriptionNewsletter = z.infer<typeof inscriptionNewsletter>;
