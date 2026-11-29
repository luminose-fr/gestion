/**
 * Le second facteur à la connexion : les clés d'accès (SPEC §14.11, phase S4).
 *
 * Choix de Florent du 29/11/2026 : Touch ID plutôt qu'un code à six chiffres.
 * La connexion se fait en deux temps : le mot de passe, puis la clé. Le défi
 * de la clé n'est créé qu'après un mot de passe juste ; il ne sert qu'une fois
 * et vit cinq minutes. Une session ouverte ainsi porte `af` (auth.ts), et elle
 * seule ouvre les données des clients.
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

/** Le défi que porte une réponse, consommé s'il est valable : à usage unique. */
const consommerDefi = async (db: D1Database, clientDataJSON: string, sorte: 'inscription' | 'connexion', maintenant: number): Promise<string | null> => {
  let defi: string;
  try { defi = String(JSON.parse(new TextDecoder().decode(depuisB64url(clientDataJSON))).challenge ?? ''); } catch { return null; }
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

export const verifierConnexion = async (
  db: D1Database, site: { origine: string; rpID: string }, reponse: AuthenticationResponseJSON, maintenant: number,
): Promise<boolean> => {
  const defi = await consommerDefi(db, reponse.response?.clientDataJSON ?? '', 'connexion', maintenant);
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
