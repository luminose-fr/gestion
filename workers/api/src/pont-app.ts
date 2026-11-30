/**
 * Le pont de connexion de l'app Mac (SPEC §17.2).
 *
 * L'app ne refait pas la connexion : elle ouvre la page de la console dans une
 * feuille de Safari (ASWebAuthenticationSession), où la clé d'accès répond
 * pour l'origine de la console, comme elle le fait déjà. Une fois la session
 * ouverte, la page demande ici un CODE, le rend à l'app par son adresse
 * `luminose-gestion://`, et l'app l'échange contre un jeton de session.
 *
 * Pourquoi un code et pas le jeton lui-même dans l'adresse : une adresse se
 * retrouve dans des historiques et des journaux. Le code ne vaut rien sans le
 * vérificateur que seule l'app connaît (PKCE : la page ne voit que son
 * empreinte, le « défi »), il vit deux minutes et ne sert qu'une fois.
 *
 * Il ne demande aucune table : il est signé, et son usage unique s'inscrit
 * dans `auth_revocations`, qui sait déjà oublier ce qui a expiré.
 */
import { createSessionToken, empreinteSession, expirationSession, getSessionSecret } from './auth';

const DUREE_CODE_MS = 2 * 60 * 1000;
// Le préfixe sépare les usages de la clé : un code n'est jamais un jeton de session, ni l'inverse.
const PREFIXE = 'pont-app:';
const encodeur = new TextEncoder();

const b64url = (o: Uint8Array) => btoa(String.fromCharCode(...o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64url = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4)), (c) => c.charCodeAt(0));

const cleDeSignature = (secret: string) =>
  crypto.subtle.importKey('raw', encodeur.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

/** L'empreinte d'un vérificateur, telle que l'app la calcule : SHA-256, en base64url. */
export const defiDe = async (verificateur: string) =>
  b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encodeur.encode(verificateur))));

type Secrets = { SESSION_SECRET?: string; AUTH_PASSWORD?: string };

/** Le code rendu à l'app : il porte le défi, son échéance, et ce que valait la session (`af`). */
export const emettreCode = async (env: Secrets, defi: string, deuxFacteurs: boolean, maintenant: number) => {
  const charge = b64url(encodeur.encode(JSON.stringify({ d: defi, e: maintenant + DUREE_CODE_MS, af: deuxFacteurs ? 1 : 0 })));
  const signature = await crypto.subtle.sign('HMAC', await cleDeSignature(getSessionSecret(env)), encodeur.encode(PREFIXE + charge));
  return `${charge}.${b64url(new Uint8Array(signature))}`;
};

export type Echange = { ok: true; jeton: string; expireLe: number; deuxFacteurs: boolean } | { ok: false };

/**
 * L'échange : signature, échéance, vérificateur, usage unique. Toute faute rend
 * le même refus, sans dire laquelle : celui qui essaie n'apprend rien.
 */
export const echangerCode = async (env: Secrets & { DB: D1Database }, code: string, verificateur: string, maintenant: number): Promise<Echange> => {
  const secret = getSessionSecret(env);
  const point = code.lastIndexOf('.');
  if (!secret || point <= 0) return { ok: false };
  const charge = code.slice(0, point);
  let valide = false;
  try {
    valide = await crypto.subtle.verify('HMAC', await cleDeSignature(secret), deB64url(code.slice(point + 1)), encodeur.encode(PREFIXE + charge));
  } catch { return { ok: false }; }
  if (!valide) return { ok: false };
  let lu: { d?: unknown; e?: unknown; af?: unknown };
  try { lu = JSON.parse(new TextDecoder().decode(deB64url(charge))); } catch { return { ok: false }; }
  if (typeof lu.e !== 'number' || lu.e <= maintenant || typeof lu.d !== 'string') return { ok: false };
  if (await defiDe(verificateur) !== lu.d) return { ok: false };

  // L'usage unique : l'empreinte du code entre dans les révocations ; si elle y était, c'est un rejeu.
  const empreinte = await empreinteSession(`${PREFIXE}${code}`);
  const pris = await env.DB.prepare('INSERT OR IGNORE INTO auth_revocations (token_hash, expires_at) VALUES (?, ?) RETURNING token_hash')
    .bind(empreinte, lu.e).first<{ token_hash: string }>();
  if (!pris) return { ok: false };

  const jeton = await createSessionToken(env, lu.af === 1);
  return { ok: true, jeton, expireLe: expirationSession(jeton), deuxFacteurs: lu.af === 1 };
};
