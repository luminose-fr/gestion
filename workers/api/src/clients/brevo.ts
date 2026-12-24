/**
 * Brevo, appelé par gestion lui-même (SPEC §14.6.9, v3.19) : les SMS, et
 * l'inscription à la lettre d'information — depuis le site, et pour chaque
 * nouvelle personne (`contacts.ts`). Rien d'autre ne passe par Brevo —
 * les e-mails partent par Gmail.
 *
 * La clé se pose dans Réglages → Connexions (`brevo`, sens unique) ; la
 * variable `BREVO_CLE` ne sert plus (pas de repli, 10/12/2026). Ni la clé, ni le numéro, ni le texte ne
 * sont journalisés : l'issue d'un appel (`remise.ts`) ne porte qu'un motif.
 */
import { segmentsSms } from '@luminose/pratique';
import type { Env } from '../env';
import { resolveApiKey } from '../keys';
import { appeler, type Issue } from './remise';

export const BREVO = 'https://api.brevo.com/v3';

/** La clé Brevo, posée dans la console. `null` : le canal attend. */
export const cleBrevo = (env: Env): Promise<string | null> => resolveApiKey(env, 'brevo');

const entetes = (cle: string) => ({ 'api-key': cle, 'content-type': 'application/json', accept: 'application/json' });

/**
 * Le délai d'un SMS, plus long que celui des autres services : Brevo a dépassé les dix
 * secondes le 24/12/2026, et un SMS sans réponse n'est jamais renvoyé. Il part du passage
 * planifié, que personne n'attend.
 */
const DELAI_SMS_MS = 30_000;
/** Les attentes avant de demander à Brevo ce qu'est devenu un SMS resté sans réponse. */
const VERIFICATIONS_MS = [3_000, 7_000];

/**
 * Un SMS transactionnel. Le numéro part sans « + » (ce que Brevo attend) ;
 * un texte hors de l'alphabet GSM part en Unicode — la console en a déjà
 * compté les segments (`segmentsSms`), Brevo ne doit pas remplacer ses accents.
 *
 * L'identifiant de l'ordre part en étiquette (`tag`). Sans réponse à temps, elle sert à
 * demander à Brevo s'il a pris ce SMS-là : trouvé, il est `fait`. Introuvable, on ne sait
 * toujours pas : l'issue reste inconnue, et rien n'est renvoyé.
 */
export const envoyerSms = async (
  cle: string, sms: { expediteur: string; telephone: string; texte: string; ordre: string }, verifications = VERIFICATIONS_MS,
): Promise<Issue> => {
  const recipient = sms.telephone.replace(/^\+/, '');
  const issue = await appeler('brevo', `${BREVO}/transactionalSMS/send`, {
    method: 'POST',
    headers: entetes(cle),
    body: JSON.stringify({
      sender: sms.expediteur,
      recipient,
      content: sms.texte,
      type: 'transactional',
      unicodeEnabled: segmentsSms(sms.texte).unicode,
      tag: sms.ordre,
    }),
  }, async (r) => String(((await r.json()) as { messageId?: unknown }).messageId ?? ''), DELAI_SMS_MS);
  if (issue.issue !== 'inconnue') return issue;
  for (const attente of verifications) {
    await new Promise((r) => { setTimeout(r, attente); });
    const trouve = await retrouverSms(cle, recipient, sms.ordre);
    if (trouve) return trouve;
  }
  return issue;
};

/** Les refus que Brevo peut noter après avoir pris un SMS : il ne partira pas. */
const SMS_REFUSES = new Set(['rejected', 'blocked', 'skipped', 'hardBounces']);

/** Ce que Brevo dit d'un SMS, par son étiquette ; `null` s'il ne le connaît pas, ou ne répond pas. */
const retrouverSms = async (cle: string, telephone: string, ordre: string): Promise<Issue | null> => {
  let evenements: { event?: string; tag?: string; messageId?: unknown }[] = [];
  const lu = await appeler('brevo', `${BREVO}/transactionalSMS/statistics/events?days=1&limit=100&phoneNumber=${encodeURIComponent(telephone)}`,
    { headers: entetes(cle) }, async (r) => { evenements = ((await r.json()) as { events?: typeof evenements }).events ?? []; return undefined; });
  if (lu.issue !== 'fait') return null;
  const siens = evenements.filter((e) => e.tag === ordre);
  if (!siens.length) return null;
  if (siens.some((e) => SMS_REFUSES.has(e.event ?? ''))) return { issue: 'refus', motif: 'refus_brevo_sms' };
  return { issue: 'fait', identifiant: String(siens[0].messageId ?? '') };
};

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
