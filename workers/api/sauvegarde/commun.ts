/**
 * La sauvegarde chiffrée de la base des clients (SPEC §14.13.2) — ce que
 * `sauvegarder.ts` et `restaurer.ts` partagent : la clé, le format, le dossier.
 *
 * Le chiffrement : AES-256-GCM, la clé dans un fichier de la VM
 * (`~/.luminose-sauvegarde-<cible>.cle`, droits 600, une par cible), jamais dans le dépôt ni dans
 * Cloudflare. Sans elle, une sauvegarde ne se lit pas : Florent en garde une
 * copie dans son gestionnaire de mots de passe. Le contenu est d'abord
 * compressé (gzip), puis chiffré.
 *
 * Format d'un fichier : `LUMSAUV1` (8 octets) | IV (12) | étiquette (16) | chiffré.
 *
 * Ces scripts tournent sur la VM (CLAUDE.md, « La machine qui construit »).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

const MAGIE = Buffer.from('LUMSAUV1');

export type CibleSauvegarde = 'recette' | 'production';
/**
 * Une clé par cible (30/11/2026) : celle de la recette, qui ne garde que des
 * données fictives, ne doit pas ouvrir les sauvegardes de la production.
 */
export const fichierCle = (cible: CibleSauvegarde) => join(homedir(), `.luminose-sauvegarde-${cible}.cle`);
/** La cible d'une sauvegarde, lue dans son nom : `luminose-clients-<cible>-AAAAMMJJ-HHMM…`. */
export const cibleDuFichier = (fichier: string): CibleSauvegarde => {
  const m = /luminose-clients-(recette|production)-\d{8}-\d{4}/.exec(fichier);
  if (!m) throw new Error('Le nom du fichier ne dit pas sa cible (luminose-clients-recette-… ou luminose-clients-production-…).');
  return m[1] as CibleSauvegarde;
};
/** Sous ~/Shared/Sites, le seul dossier que la VM partage avec le Mac (~/Sites) : hors de tout dépôt, et dans les sauvegardes du Mac. */
export const DOSSIER = process.env.LUMINOSE_SAUVEGARDES ?? join(homedir(), 'Shared', 'Sites', 'Sauvegardes', 'luminose-clients');
/** Ce que l'écran d'effacement annonce (§14.13.3) : une sauvegarde vit trente jours. */
export const JOURS_GARDES = 30;

/**
 * La clé, créée au premier usage. Elle n'est jamais affichée : seule son
 * empreinte l'est, pour reconnaître la bonne. Florent la copie lui-même
 * (`cat ~/.luminose-sauvegarde-production.cle`) dans son gestionnaire de mots de passe.
 */
export const lireCle = (cible: CibleSauvegarde, creerSiAbsente: boolean): Buffer => {
  const FICHIER_CLE = fichierCle(cible);
  if (!existsSync(FICHIER_CLE)) {
    if (!creerSiAbsente) throw new Error(`Aucune clé de sauvegarde (${FICHIER_CLE}). Sans elle, rien ne se déchiffre.`);
    writeFileSync(FICHIER_CLE, randomBytes(32).toString('base64') + '\n', { mode: 0o600 });
    chmodSync(FICHIER_CLE, 0o600);
    console.log(`Clé de sauvegarde de la ${cible} créée : ${FICHIER_CLE}. Copiez-la dans votre gestionnaire de mots de passe : sans elle, les sauvegardes sont illisibles.`);
  }
  const cle = Buffer.from(readFileSync(FICHIER_CLE, 'utf8').trim(), 'base64');
  if (cle.length !== 32) throw new Error(`${FICHIER_CLE} ne contient pas une clé de 32 octets en base64.`);
  return cle;
};

export const empreinteCle = (cle: Buffer) => createHash('sha256').update(cle).digest('hex').slice(0, 12);

export const chiffrer = (cle: Buffer, clair: Buffer): Buffer => {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cle, iv);
  const chiffre = Buffer.concat([c.update(gzipSync(clair)), c.final()]);
  return Buffer.concat([MAGIE, iv, c.getAuthTag(), chiffre]);
};

export const dechiffrer = (cle: Buffer, contenu: Buffer): Buffer => {
  if (!contenu.subarray(0, 8).equals(MAGIE)) throw new Error('Ce fichier n’est pas une sauvegarde chiffrée de Luminose.');
  const d = createDecipheriv('aes-256-gcm', cle, contenu.subarray(8, 20));
  d.setAuthTag(contenu.subarray(20, 36));
  try {
    return gunzipSync(Buffer.concat([d.update(contenu.subarray(36)), d.final()]));
  } catch {
    throw new Error('Déchiffrement refusé : ce n’est pas la bonne clé, ou le fichier a été altéré.');
  }
};

export const preparerDossier = () => { mkdirSync(DOSSIER, { recursive: true, mode: 0o700 }); return DOSSIER; };

/** Une valeur SQL littérale, pour rejouer une instruction hors du Worker. */
export const litteral = (v: unknown): string => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
};

/** `?1`, `?2`… remplacés par leurs valeurs : une instruction de `planEffacement`, en texte. */
export const enTexte = (i: { sql: string; params: unknown[] }) =>
  i.sql.replace(/\?(\d+)/g, (_, n) => litteral(i.params[Number(n) - 1])) + ';';
