/**
 * Les appareils de Florent qui reçoivent ses alertes (SPEC §14.6.4, §14.6.9 ;
 * v3.19) : les notifications web, à la place de l'ancienne application d'alertes.
 *
 * Un appareil s'abonne depuis Réglages › Alertes ; son navigateur donne une
 * adresse chez le service de notifications de son fabricant (Apple, Google,
 * Mozilla, Microsoft) et deux clés. Gestion y dépose l'alerte lui-même :
 *
 *   - **chiffrée** pour cet appareil seul (RFC 8291, `aes128gcm`) — le service
 *     de notifications transporte, il ne lit pas ;
 *   - **signée** par la clé VAPID du Worker (RFC 8292) — le service sait que
 *     c'est bien l'émetteur auquel l'appareil s'est abonné.
 *
 * Rien qu'avec WebCrypto : aucune dépendance. L'adresse d'un appareil vaut un
 * droit d'envoi : elle n'est ni journalisée, ni rendue par une route.
 *
 * Ce qu'une notification dit : l'évènement, et un nom — jamais une réponse de
 * questionnaire ni un motif de consultation. Un écran verrouillé se lit.
 */
import type { Env } from '../env';
import { appeler, type Issue } from './remise';
import { settingKeyFor } from '../keys';
import { oublierReglages } from '../reglages';


/** Au-delà, le plus ancien abonnement s'efface : un appareil oublié ne doit pas garder les alertes. */
export const APPAREILS_MAX = 5;

/**
 * Les services de notifications connus. Une adresse ailleurs est refusée :
 * le Worker n'appelle pas une adresse quelconque parce qu'un navigateur l'a
 * écrite.
 */
const SERVICES = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export const adresseDeNotificationConnue = (adresse: string): boolean => {
  try {
    const u = new URL(adresse);
    return u.protocol === 'https:' && SERVICES.some((s) => s.test(u.hostname));
  } catch {
    return false;
  }
};

// ─── Les octets ──────────────────────────────────────────────────────────────

const enc = new TextEncoder();

export const versBase64Url = (octets: Uint8Array): string => {
  let s = '';
  for (const o of octets) s += String.fromCharCode(o);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const depuisBase64Url = (texte: string): Uint8Array => {
  const b = atob(texte.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((texte.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

const joindre = (...morceaux: Uint8Array[]): Uint8Array => {
  const tout = new Uint8Array(morceaux.reduce((n, m) => n + m.length, 0));
  let i = 0;
  for (const m of morceaux) { tout.set(m, i); i += m.length; }
  return tout;
};

const hmac = async (cle: Uint8Array, donnees: Uint8Array): Promise<Uint8Array> => {
  const k = await crypto.subtle.importKey('raw', cle, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, donnees));
};

// ─── VAPID (RFC 8292) ────────────────────────────────────────────────────────

export type ClesVapid = { publique: string; privee: string; sujet: string };

// La courbe P-256 (SEC 2) : de quoi tirer la clé publique de la privée.
const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const A = P - 3n;
const G: [bigint, bigint] = [
  0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n,
  0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n,
];
const mod = (x: bigint) => ((x % P) + P) % P;
const inverse = (x: bigint) => {
  // Fermat : x^(p-2) mod p.
  let r = 1n, b = mod(x), e = P - 2n;
  while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; }
  return r;
};
type Point = [bigint, bigint] | null;
const ajouter = (u: Point, v: Point): Point => {
  if (!u) return v;
  if (!v) return u;
  if (u[0] === v[0] && mod(u[1] + v[1]) === 0n) return null;
  const l = u[0] === v[0] && u[1] === v[1]
    ? mod((3n * u[0] * u[0] + A) * inverse(2n * u[1]))
    : mod((v[1] - u[1]) * inverse(v[0] - u[0]));
  const x = mod(l * l - u[0] - v[0]);
  return [x, mod(l * (u[0] - x) - u[1])];
};
const octets32 = (n: bigint) => Uint8Array.from({ length: 32 }, (_, i) => Number((n >> BigInt(8 * (31 - i))) & 0xffn));

const publiques = new Map<string, string>();
/**
 * La clé publique VAPID, tirée de la privée (le point d·G, non compressé) :
 * Florent ne pose qu'un secret (retours du 10/12/2026). Calculée une fois par
 * clé et par instance.
 */
export const publiqueVapid = (privee: string): string => {
  const connue = publiques.get(privee);
  if (connue) return connue;
  let d = 0n;
  for (const o of depuisBase64Url(privee)) d = (d << 8n) | BigInt(o);
  let r: Point = null, q: Point = G;
  while (d > 0n) { if (d & 1n) r = ajouter(r, q); q = ajouter(q, q); d >>= 1n; }
  if (!r) throw new Error('incident: vapid_invalide');
  const pub = new Uint8Array(65);
  pub[0] = 4; pub.set(octets32(r[0]), 1); pub.set(octets32(r[1]), 33);
  const t = versBase64Url(pub);
  publiques.set(privee, t);
  return t;
};

/** Le sujet du jeton VAPID : l'adresse de la console, que Apple et Google acceptent. */
export const SUJET_VAPID = 'https://gestion.luminose.fr';

/**
 * Les clés VAPID du Worker, ou `null` : sans elles, aucune notification ne
 * part — c'est un état « en attente », pas une panne. Un seul secret, la
 * privée (le scalaire `d`, 32 octets en base64url, ce que rend
 * `scripts/cles-vapid.mjs`) ; la publique s'en déduit.
 */
export const clesVapid = (env: Env): ClesVapid | null => {
  const privee = env.VAPID_CLE_PRIVEE?.trim();
  if (!privee || depuisBase64Url(privee).length !== 32) return null;
  return { publique: publiqueVapid(privee), privee, sujet: SUJET_VAPID };
};

/**
 * Les clés VAPID, créées par la console si elle n'en a pas encore (10/12/2026) :
 * Florent n'a rien à poser. La privée se range avec les autres clés
 * (`provider_key:vapid`, le sens unique : elle ne ressort jamais) ; deux
 * premiers appels simultanés gardent la même, celle écrite la première.
 */
export const assurerClesVapid = async (env: Env): Promise<ClesVapid> => {
  const deja = clesVapid(env);
  if (deja) return deja;
  const paire = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const { d } = await crypto.subtle.exportKey('jwk', paire.privateKey) as JsonWebKey;
  await env.DB.prepare('INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?1, ?2, ?3)')
    .bind(settingKeyFor('vapid'), d!, Date.now()).run();
  oublierReglages(env);
  const posee = await env.DB.prepare('SELECT value FROM app_settings WHERE key = ?1').bind(settingKeyFor('vapid')).first<{ value: string }>();
  const cles = clesVapid({ ...env, VAPID_CLE_PRIVEE: posee?.value ?? d! });
  if (!cles) throw new Error('incident: vapid_invalide');
  return cles;
};

/** La clé privée en JWK : WebCrypto veut aussi x et y, lus dans la publique. */
const clePriveeVapid = (c: ClesVapid) => {
  const pub = depuisBase64Url(c.publique);
  return crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256', d: c.privee, x: versBase64Url(pub.slice(1, 33)), y: versBase64Url(pub.slice(33, 65)), ext: true,
  }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
};

/**
 * Le jeton VAPID : un JWT ES256 pour l'origine du service, valable douze
 * heures. WebCrypto signe en r‖s (64 octets), ce que JWS attend.
 */
export const jetonVapid = async (c: ClesVapid, adresse: string, maintenant: number): Promise<string> => {
  const tete = versBase64Url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const charge = versBase64Url(enc.encode(JSON.stringify({
    aud: new URL(adresse).origin, exp: Math.floor(maintenant / 1000) + 12 * 3600, sub: c.sujet,
  })));
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await clePriveeVapid(c), enc.encode(`${tete}.${charge}`));
  return `${tete}.${charge}.${versBase64Url(new Uint8Array(signature))}`;
};

// ─── Le chiffrement (RFC 8291, aes128gcm) ───────────────────────────────────

/** Un abonnement, tel que le navigateur le donne : l'adresse, sa clé publique (p256dh), son secret (auth). */
export type Abonnement = { adresse: string; p256dh: string; auth: string };

/**
 * Chiffrer une charge pour un appareil. Une paire éphémère par message ; le
 * secret partagé (ECDH) et le secret d'authentification de l'appareil donnent
 * la clé et le nonce (HKDF-SHA-256) ; un seul enregistrement, sans remplissage.
 * Rend le corps complet : en-tête (sel, taille d'enregistrement, clé publique
 * éphémère) puis le chiffré.
 */
export const chiffrer = async (abonnement: Abonnement, charge: Uint8Array, sel = crypto.getRandomValues(new Uint8Array(16))): Promise<Uint8Array> => {
  const clientPub = depuisBase64Url(abonnement.p256dh);
  const auth = depuisBase64Url(abonnement.auth);
  const ephemere = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const serveurPub = new Uint8Array(await crypto.subtle.exportKey('raw', ephemere.publicKey) as ArrayBuffer);
  const clientCle = await crypto.subtle.importKey('raw', clientPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  // `public`, que les types de Workers écrivent `$public` : le moteur, lui, lit `public`.
  const ecdh = { name: 'ECDH', public: clientCle } as unknown as SubtleCryptoDeriveKeyAlgorithm;
  const partage = new Uint8Array(await crypto.subtle.deriveBits(ecdh, ephemere.privateKey, 256));

  // IKM = HKDF(auth, partage, "WebPush: info" ‖ 0 ‖ clé du client ‖ clé du serveur, 32)
  const prkCle = await hmac(auth, partage);
  const ikm = await hmac(prkCle, joindre(enc.encode('WebPush: info\0'), clientPub, serveurPub, new Uint8Array([1])));
  const prk = await hmac(sel, ikm);
  const cek = (await hmac(prk, joindre(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, joindre(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);

  const cle = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // Le délimiteur 0x02 : dernier (et seul) enregistrement.
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, cle, joindre(charge, new Uint8Array([2]))));
  const taille = new Uint8Array(4);
  new DataView(taille.buffer).setUint32(0, 4096);
  return joindre(sel, taille, new Uint8Array([serveurPub.length]), serveurPub, chiffre);
};

// ─── Déposer ─────────────────────────────────────────────────────────────────

/** Ce que le service worker de la console affiche : un titre, une phrase, l'adresse qu'ouvre un toucher. */
export type Notification = { titre: string; texte: string; lien: string };

/**
 * Déposer une notification chez le service d'un appareil. 201 : déposée.
 * 404 et 410 : l'abonnement n'existe plus — `perime`, l'appelant l'efface.
 */
export const deposer = async (c: ClesVapid, abonnement: Abonnement, n: Notification, maintenant: number): Promise<Issue | { issue: 'perime' }> => {
  const corps = await chiffrer(abonnement, enc.encode(JSON.stringify(n)));
  const jeton = await jetonVapid(c, abonnement.adresse, maintenant);
  const issue = await appeler('notification', abonnement.adresse, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jeton}, k=${c.publique}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(24 * 3600),
      Urgency: 'high',
    },
    body: corps,
  });
  if (issue.issue === 'refus' && /_(404|410)$/.test(issue.motif)) return { issue: 'perime' };
  return issue;
};

// ─── La table ────────────────────────────────────────────────────────────────

type Ligne = { id: string; adresse: string; p256dh: string; auth: string; nom: string; created_at: number };

/** Les appareils abonnés, sans leur adresse : ce que l'écran montre. */
export const listerAppareils = async (db: D1Database) =>
  ((await db.prepare('SELECT id, nom, created_at FROM appareils ORDER BY created_at').all()).results as { id: string; nom: string; created_at: number }[])
    .map((a) => ({ id: a.id, nom: a.nom, depuis: Number(a.created_at) }));

/** L'empreinte d'une adresse : ce que l'écran compare pour savoir si « cet appareil » est abonné. */
export const empreinteAdresse = async (adresse: string) =>
  versBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(adresse)))).slice(0, 22);

/**
 * Abonner un appareil. Une adresse déjà connue est mise à jour (le navigateur
 * a pu changer ses clés). Au-delà de `APPAREILS_MAX`, le plus ancien s'efface.
 * Trois instructions, en un lot.
 */
export const abonner = async (db: D1Database, a: Abonnement & { nom: string }, maintenant: number) => {
  const id = await empreinteAdresse(a.adresse);
  await db.batch([
    db.prepare(`
      INSERT INTO appareils (id, adresse, p256dh, auth, nom, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
      ON CONFLICT(id) DO UPDATE SET adresse = excluded.adresse, p256dh = excluded.p256dh, auth = excluded.auth, nom = excluded.nom, updated_at = excluded.updated_at`)
      .bind(id, a.adresse, a.p256dh, a.auth, a.nom, maintenant),
    db.prepare(`
      DELETE FROM appareils WHERE id IN (
        SELECT id FROM appareils ORDER BY created_at DESC, id LIMIT -1 OFFSET ?1)`).bind(APPAREILS_MAX),
  ]);
  return id;
};

export const desabonner = (db: D1Database, id: string) => db.prepare('DELETE FROM appareils WHERE id = ?1').bind(id).run();

/**
 * Déposer une notification sur tous les appareils (cinq au plus : cinq
 * appels). Un abonnement périmé s'efface. Rend le nombre d'appareils atteints,
 * et la pire issue des autres — pour que l'alerte sache si réessayer.
 */
export const notifierLesAppareils = async (db: D1Database, c: ClesVapid, n: Notification, maintenant: number, seulement?: string) => {
  const lignes = (await db.prepare(`SELECT id, adresse, p256dh, auth, nom, created_at FROM appareils WHERE ?1 IS NULL OR id = ?1 ORDER BY created_at LIMIT ${APPAREILS_MAX}`)
    .bind(seulement ?? null).all()).results as Ligne[];
  let atteints = 0;
  let passagere = false;
  const perimes: string[] = [];
  for (const l of lignes) {
    const issue = await deposer(c, l, n, maintenant);
    if (issue.issue === 'fait') atteints += 1;
    else if (issue.issue === 'perime') perimes.push(l.id);
    else if (issue.issue === 'passagere') passagere = true;
  }
  if (perimes.length) {
    await db.prepare('DELETE FROM appareils WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(perimes)).run();
  }
  return { abonnes: lignes.length, atteints, passagere, perimes: perimes.length };
};
