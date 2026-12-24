/**
 * Les e-mails par Gmail (SPEC §14.6.9 — v3.19, 09/12/2026).
 *
 * L'expéditeur est le compte Google que Florent a connecté dans Réglages →
 * Agenda Google : la même connexion OAuth, avec un droit de plus,
 * `gmail.send`. Rien n'est lu dans la boîte : envoyer, et rien d'autre.
 *
 * Gestion compose le message MIME lui-même (texte et HTML, UTF-8, quoted-printable)
 * et le remet par `users.messages.send`. Le nom d'expéditeur et l'adresse de
 * réponse sont deux champs de la mise en page ; vides, Gmail écrit sous le nom
 * du compte, sans adresse de réponse.
 *
 * Une connexion absente, expirée ou sans le droit d'envoyer n'est pas une
 * panne : c'est un état d'attente (`acces`), que Réglages montre — un refus
 * n'est pas une panne. Le destinataire et le texte ne sont jamais journalisés.
 */
import type { Env } from '../env';
import { typographier, typographierHtml } from '../typographie';
import { lireConfiguration, estRelie, jetonDAcces, PORTEE_GMAIL } from './agenda';
import { appeler, type Issue } from './remise';

const ENVOI = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

/** Pourquoi Gmail ne peut rien envoyer : l'écran le dit en clair. */
export type AttenteGmail = 'google_non_relie' | 'gmail_droit_absent';

export type Courriel = {
  a: { nom: string; email: string };
  objet: string;
  html: string;
  texte: string;
  /** Vide : Gmail écrit sous le nom du compte. */
  expediteurNom?: string;
  /** Vide : pas d'en-tête Reply-To. */
  repondreA?: string;
};

// ─── Le message MIME ────────────────────────────────────────────────────────

const encodeur = new TextEncoder();

const base64 = (octets: Uint8Array) => {
  let binaire = '';
  for (let i = 0; i < octets.length; i += 0x8000) binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(binaire);
};

/**
 * Un corps en quoted-printable, 76 signes par ligne au plus (RFC 2045, § 6.7).
 *
 * Pas en base64 (24/12/2026) : Mail sur iPhone a parfois montré la source d'un message
 * au lieu de le mettre en page, et une source en base64 est illisible. Ici, les mots
 * restent des mots, même si le client ne décode rien.
 */
export const quotedPrintable = (texte: string): string =>
  texte.split(/\r\n|\r|\n/).map((ligne) => {
    const signes = [...ligne];
    const sortie: string[] = [];
    let courant = '';
    signes.forEach((signe, i) => {
      const dernier = i === signes.length - 1;
      // Une espace en fin de ligne se perd en route : elle s'encode.
      const telQuel = /^[\x21-\x3C\x3E-\x7E]$/.test(signe) || (/^[ \t]$/.test(signe) && !dernier);
      const code = telQuel ? signe
        : [...encodeur.encode(signe)].map((o) => `=${o.toString(16).toUpperCase().padStart(2, '0')}`).join('');
      // 75 signes, et le « = » de coupure ; un caractère ne se coupe jamais en deux.
      if (courant.length + code.length > 75) { sortie.push(`${courant}=`); courant = ''; }
      courant += code;
    });
    sortie.push(courant);
    return sortie.join('\r\n');
  }).join('\r\n');

/** Rien de ce qui est réservé ou non ASCII : l'en-tête passe tel quel. */
const ASCII_SIMPLE = /^[\x20-\x7E]*$/;

/**
 * Un texte d'en-tête (RFC 2047) : tel quel s'il est en ASCII simple, sinon en
 * mots encodés `=?UTF-8?B?…?=` de 42 octets au plus — un mot encodé ne doit
 * pas dépasser 75 signes, et un caractère ne se coupe jamais en deux.
 */
export const enTete = (texte: string): string => {
  const propre = texte.replace(/[\r\n]+/g, ' ');
  if (ASCII_SIMPLE.test(propre)) return propre;
  const mots: string[] = [];
  let courant = '';
  for (const signe of propre) {
    if (encodeur.encode(courant + signe).length > 42) { mots.push(courant); courant = ''; }
    courant += signe;
  }
  if (courant) mots.push(courant);
  return mots.map((m) => `=?UTF-8?B?${base64(encodeur.encode(m))}?=`).join('\r\n ');
};

/** « Nom <adresse> », le nom encodé s'il le faut ; sans nom, l'adresse seule. */
const boite = (nom: string | undefined, email: string) => {
  const n = (nom ?? '').replace(/["\\<>\r\n]/g, '').trim();
  if (!n) return email;
  return ASCII_SIMPLE.test(n) ? `"${n}" <${email}>` : `${enTete(n)} <${email}>`;
};

/**
 * Le message MIME complet : `multipart/alternative`, le texte d'abord, le HTML
 * ensuite (le client prend la dernière partie qu'il sait lire). Pas de `From`
 * sans nom d'expéditeur : Gmail met alors le compte et son nom. Pur, sans
 * réseau : il se teste.
 */
export const composerMime = (courriel: Courriel, compte: string | null, frontiere = `luminose-${crypto.randomUUID()}`): string => {
  // La typographie française à l'envoi, et non dans les modèles (typographie.ts).
  const c = { ...courriel, objet: typographier(courriel.objet), texte: typographier(courriel.texte), html: typographierHtml(courriel.html) };
  const lignes = [
    ...(c.expediteurNom?.trim() && compte ? [`From: ${boite(c.expediteurNom, compte)}`] : []),
    `To: ${boite(c.a.nom, c.a.email)}`,
    ...(c.repondreA?.trim() ? [`Reply-To: ${c.repondreA.trim()}`] : []),
    `Subject: ${enTete(c.objet)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${frontiere}"`,
    '',
    `--${frontiere}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    quotedPrintable(c.texte),
    `--${frontiere}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    quotedPrintable(c.html),
    `--${frontiere}--`,
    '',
  ];
  return lignes.join('\r\n');
};

const base64url = (texte: string) => base64(encodeur.encode(texte)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// ─── L'envoi ────────────────────────────────────────────────────────────────

export type Gmail = {
  /** Le compte connecté : l'expéditeur, et le destinataire des alertes de Florent. */
  compte: string | null;
  envoyer: (c: Courriel) => Promise<Issue>;
};

/**
 * Gmail pour une invocation, ou la raison pour laquelle rien ne peut partir.
 * Le jeton d'accès est demandé une fois, au premier envoi. Requêtes : une
 * lecture d'`app_settings`.
 */
export const ouvrirGmail = async (env: Env): Promise<Gmail | AttenteGmail> => {
  const c = await lireConfiguration(env);
  if (!estRelie(c)) return 'google_non_relie';
  if (!c.portees.includes(PORTEE_GMAIL)) return 'gmail_droit_absent';
  let jeton: string | null = null;
  let echecJeton: Issue | null = null;
  return {
    compte: c.compte,
    envoyer: async (courriel) => {
      if (echecJeton) return echecJeton;
      if (!jeton) {
        try {
          jeton = await jetonDAcces(c);
        } catch (e) {
          // Une autorisation retirée ou expirée chez Google (400 invalid_grant, 401) : le
          // canal attend que Florent se reconnecte. Le reste : passager.
          const statut = Number(/renouvellement_(\d+)/.exec(e instanceof Error ? e.message : '')?.[1] ?? 0);
          echecJeton = statut === 400 || statut === 401 || statut === 403
            ? { issue: 'acces', motif: 'acces_google_expire' }
            : { issue: 'passagere', motif: statut ? `passagere_google_${statut}` : 'reseau_google' };
          return echecJeton;
        }
      }
      return appeler('gmail', ENVOI, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw: base64url(composerMime(courriel, c.compte)) }),
      }, async (r) => ((await r.json()) as { id?: string }).id);
    },
  };
};
