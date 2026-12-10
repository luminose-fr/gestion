/**
 * Brevo, appelé par gestion lui-même (SPEC §14.6.9, v3.19) : les SMS, et
 * l'inscription à la lettre d'information — depuis le site, et pour chaque
 * nouvelle personne (`contacts.ts`). Rien d'autre ne passe par Brevo —
 * les e-mails partent par Gmail.
 *
 * La clé se pose dans Réglages → Connexions (`brevo`, sens unique) ; la
 * variable `BREVO_CLE` reste un repli. Ni la clé, ni le numéro, ni le texte ne
 * sont journalisés : l'issue d'un appel (`remise.ts`) ne porte qu'un motif.
 */
import { segmentsSms } from '@luminose/pratique';
import type { Env } from '../env';
import { readEnvKey, resolveApiKey } from '../keys';
import { appeler, type Issue } from './remise';

export const BREVO = 'https://api.brevo.com/v3';

/** La clé Brevo : la base d'abord, l'environnement ensuite. `null` : le canal attend. */
export const cleBrevo = async (env: Env): Promise<string | null> =>
  env.DB ? resolveApiKey(env, 'brevo') : readEnvKey(env, 'brevo');

const entetes = (cle: string) => ({ 'api-key': cle, 'content-type': 'application/json', accept: 'application/json' });

/**
 * Un SMS transactionnel. Le numéro part sans « + » (ce que Brevo attend) ;
 * un texte hors de l'alphabet GSM part en Unicode — la console en a déjà
 * compté les segments (`segmentsSms`), Brevo ne doit pas remplacer ses accents.
 */
export const envoyerSms = (cle: string, sms: { expediteur: string; telephone: string; texte: string }): Promise<Issue> =>
  appeler('brevo', `${BREVO}/transactionalSMS/send`, {
    method: 'POST',
    headers: entetes(cle),
    body: JSON.stringify({
      sender: sms.expediteur,
      recipient: sms.telephone.replace(/^\+/, ''),
      content: sms.texte,
      type: 'transactional',
      unicodeEnabled: segmentsSms(sms.texte).unicode,
    }),
  }, async (r) => String(((await r.json()) as { messageId?: unknown }).messageId ?? ''));

/**
 * Inscrire une adresse à une liste, avec les attributs que posait l'ancien
 * scénario (`ABONNE_VIA_SITE_WEB`, `OPT_IN`). `updateEnabled` : une adresse déjà
 * connue de Brevo est mise à jour et ajoutée à la liste — ce n'est pas une
 * erreur pour la personne qui s'inscrit deux fois.
 */
export const inscrireContact = (
  cle: string,
  contact: { email: string; liste: number; attributs?: Record<string, string | boolean> },
): Promise<Issue> =>
  appeler('brevo', `${BREVO}/contacts`, {
    method: 'POST',
    headers: entetes(cle),
    body: JSON.stringify({
      email: contact.email,
      listIds: [contact.liste],
      updateEnabled: true,
      attributes: contact.attributs ?? { ABONNE_VIA_SITE_WEB: true, OPT_IN: true },
    }),
  });
