/**
 * Stripe : le paiement d'une inscription à un stage (contrat §3.3, §5, §8.2 ;
 * SPEC §14.6.6).
 *
 * Gestion parle à Stripe lui-même, sans Make : le paiement se crée pendant que
 * la personne attend sa page. Ce module ne connaît ni les bases ni les fiches :
 * il reçoit un montant et des métadonnées, il parle à Stripe, il rend un état.
 * Le montant vient toujours de gestion — jamais du navigateur.
 *
 * **Deux secrets, posés dans Réglages → Clés des fournisseurs** (sens unique,
 * §5.5) : la clé secrète (`stripe`) et le secret de signature du webhook
 * (`stripe_webhook`). `STRIPE_CLE` et `STRIPE_WEBHOOK_SECRET` n'en sont que le
 * repli d'un `wrangler secret put`.
 *
 * **Hors production, une clé de test et elle seule** — et en production, une
 * clé réelle et elle seule : la clé dit son mode (`sk_test_`, `sk_live_`), et
 * un paiement d'essai ne doit jamais pouvoir passer pour un vrai, ni l'inverse.
 *
 * Rien de personnel dans les journaux : une panne se dit par un code d'étape
 * et un statut HTTP, jamais par le corps reçu.
 */
import type { Env } from './env';
import { Refus } from './refus';

const API = 'https://api.stripe.com/v1';
const DELAI_MS = 12_000;

export const MESSAGE_CLE_STRIPE_ABSENTE =
  'La clé de Stripe n’est pas posée. Renseignez-la dans Réglages → Connexions (clé secrète, sk_…).';
export const MESSAGE_CLE_STRIPE_MODE =
  'La clé de Stripe posée n’est pas du bon mode : une clé de test hors production, une clé réelle en production.';
export const MESSAGE_CLE_STRIPE_REFUSEE = 'Stripe refuse la clé posée. Vérifiez-la dans Réglages → Connexions.';

export type ConnexionStripe = { cle: string; test: boolean };

/** Le mode d'une clé secrète ou restreinte, ou `null` si ce n'en est pas une. */
export const modeDeLaCle = (cle: string): 'test' | 'live' | null => {
  const m = /^(?:sk|rk)_(test|live)_[A-Za-z0-9]+$/.exec(cle.trim());
  return m ? (m[1] as 'test' | 'live') : null;
};

/**
 * La connexion, ou le refus qui dit quoi poser. C'est `ENVIRONNEMENT` qui
 * décide du mode attendu, jamais la clé : une clé réelle posée en recette est
 * refusée avant tout appel.
 */
export const connexionStripe = (env: Pick<Env, 'ENVIRONNEMENT'>, cle: string | null): ConnexionStripe => {
  if (!cle) throw new Refus(MESSAGE_CLE_STRIPE_ABSENTE, 400);
  const mode = modeDeLaCle(cle);
  const attendu = env.ENVIRONNEMENT === 'production' ? 'live' : 'test';
  if (mode !== attendu) throw new Refus(MESSAGE_CLE_STRIPE_MODE, 400);
  return { cle: cle.trim(), test: mode === 'test' };
};

type Etape = 'creer' | 'lire' | 'modifier' | 'annuler';

/** Les paramètres de Stripe s'envoient en formulaire, objets aplatis en `a[b]`. */
export const enFormulaire = (valeurs: Record<string, unknown>, prefixe = ''): string[] =>
  Object.entries(valeurs).flatMap(([k, v]) => {
    const nom = prefixe ? `${prefixe}[${k}]` : k;
    if (v === undefined || v === null) return [];
    if (typeof v === 'object') return enFormulaire(v as Record<string, unknown>, nom);
    return [`${encodeURIComponent(nom)}=${encodeURIComponent(String(v))}`];
  });

const appeler = async (
  cx: ConnexionStripe, etape: Etape, methode: 'GET' | 'POST', chemin: string,
  corps?: Record<string, unknown>, idempotence?: string,
): Promise<Record<string, unknown>> => {
  const entetes: Record<string, string> = { Authorization: `Bearer ${cx.cle}`, 'Stripe-Version': '2024-06-20' };
  if (corps) entetes['Content-Type'] = 'application/x-www-form-urlencoded';
  if (idempotence) entetes['Idempotency-Key'] = idempotence;
  const reponse = await fetch(`${API}${chemin}`, {
    method: methode, headers: entetes, body: corps ? enFormulaire(corps).join('&') : undefined,
    signal: AbortSignal.timeout(DELAI_MS),
  });
  if (reponse.status === 401 || reponse.status === 403) throw new Refus(MESSAGE_CLE_STRIPE_REFUSEE, 400);
  if (!reponse.ok) {
    console.error(`incident: stripe_${etape}_${reponse.status}`);
    throw new Error(`incident: stripe_${etape}`);
  }
  return (await reponse.json()) as Record<string, unknown>;
};

/** Ce que gestion retient d'un PaymentIntent : rien de la carte, rien de la personne. */
export type PaiementStripe = {
  id: string;
  /** `requires_payment_method`, `requires_confirmation`, `requires_action`, `processing`, `succeeded`, `canceled`… */
  statut: string;
  montant: number;
  montantRecu: number;
  devise: string;
  test: boolean;
  /** Ce que la page passe à Stripe.js pour payer. Jamais rangé, jamais journalisé. */
  secretClient: string;
  metadata: Record<string, string>;
};

const lu = (pi: Record<string, unknown>): PaiementStripe => ({
  id: String(pi.id),
  statut: String(pi.status),
  montant: Number(pi.amount),
  montantRecu: Number(pi.amount_received ?? 0),
  devise: String(pi.currency ?? '').toUpperCase(),
  test: pi.livemode === false,
  secretClient: String(pi.client_secret ?? ''),
  metadata: (pi.metadata ?? {}) as Record<string, string>,
});

/**
 * Crée le paiement d'une inscription. La clé d'idempotence est celle de la
 * commande : rejouée, la même demande rend le même paiement chez Stripe.
 */
export const creerPaiementStripe = async (
  cx: ConnexionStripe,
  p: { montantCentimes: number; description: string; metadata: Record<string, string>; idempotence: string },
): Promise<PaiementStripe> => lu(await appeler(cx, 'creer', 'POST', '/payment_intents', {
  amount: p.montantCentimes,
  currency: 'eur',
  description: p.description,
  metadata: p.metadata,
  // La carte, et ce que Stripe propose de lui-même (Apple Pay, Google Pay) ; jamais de
  // moyen qui redirige ailleurs sans retour certain.
  automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
}, p.idempotence));

export const lirePaiementStripe = async (cx: ConnexionStripe, id: string): Promise<PaiementStripe> =>
  lu(await appeler(cx, 'lire', 'GET', `/payment_intents/${encodeURIComponent(id)}`));

/**
 * Annule un paiement qui n'a pas abouti : la place qu'il gardait est rendue, et
 * Stripe refusera désormais de le confirmer. Un paiement déjà abouti ou déjà
 * annulé ne s'annule pas : Stripe répond 400, et ce n'est pas une panne.
 */
export const annulerPaiementStripe = async (cx: ConnexionStripe, id: string): Promise<boolean> => {
  try {
    await appeler(cx, 'annuler', 'POST', `/payment_intents/${encodeURIComponent(id)}/cancel`, {});
    return true;
  } catch (e) {
    if (e instanceof Refus) throw e;
    return false;
  }
};

// ─── Le webhook ─────────────────────────────────────────────────────────────

/** Au-delà, une annonce est trop vieille pour être crue (Stripe en propose cinq minutes). */
export const TOLERANCE_S = 300;
const encodeur = new TextEncoder();

const hex = (octets: ArrayBuffer) => [...new Uint8Array(octets)].map((o) => o.toString(16).padStart(2, '0')).join('');

/** Deux chaînes de même longueur comparées sans s'arrêter à la première différence. */
const egales = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

/**
 * L'annonce est-elle de Stripe, et fraîche ? L'en-tête `Stripe-Signature`
 * porte `t=<secondes>` et une ou plusieurs `v1=<hmac>` : le HMAC-SHA-256, sous
 * le secret du webhook, de `<t>.<corps>` — le corps tel qu'il est arrivé, octet
 * pour octet. Vérifiée AVANT tout décodage.
 */
export const signatureStripeValide = async (
  secret: string, entete: string | null, corps: string, maintenantMs: number, toleranceS = TOLERANCE_S,
): Promise<boolean> => {
  if (!secret || !entete || entete.length > 2000) return false;
  const parties = entete.split(',').map((p) => p.trim().split('='));
  const t = parties.find(([k]) => k === 't')?.[1];
  const signatures = parties.filter(([k, v]) => k === 'v1' && v).map(([, v]) => v);
  if (!t || !/^\d{1,12}$/.test(t) || !signatures.length) return false;
  if (Math.abs(maintenantMs / 1000 - Number(t)) > toleranceS) return false;
  const cle = await crypto.subtle.importKey('raw', encodeur.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const attendue = hex(await crypto.subtle.sign('HMAC', cle, encodeur.encode(`${t}.${corps}`)));
  return signatures.some((s) => egales(s, attendue));
};

/** Pour les essais : la signature que Stripe poserait sur ce corps, à cet instant. */
export const signerCommeStripe = async (secret: string, corps: string, secondes: number): Promise<string> => {
  const cle = await crypto.subtle.importKey('raw', encodeur.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `t=${secondes},v1=${hex(await crypto.subtle.sign('HMAC', cle, encodeur.encode(`${secondes}.${corps}`)))}`;
};
