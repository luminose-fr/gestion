/**
 * Stancer, en direct : le paiement d'une séance et celui d'un stage (SPEC
 * §14.6.6, v3.11 — demande de Florent du 02/12/2026 : « Stancer est moins
 * cher, et ça m'intéresse de tout regrouper »).
 *
 * Ce module ne connaît ni les bases ni les fiches : il reçoit un montant, un
 * libellé, une adresse de retour, et parle à l'API v2 de Stancer
 * (`/v2/payment_intents/`, `/v2/customers/`). Le montant vient toujours de
 * gestion — jamais du navigateur.
 *
 * **La clé secrète** se pose dans Réglages › Services › Stancer (`stancer`, sens
 * unique, §5.5) ; `STANCER_CLE` ne sert plus (pas de repli, 10/12/2026). Elle dit son mode :
 * `stest_` hors production et elle seule, `sprod_` en production et elle
 * seule — un paiement d'essai ne doit jamais passer pour un vrai.
 *
 * L'authentification est un « Basic » dont la clé est l'utilisateur, sans mot
 * de passe (documentation de Stancer). Rien de personnel dans les journaux :
 * une panne se dit par un code d'étape et un statut HTTP.
 */
import type { Env } from './env';
import { Refus } from './refus';

const API = 'https://api.stancer.com';
const DELAI_MS = 8_000;

export const MESSAGE_CLE_STANCER_ABSENTE =
  'La clé de Stancer n’est pas posée. Renseignez-la dans Réglages › Services › Stancer (clé secrète, stest_… en recette, sprod_… en production).';
/** Le mode de la clé contre celui de l'environnement, dans les mots de la passation 08. */
export const messageCleStancerMode = (production: boolean) => production
  ? 'En production, Gestion n’accepte qu’une clé réelle, qui commence par sprod_.'
  : 'En recette, Gestion n’accepte qu’une clé d’essai, qui commence par stest_.';
export const MESSAGE_CLE_STANCER_REFUSEE = 'Stancer refuse la clé posée. Vérifiez-la dans Réglages › Services › Stancer.';

export type ConnexionStancer = { autorisation: string; test: boolean };

/**
 * Stancer refuse ce qu'on lui envoie (400, 404, 422) : une donnée invalide — un
 * libellé trop long, un nom, une adresse —, pas une panne passagère. Réessayer
 * ne changerait rien : l'appelant dit à la page quoi faire et alerte Florent
 * (13/12/2026). Le statut et l'étape seulement, jamais le corps : il peut
 * reprendre ce qu'on a envoyé.
 */
export class StancerRefuse extends Error {
  constructor(readonly etape: string, readonly statut: number) {
    super(`incident: stancer_${etape}_refuse_${statut}`);
  }
}

/** Le mode d'une clé secrète, ou `null` si ce n'en est pas une (une clé publique `ptest_` ne sert à rien ici). */
export const modeDeLaCleStancer = (cle: string): 'test' | 'prod' | null => {
  const m = /^s(test|prod)_[A-Za-z0-9]+$/.exec(cle.trim());
  return m ? (m[1] as 'test' | 'prod') : null;
};

/** La connexion, ou le refus qui dit quoi poser. C'est `ENVIRONNEMENT` qui décide du mode attendu. */
export const connexionStancer = (env: Pick<Env, 'ENVIRONNEMENT'>, cle: string | null): ConnexionStancer => {
  if (!cle) throw new Refus(MESSAGE_CLE_STANCER_ABSENTE, 400);
  const mode = modeDeLaCleStancer(cle);
  const attendu = env.ENVIRONNEMENT === 'production' ? 'prod' : 'test';
  if (mode !== attendu) throw new Refus(messageCleStancerMode(attendu === 'prod'), 400);
  return { autorisation: `Basic ${btoa(`${cle.trim()}:`)}`, test: mode === 'test' };
};

type Etape = 'client' | 'creer' | 'lire';

const appeler = async (
  cx: ConnexionStancer, etape: Etape, methode: 'GET' | 'POST', chemin: string, corps?: unknown, idempotence?: string,
): Promise<Record<string, unknown>> => {
  const entetes: Record<string, string> = { Authorization: cx.autorisation, Accept: 'application/json' };
  if (corps !== undefined) entetes['Content-Type'] = 'application/json';
  if (idempotence) entetes['Idempotency-Key'] = idempotence;
  let reponse: Response;
  try {
    reponse = await fetch(`${API}${chemin}`, {
      method: methode, headers: entetes, body: corps === undefined ? undefined : JSON.stringify(corps),
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch {
    throw new Error(`incident: stancer_${etape}_injoignable`);
  }
  if (reponse.status === 401 || reponse.status === 403) throw new Refus(MESSAGE_CLE_STANCER_REFUSEE, 400);
  if (reponse.status === 400 || reponse.status === 404 || reponse.status === 422) {
    console.warn(`incident: stancer_${etape}_refuse_${reponse.status}`);
    throw new StancerRefuse(etape, reponse.status);
  }
  if (!reponse.ok) {
    console.error(`incident: stancer_${etape}_${reponse.status}`);
    throw new Error(`incident: stancer_${etape}`);
  }
  return (await reponse.json()) as Record<string, unknown>;
};

/** Ce que gestion retient d'un paiement Stancer : rien de la carte. */
export type PaiementStancer = { id: string; statut: string; montant: number; devise: string; url: string | null };

const lu = (pi: Record<string, unknown>): PaiementStancer => ({
  id: String(pi.id),
  statut: String(pi.status ?? '').toLowerCase(),
  montant: Number(pi.amount ?? 0),
  devise: String(pi.currency ?? 'eur').toUpperCase(),
  url: typeof pi.url === 'string' ? pi.url : null,
});

/**
 * Le client Stancer d'une personne : `stancer_id` s'il est connu, sinon un
 * nouveau. Rangé sur la fiche par l'appelant, en production seulement.
 */
export const creerClientStancer = async (cx: ConnexionStancer, p: { nom: string; email: string; reference: string }): Promise<string> => {
  const c = await appeler(cx, 'client', 'POST', '/v2/customers/', { name: p.nom, email: p.email, external_id: p.reference });
  if (typeof c.id !== 'string') throw new Error('incident: stancer_client_sans_id');
  return c.id;
};

/**
 * Crée un paiement : le montant, le libellé, la commande, l'adresse de
 * retour. La clé d'idempotence est celle de la tentative : rejouée dans les
 * 24 heures, la même demande rend le même paiement chez Stancer.
 */
export const creerPaiementStancer = async (
  cx: ConnexionStancer,
  p: { montantCentimes: number; description: string; commande: string; retour: string; client: string | null; idempotence: string },
): Promise<PaiementStancer> => {
  const pi = lu(await appeler(cx, 'creer', 'POST', '/v2/payment_intents/', {
    amount: p.montantCentimes,
    currency: 'eur',
    description: p.description,
    order_id: p.commande,
    return_url: p.retour,
    methods_allowed: ['card'],
    ...(p.client ? { customer: p.client } : {}),
  }, p.idempotence));
  if (!pi.id || !pi.url) throw new Error('incident: stancer_creer_sans_url');
  return pi;
};

export const lirePaiementStancer = async (cx: ConnexionStancer, id: string): Promise<PaiementStancer> =>
  lu(await appeler(cx, 'lire', 'GET', `/v2/payment_intents/${encodeURIComponent(id)}`));

/**
 * Les statuts d'un paiement Stancer que gestion lit comme abouti ou manqué.
 * Tout autre statut — en attente d'une carte, d'une authentification, en
 * cours — est « en cours ». La capture est automatique (`capture: true` par
 * défaut, constaté sur les paiements d'avant) : `authorized` y mène.
 */
export const STATUTS_REUSSIS = ['captured', 'authorized', 'to_capture', 'capture_sent'];
export const STATUTS_ECHOUES = ['canceled', 'refused', 'failed', 'expired', 'unpaid'];
export const etatDuStatut = (statut: string): 'reussi' | 'echoue' | 'en_cours' =>
  STATUTS_REUSSIS.includes(statut) ? 'reussi' : STATUTS_ECHOUES.includes(statut) ? 'echoue' : 'en_cours';
