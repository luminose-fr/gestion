/**
 * Le second facteur à la connexion : les clés d'accès (SPEC §14.11, phase S4).
 *
 * Choix de Florent du 29/11/2026 : Touch ID plutôt qu'un code à six chiffres.
 * Deux chemins mènent à une session `af` (auth.ts), la seule qui ouvre les
 * données des clients :
 *  - la clé seule (Florent, 13/12/2026) : la clé est « découvrable », le
 *    navigateur la propose sans identifiant. Elle vaut déjà deux facteurs à
 *    elle seule — l'appareil qu'on tient, et Face ID / Touch ID ou son code ;
 *  - le mot de passe, puis la clé : le chemin d'avant, gardé tel quel.
 * Un défi ne sert qu'une fois et vit cinq minutes.
 *
 * La vérification cryptographique est celle de `@simplewebauthn/server` ; ce
 * module ne fait que ranger les clés publiques et les défis, et dire quelle
 * origine et quel identifiant de site (rpID) on attend.
 */
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type AuthenticatorTransport, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { Env } from './env';
import { originesAcceptees } from './environnement';
import { empreinteSession } from './auth';

const DUREE_DEFI_MS = 5 * 60 * 1000;

type Ligne = { id: string; cle_publique: string; compteur: number; transports: string | null; appareil: string | null; created_at: number; utilisee_le: number | null };

const versB64url = (o: Uint8Array) => btoa(String.fromCharCode(...o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const depuisB64url = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4)), (c) => c.charCodeAt(0));

/**
 * L'origine attendue, et le site (rpID) qui en découle. La console et son API
 * partagent l'origine (SPEC §1.2) ; en local, le front de Vite (:7860) appelle
 * le Worker (:8787) : on prend alors l'origine annoncée par le navigateur.
 */
export const siteAttendu = (env: Pick<Env, 'ENVIRONNEMENT'>, url: string, origine: string | undefined) => {
  const acceptees = originesAcceptees(env, url);
  const local = env.ENVIRONNEMENT === 'local' && origine && /^http:\/\/localhost:\d+$/.test(origine);
  const choisie = origine && (acceptees.includes(origine) || local) ? origine : acceptees[0];
  return { origine: choisie, rpID: new URL(choisie).hostname };
};

const lireCles = (db: D1Database) =>
  db.prepare('SELECT * FROM cles_acces ORDER BY created_at').all<Ligne>().then((r) => r.results);

export const nombreDeCles = async (db: D1Database) =>
  Number((await db.prepare('SELECT COUNT(*) AS n FROM cles_acces').first<{ n: number }>())?.n ?? 0);

const poserDefi = (db: D1Database, defi: string, sorte: 'inscription' | 'connexion', maintenant: number) => db.batch([
  db.prepare('DELETE FROM defis_cle WHERE expires_at <= ?').bind(maintenant),
  db.prepare('INSERT INTO defis_cle (defi, sorte, expires_at) VALUES (?, ?, ?)').bind(defi, sorte, maintenant + DUREE_DEFI_MS),
]);

/** Le défi que porte une réponse, tel que le navigateur l'a signé. */
const defiLu = (clientDataJSON: string): string | null => {
  try { return String(JSON.parse(new TextDecoder().decode(depuisB64url(clientDataJSON))).challenge ?? '') || null; } catch { return null; }
};

/** Le défi que porte une réponse, consommé s'il est valable : à usage unique. */
const consommerDefi = async (db: D1Database, clientDataJSON: string, sorte: 'inscription' | 'connexion', maintenant: number): Promise<string | null> => {
  const defi = defiLu(clientDataJSON);
  if (!defi) return null;
  const pris = await db.prepare('DELETE FROM defis_cle WHERE defi = ? AND sorte = ? AND expires_at > ? RETURNING defi')
    .bind(defi, sorte, maintenant).first<{ defi: string }>();
  return pris ? defi : null;
};

const transportsDe = (l: Ligne): AuthenticatorTransport[] | undefined => (l.transports ? JSON.parse(l.transports) : undefined);

// ─── Inscrire une clé ───────────────────────────────────────────────────────

export const optionsInscription = async (db: D1Database, site: { rpID: string }, environnement: string, maintenant: number) => {
  const existantes = await lireCles(db);
  const options = await generateRegistrationOptions({
    rpName: environnement === 'production' ? 'Luminose gestion' : `Luminose gestion (${environnement})`,
    rpID: site.rpID,
    userName: 'florent',
    userDisplayName: 'Florent',
    // Toujours le même utilisateur : une clé nouvelle sur le même appareil remplace l'ancienne dans le trousseau.
    userID: new Uint8Array(new TextEncoder().encode('luminose-gestion')),
    attestationType: 'none',
    excludeCredentials: existantes.map((l) => ({ id: l.id, transports: transportsDe(l) })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
  });
  await poserDefi(db, options.challenge, 'inscription', maintenant);
  return options;
};

export const inscrire = async (
  db: D1Database, site: { origine: string; rpID: string }, reponse: RegistrationResponseJSON, appareil: string | null, maintenant: number,
): Promise<boolean> => {
  const defi = await consommerDefi(db, reponse.response?.clientDataJSON ?? '', 'inscription', maintenant);
  if (!defi) return false;
  let verdict;
  try {
    verdict = await verifyRegistrationResponse({ response: reponse, expectedChallenge: defi, expectedOrigin: site.origine, expectedRPID: site.rpID, requireUserVerification: true });
  } catch { return false; }
  if (!verdict.verified || !verdict.registrationInfo) return false;
  const { credential } = verdict.registrationInfo;
  await db.prepare('INSERT INTO cles_acces (id, cle_publique, compteur, transports, appareil, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(credential.id, versB64url(credential.publicKey), credential.counter, credential.transports ? JSON.stringify(credential.transports) : null, appareil, maintenant).run();
  return true;
};

// ─── Se connecter ───────────────────────────────────────────────────────────

/**
 * Le défi de la clé seule est SIGNÉ, pas rangé : la page le demande sans être
 * connectée, et une route ouverte à tous qui écrirait en base à chaque appel
 * mangerait le quota d'écritures de D1. Il porte son échéance et la signature
 * du secret des sessions ; l'usage unique s'inscrit seulement après une
 * signature de clé juste (`auth_revocations`), donc par Florent seul.
 */
const PREFIXE_SEULE = 'cle-seule:';
const signature = async (secret: string, corps: Uint8Array) => {
  const cle = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const prefixe = new TextEncoder().encode(PREFIXE_SEULE);
  const message = new Uint8Array(prefixe.length + corps.length);
  message.set(prefixe); message.set(corps, prefixe.length);
  return new Uint8Array(await crypto.subtle.sign('HMAC', cle, message));
};

/** Seize octets au hasard, l'échéance (8 octets), puis la signature (32). */
const defiSigne = async (secret: string, maintenant: number) => {
  const corps = new Uint8Array(24);
  crypto.getRandomValues(corps.subarray(0, 16));
  new DataView(corps.buffer).setFloat64(16, maintenant + DUREE_DEFI_MS);
  const sig = await signature(secret, corps);
  const defi = new Uint8Array(56);
  defi.set(corps); defi.set(sig, 24);
  return defi;
};

/** L'échéance d'un défi signé et encore valable ; `null` sinon. */
const echeanceDefiSigne = async (secret: string, defi: string, maintenant: number): Promise<number | null> => {
  let octets: Uint8Array;
  try { octets = depuisB64url(defi); } catch { return null; }
  if (octets.length !== 56 || !secret) return null;
  const attendue = await signature(secret, octets.slice(0, 24));
  let ecart = 0;
  for (let i = 0; i < 32; i++) ecart |= attendue[i] ^ octets[24 + i];
  if (ecart) return null;
  const echeance = new DataView(octets.buffer, octets.byteOffset).getFloat64(16);
  return echeance > maintenant ? echeance : null;
};

/**
 * La clé seule : sans liste de clés, le navigateur propose celles qu'il connaît
 * pour ce site. `null` s'il n'y en a aucune — la page passe au mot de passe.
 */
export const optionsConnexionSeule = async (db: D1Database, secret: string, site: { rpID: string }, maintenant: number) => {
  if ((await nombreDeCles(db)) === 0) return null;
  return generateAuthenticationOptions({ rpID: site.rpID, challenge: await defiSigne(secret, maintenant), userVerification: 'required' });
};

/** Après un mot de passe juste seulement. */
export const optionsConnexion = async (db: D1Database, site: { rpID: string }, maintenant: number) => {
  const cles = await lireCles(db);
  const options = await generateAuthenticationOptions({
    rpID: site.rpID,
    allowCredentials: cles.map((l) => ({ id: l.id, transports: transportsDe(l) })),
    userVerification: 'required',
  });
  await poserDefi(db, options.challenge, 'connexion', maintenant);
  return options;
};

/** Les deux chemins finissent ici : le défi est soit signé (clé seule), soit rangé (après le mot de passe). */
export const verifierConnexion = async (
  db: D1Database, secret: string, site: { origine: string; rpID: string }, reponse: AuthenticationResponseJSON, maintenant: number,
): Promise<boolean> => {
  const lu = defiLu(reponse.response?.clientDataJSON ?? '');
  if (!lu) return false;
  const echeance = await echeanceDefiSigne(secret, lu, maintenant);
  const defi = echeance ? lu : await consommerDefi(db, reponse.response?.clientDataJSON ?? '', 'connexion', maintenant);
  if (!defi) return false;
  const ligne = await db.prepare('SELECT * FROM cles_acces WHERE id = ?').bind(String(reponse.id ?? '')).first<Ligne>();
  if (!ligne) return false;
  let verdict;
  try {
    verdict = await verifyAuthenticationResponse({
      response: reponse, expectedChallenge: defi, expectedOrigin: site.origine, expectedRPID: site.rpID, requireUserVerification: true,
      credential: { id: ligne.id, publicKey: depuisB64url(ligne.cle_publique), counter: ligne.compteur, transports: transportsDe(ligne) },
    });
  } catch { return false; }
  if (!verdict.verified) return false;
  if (echeance) {
    // L'usage unique du défi signé : s'il était déjà inscrit, c'est un rejeu.
    const pris = await db.prepare('INSERT OR IGNORE INTO auth_revocations (token_hash, expires_at) VALUES (?, ?) RETURNING token_hash')
      .bind(await empreinteSession(`${PREFIXE_SEULE}${defi}`), echeance).first<{ token_hash: string }>();
    if (!pris) return false;
  }
  await db.prepare('UPDATE cles_acces SET compteur = ?, utilisee_le = ? WHERE id = ?')
    .bind(verdict.authenticationInfo.newCounter, maintenant, ligne.id).run();
  return true;
};

// ─── Ce que l'écran en montre ───────────────────────────────────────────────

/** Sans la clé publique : de quoi reconnaître une clé, et la retirer (son identifiant n'est pas un secret). */
export const clesEnSortie = async (db: D1Database) => (await lireCles(db)).map((l) => ({
  id: l.id, appareil: l.appareil, creeeLe: l.created_at, utiliseeLe: l.utilisee_le,
}));

export const retirerCle = (db: D1Database, id: string) =>
  db.prepare('DELETE FROM cles_acces WHERE id = ?').bind(id).run().then((r) => (r.meta?.changes ?? 0) === 1);
