/**
 * Les services que gestion appelle lui-même (SPEC §14.6.9) — Google, Gmail,
 * Brevo, le service de notifications —, simulés : aucun appel réseau. Chaque
 * appel est gardé, et un e-mail remis à Gmail est relu (MIME décodé) dans la
 * forme d'un message composé, pour que les tests disent ce qui est parti.
 */
import { vi } from 'vitest';
import { TestD1, MIGRATIONS } from './d1';
import {
  CLE_CLIENT_ID, CLE_CLIENT_SECRET, CLE_RENOUVELLEMENT, CLE_COMPTE, CLE_PORTEES, PORTEE_GMAIL,
} from '../../src/clients/agenda';

export const COMPTE_GOOGLE = 'compte.connecte@example.org';

/**
 * Relie Google à cet environnement, avec ou sans le droit d'envoyer par Gmail.
 * Pose une base éditoriale si l'environnement n'en a pas : c'est elle qui
 * garde la connexion (`app_settings`).
 */
export const relierGoogle = (env: any, options: { gmail?: boolean } = {}) => {
  if (!env.DB) env.DB = new TestD1(MIGRATIONS) as unknown as D1Database;
  const base = env.DB as TestD1;
  const poser = (k: string, v: string) =>
    base.query('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, 0) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v);
  poser(CLE_CLIENT_ID, 'client-id-de-test.apps.googleusercontent.com');
  poser(CLE_CLIENT_SECRET, 'secret-client-de-test');
  poser(CLE_RENOUVELLEMENT, 'jeton-de-renouvellement-de-test');
  poser(CLE_COMPTE, COMPTE_GOOGLE);
  poser(CLE_PORTEES, ['https://www.googleapis.com/auth/calendar.events', ...(options.gmail === false ? [] : [PORTEE_GMAIL])].join(' '));
  return env;
};

/** Un en-tête MIME décodé (RFC 2047, base64 seulement : c'est ce que gestion écrit). */
const decoderEnTete = (v: string) =>
  v.replace(/\r\n /g, '').replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_m, b64: string) =>
    new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));

const deBase64 = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s+/g, '')), (c) => c.charCodeAt(0)));

/** Un corps en quoted-printable, relu. */
const deQuotedPrintable = (t: string) => new TextDecoder().decode(Uint8Array.from(
  t.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16))),
  (c) => c.charCodeAt(0),
));

/** « Nom <adresse> » → { nom, email }. */
const lireBoite = (v: string) => {
  const m = /^(?:"?([^"<]*?)"?\s*)?<([^>]+)>$/.exec(v.trim());
  return m ? { nom: (m[1] ?? '').trim(), email: m[2] } : { nom: '', email: v.trim() };
};

export type EmailRemis = {
  destinataire: { nom: string; email: string };
  objet: string;
  html: string;
  texte: string;
  de: string | null;
  repondreA: string | null;
  mime: string;
};

/** Le message MIME d'un appel à Gmail, relu. */
export const lireMime = (raw: string): EmailRemis => {
  const mime = deBase64(raw.replace(/-/g, '+').replace(/_/g, '/'));
  const [tete] = mime.split('\r\n\r\n');
  const entetes = Object.fromEntries(tete.replace(/\r\n /g, ' ').split('\r\n').map((l) => {
    const i = l.indexOf(':');
    return [l.slice(0, i).toLowerCase(), l.slice(i + 1).trim()];
  }));
  const frontiere = /boundary="([^"]+)"/.exec(entetes['content-type'])![1];
  const parties = mime.split(`--${frontiere}`).slice(1, -1).map((p) => {
    const [e, ...c] = p.replace(/^\r\n/, '').split('\r\n\r\n');
    return { type: /text\/(plain|html)/.exec(e)![1], contenu: deQuotedPrintable(c.join('\r\n\r\n').replace(/\r\n$/, '')).replace(/\r\n/g, '\n') };
  });
  // Les espaces insécables de la typographie française (posées à l'envoi, typographie.ts,
  // vérifiées par typographie.test.ts) sont relues en espaces ordinaires : les essais
  // des messages portent sur leurs mots, pas sur leurs espaces. `mime` reste tel quel.
  const espaces = (t: string) => t.replace(/[\u00A0\u202F]/g, ' ');
  return {
    destinataire: lireBoite(decoderEnTete(String(entetes.to).replace(/ (?==\?UTF)/g, ''))),
    objet: espaces(decoderEnTete(String(entetes.subject).replace(/ (?==\?UTF)/g, ''))),
    texte: espaces(parties.find((p) => p.type === 'plain')!.contenu),
    html: espaces(parties.find((p) => p.type === 'html')!.contenu),
    de: entetes.from ? decoderEnTete(entetes.from) : null,
    repondreA: entetes['reply-to'] ?? null,
    mime,
  };
};

export type Appel = { url: string; init: RequestInit; corps: any };

/**
 * Remplace `fetch`. `reponses` choisit, par un morceau d'adresse, la réponse
 * d'un service (un statut, ou une fonction) ; sans réponse choisie, chaque
 * service accepte. Rend les appels gardés et des lecteurs par service.
 */
export const simulerServices = (reponses: Record<string, number | ((a: Appel) => Response | Promise<Response>)> = {}) => {
  const appels: Appel[] = [];
  let compteur = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    const u = String(url);
    let corps: any = init.body;
    if (typeof corps === 'string') { try { corps = JSON.parse(corps); } catch { /* formulaire ou texte */ } }
    if (corps instanceof URLSearchParams) corps = Object.fromEntries(corps);
    const appel = { url: u, init, corps };
    appels.push(appel);
    for (const [morceau, r] of Object.entries(reponses)) {
      if (!u.includes(morceau)) continue;
      return typeof r === 'number' ? new Response(JSON.stringify({ error: 'essai' }), { status: r }) : r(appel);
    }
    if (u.startsWith('https://oauth2.googleapis.com/token')) return Response.json({ access_token: 'acces-de-test', expires_in: 3600 });
    // L'agenda libre partout : la réservation lit les plages occupées.
    if (u.includes('www.googleapis.com/calendar/v3/freeBusy')) {
      return Response.json({ calendars: Object.fromEntries(((corps?.items ?? []) as { id: string }[]).map((i) => [i.id, { busy: [] }])) });
    }
    if (u.includes('www.googleapis.com/calendar')) return Response.json({ id: `evenement-${++compteur}`, status: 'confirmed', etag: '"1"' });
    if (u.includes('gmail.googleapis.com')) return Response.json({ id: `gmail-${++compteur}`, threadId: 't' });
    if (u.includes('api.brevo.com/v3/transactionalSMS')) return Response.json({ messageId: ++compteur }, { status: 201 });
    if (u.includes('api.brevo.com/v3/contacts')) return Response.json({ id: ++compteur }, { status: 201 });
    return new Response('Accepted', { status: 200 });
  }));
  return {
    appels,
    /** Les e-mails remis à Gmail, relus. */
    emails: () => appels.filter((a) => a.url.includes('gmail.googleapis.com')).map((a) => lireMime(a.corps.raw)),
    /**
     * Les messages partis, dans l'ordre : les e-mails relus de Gmail
     * (`type: 'message.email'`), les SMS tels que le canal SMS les a remis.
     */
    messages: (): any[] => appels.flatMap((a) => {
      if (a.url.includes('gmail.googleapis.com')) return [{ type: 'message.email', ...lireMime(a.corps.raw) }];
      if (a.url.includes('api.brevo.com/v3/transactionalSMS')) {
        return [{ type: 'message.sms', destinataire: { telephone: `+${a.corps.recipient}` }, texte: a.corps.content, expediteur: a.corps.sender }];
      }
      if (a.corps && typeof a.corps === 'object' && a.corps.type === 'message.sms') return [a.corps];
      return [];
    }),
    /** Les appels à un service, par un morceau de son adresse. */
    vers: (morceau: string) => appels.filter((a) => a.url.includes(morceau)),
  };
};

export const CLE_BREVO = 'cle-brevo-de-test-0123';

/**
 * Brevo prêt pour les SMS : la clé (en repli d'environnement) et un nom
 * d'expéditeur dans la mise en page. `base` : celle des clients. La mise en
 * page reprend les réglages déjà posés, s'il y en a.
 */
export const brancherBrevo = (env: any, base: { query: (sql: string, ...p: unknown[]) => any[] }, expediteur = 'Luminose') => {
  env.BREVO_CLE = CLE_BREVO;
  const lue = base.query("SELECT corps, version FROM messages_modeles WHERE cle = 'mise_en_page' AND canal = 'email' AND cible = 'commun' ORDER BY version DESC LIMIT 1")[0];
  const corps = { ...(lue ? JSON.parse(lue.corps) : {}), smsExpediteur: expediteur };
  base.query(`INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
    VALUES (?, 'mise_en_page', 'email', 'commun', ?, NULL, ?, 0, 0)`, `mep-${crypto.randomUUID()}`, (lue?.version ?? 0) + 1, JSON.stringify(corps));
  return env;
};

// ─── Les notifications web : un appareil simulé ─────────────────────────────

const b64u = (o: Uint8Array) => Buffer.from(o).toString('base64url');
const deB64u = (t: string) => new Uint8Array(Buffer.from(t, 'base64url'));

/** Une paire VAPID pour l'environnement de test. `VAPID_CLE_PUBLIQUE` : l'attendu, que gestion doit retrouver seule. */
export const clesVapidDeTest = async () => {
  const paire = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const publique = new Uint8Array(await crypto.subtle.exportKey('raw', paire.publicKey) as ArrayBuffer);
  const { d } = await crypto.subtle.exportKey('jwk', paire.privateKey) as JsonWebKey;
  return { VAPID_CLE_PUBLIQUE: b64u(publique), VAPID_CLE_PRIVEE: d!, cle: paire.publicKey };
};

/**
 * Un appareil, comme un navigateur l'abonne : son adresse chez Apple, sa clé
 * (p256dh) et son secret (auth). `lire` déchiffre ce qu'on lui a déposé
 * (RFC 8291) — la preuve que seul cet appareil peut le lire.
 */
export const appareilDeTest = async (n = 1) => {
  const paire = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const p256dh = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', paire.publicKey) as ArrayBuffer));
  const auth = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const adresse = `https://web.push.apple.com/appareil-de-test-${n}`;
  const hmac = async (cle: Uint8Array, d: Uint8Array) =>
    new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', cle, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), d));
  const cat = (...m: Uint8Array[]) => Uint8Array.from(m.flatMap((x) => [...x]));
  const t = (s: string) => new TextEncoder().encode(s);
  const lire = async (corps: Uint8Array) => {
    const sel = corps.slice(0, 16);
    const longueur = corps[20];
    const serveur = corps.slice(21, 21 + longueur);
    const chiffre = corps.slice(21 + longueur);
    const cleServeur = await crypto.subtle.importKey('raw', serveur, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const partage = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: cleServeur } as any, paire.privateKey, 256));
    const ikm = await hmac(await hmac(deB64u(auth), partage), cat(t('WebPush: info\0'), deB64u(p256dh), serveur, new Uint8Array([1])));
    const prk = await hmac(sel, ikm);
    const cek = (await hmac(prk, cat(t('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
    const nonce = (await hmac(prk, cat(t('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
    const clair = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce },
      await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), chiffre));
    if (clair[clair.length - 1] !== 2) throw new Error('délimiteur absent');
    return JSON.parse(new TextDecoder().decode(clair.slice(0, -1)));
  };
  return { adresse, p256dh, auth, lire };
};
