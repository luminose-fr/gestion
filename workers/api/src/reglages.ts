/**
 * Ce qui se règle dans la console, et non dans le code (règle de Florent du
 * 10/12/2026, CLAUDE.md « Code ou console ») : le `wrangler.toml` ne décrit
 * plus que l'installation — environnement, liaisons, routes, déclencheur —,
 * les secrets dont la console dépend pour s'ouvrir restent des secrets du
 * Worker, et TOUT LE RESTE se règle dans Réglages.
 *
 * Deux sortes, dans `app_settings` (la base éditoriale, toujours reliée) :
 *
 *   - les **réglages** (`reglage:<NOM>`) — des adresses, des numéros, des
 *     plafonds. Ils se lisent et s'écrivent depuis Réglages › Site et adresses ;
 *   - les **clés** (`provider_key:<id>`, `keys.ts`) — le sens unique : elles
 *     entrent, elles servent, elles ne ressortent jamais. Réglages › Connexions.
 *
 * Le code continue de lire `env.PAGE_ORACLE`, `env.GITHUB_TOKEN`… :
 * `avecReglages` pose, à l'entrée de chaque invocation, la valeur de la console
 * à la place de celle de l'environnement — qui ne compte plus. Une requête,
 * gardée trente secondes par instance ; une écriture de la console l'oublie
 * aussitôt.
 */
import type { Env } from './env';
import { settingKeyFor } from './keys';

export type FormeReglage = 'url' | 'texte' | 'email' | 'telephone' | 'nombre';

export type ReglageTexte = {
  nom: keyof Env & string;
  groupe: 'Pages du site' | 'Stages sur le site' | 'Factures' | 'Google Ads' | 'Recette' | 'Serveur MCP' | 'Quotas' | 'Alertes';
  libelle: string;
  aide: string;
  forme: FormeReglage;
  /** Vide, il a une valeur par défaut : l'écran ne demande pas de le saisir. */
  facultatif?: boolean;
  /** Ne sert qu'hors production : en production, l'écran ne le demande pas. */
  horsProduction?: boolean;
  /**
   * Le service dont il complète l'accès : l'écran le range dans Connexions, à
   * côté de la clé (Florent, 10/12/2026 — le compte Cloudflare à côté de son
   * jeton), et non dans Site et adresses.
   */
  connexion?: 'qonto' | 'github' | 'google_ads' | 'cloudflare' | 'google';
};

/** Les réglages lisibles, rangés par l'écran dans Réglages › Services et Réglages › Recette. */
export const REGLAGES_TEXTE: ReglageTexte[] = [
  { nom: 'ORIGINE_SITE', groupe: 'Pages du site', forme: 'url', libelle: 'Adresse du site',
    aide: 'Le début de tous les liens envoyés aux personnes : https://luminose.fr en production.' },
  { nom: 'SITE_BRANCHE', connexion: 'github', groupe: 'Stages sur le site', forme: 'texte', libelle: 'Branche du site',
    aide: 'La branche du dépôt du site où s’écrivent les stages. Vide, rien n’est écrit.' },
  { nom: 'SITE_DEPOT', connexion: 'github', facultatif: true, groupe: 'Stages sur le site', forme: 'texte', libelle: 'Dépôt du site',
    aide: 'propriétaire/nom. Vide : luminose-fr/luminose-fr.github.io.' },
  { nom: 'QONTO_IBAN', connexion: 'qonto', facultatif: true, groupe: 'Factures', forme: 'texte', libelle: 'IBAN des factures',
    aide: 'Le compte que portent les factures. Vide : le compte principal de Qonto.' },
  { nom: 'GOOGLE_ADS_CUSTOMER_ID', connexion: 'google_ads', groupe: 'Google Ads', forme: 'texte', libelle: 'Compte Google Ads',
    aide: 'Le numéro du compte qui reçoit les conversions (123-456-7890).' },
  { nom: 'GOOGLE_ADS_LOGIN_CUSTOMER_ID', connexion: 'google_ads', facultatif: true, groupe: 'Google Ads', forme: 'texte', libelle: 'Compte gestionnaire',
    aide: 'Seulement si l’accès passe par un compte administrateur. Sinon, vide.' },
  { nom: 'GOOGLE_ADS_CONVERSION_ACTION', connexion: 'google_ads', groupe: 'Google Ads', forme: 'texte', libelle: 'Action de conversion',
    aide: 'Le numéro de l’action « premier rendez-vous ».' },
  { nom: 'ALERTES_EMAIL', connexion: 'google', facultatif: true, groupe: 'Alertes', forme: 'email', libelle: 'Adresse qui reçoit vos alertes',
    aide: 'Les e-mails de Gestion pour vous. Vide : votre compte Google connecté en production, l’adresse du détournement en recette.' },
  { nom: 'DETOURNEMENT_EMAIL', horsProduction: true, groupe: 'Recette', forme: 'email', libelle: 'E-mails détournés vers',
    aide: 'Hors production, tout e-mail part à cette adresse. Vide, aucun ne part.' },
  { nom: 'DETOURNEMENT_SMS', horsProduction: true, groupe: 'Recette', forme: 'telephone', libelle: 'SMS détournés vers',
    aide: 'Hors production, tout SMS part à ce numéro (+33…). Vide, aucun ne part.' },
  { nom: 'MCP_IA_APPELS_MAX_JOUR', facultatif: true, groupe: 'Serveur MCP', forme: 'nombre', libelle: 'Appels aux modèles par jour',
    aide: 'Au-delà, le serveur MCP refuse. Vide : 100.' },
  { nom: 'MCP_IA_COUT_MAX_JOUR_USD', facultatif: true, groupe: 'Serveur MCP', forme: 'nombre', libelle: 'Dépense par jour (dollars)',
    aide: 'Au-delà, le serveur MCP refuse. Vide : 5.' },
  { nom: 'MCP_IA_TAILLE_MAX', facultatif: true, groupe: 'Serveur MCP', forme: 'nombre', libelle: 'Taille d’une demande (caractères)',
    aide: 'Pièces et consigne comprises. Vide : 200 000.' },
  { nom: 'CLOUDFLARE_ACCOUNT_ID', connexion: 'cloudflare', groupe: 'Quotas', forme: 'texte', libelle: 'Compte Cloudflare',
    aide: 'L’identifiant du compte (32 caractères, dans l’adresse du tableau de bord Cloudflare) dont la fiche Cloudflare, dans Réglages › Système et services, lit la consommation.' },
];

/** Les clés de Réglages › Services qui se posent par-dessus une variable du Worker. */
export const CLES_DU_WORKER: Record<string, keyof Env & string> = {
  github: 'GITHUB_TOKEN',
  google_ads_client_id: 'GOOGLE_ADS_CLIENT_ID',
  google_ads_client_secret: 'GOOGLE_ADS_CLIENT_SECRET',
  google_ads_refresh_token: 'GOOGLE_ADS_REFRESH_TOKEN',
  google_ads_developer_token: 'GOOGLE_ADS_DEVELOPER_TOKEN',
  qonto_staging: 'QONTO_JETON_STAGING',
  cloudflare: 'CLOUDFLARE_ANALYTICS_TOKEN',
  // Créée par la console elle-même, au premier appareil abonné (appareils.ts).
  vapid: 'VAPID_CLE_PRIVEE',
};

const PREFIXE = 'reglage:';
export const cleDeReglage = (nom: string) => `${PREFIXE}${nom}`;
export const reglageConnu = (nom: string) => REGLAGES_TEXTE.find((r) => r.nom === nom) ?? null;

const DUREE = 30_000;
const memoire = new WeakMap<D1Database, { lu: number; valeurs: Map<string, string> }>();

/** Une écriture de la console : l'instance relira au prochain appel. */
export const oublierReglages = (env: Pick<Env, 'DB'>) => { if (env.DB) memoire.delete(env.DB); };

const lire = async (db: D1Database): Promise<Map<string, string>> => {
  const vu = memoire.get(db);
  if (vu && Date.now() - vu.lu < DUREE) return vu.valeurs;
  const cles = Object.keys(CLES_DU_WORKER).map(settingKeyFor);
  const { results } = await db.prepare(`
    SELECT key, value FROM app_settings
    WHERE key LIKE '${PREFIXE}%' OR key IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(cles)).all<{ key: string; value: string | null }>();
  const valeurs = new Map<string, string>();
  for (const r of results ?? []) {
    const v = (r.value ?? '').trim();
    if (v) valeurs.set(r.key, v);
  }
  memoire.set(db, { lu: Date.now(), valeurs });
  return valeurs;
};

/**
 * L'environnement de l'invocation : chaque réglage et chaque clé de la console
 * vient de la console, et de nulle part ailleurs (Florent, 10/12/2026 : pas de
 * repli). Une variable ou un secret du même nom laissé sur le Worker est
 * ignoré ; une valeur absente de la console est absente, et l'écran invite à la
 * saisir. Si la lecture échoue, tout ce qu'elle porte est absent : les
 * fonctions qui en dépendent attendent, le reste continue.
 */
/**
 * Les pages du site où mènent les liens envoyés (Florent, 10/12/2026) : seul le
 * début de l'adresse change d'un environnement à l'autre, et c'est le seul qui
 * se règle (`ORIGINE_SITE`). Les chemins décrivent le site (branche
 * luminose-version-2027) : ils ne bougent que quand le site bouge, et alors ici.
 */
export const CHEMINS_DU_SITE = {
  /** Le questionnaire de santé d'une séance, ouvert seul depuis le lien reçu (`#r=`). */
  questionnaire: '/respiration-holotropique/questionnaire-sante.html',
  PAGE_PAIEMENT: '/payer-seance.html',
  /** Le paiement d'une inscription à un stage faite sans payer (`#paiement=`). */
  PAGE_INSCRIPTION: '/respiration-holotropique/inscription-etape-2.html',
  PAGE_CRENEAU: '/rendez-vous/avancer.html',
  PAGE_ORACLE: '/outils/oracle/commande.html',
} as const;

/** Une page du site, ou `undefined` tant que l'adresse du site n'est pas saisie. */
export const pageDuSite = (origine: string | undefined, chemin: string): string | undefined => {
  if (!origine?.trim()) return undefined;
  try { return new URL(chemin, origine.trim()).toString(); } catch { return undefined; }
};

export const avecReglages = async (env: Env): Promise<Env> => {
  if (!env?.DB) return env;
  let valeurs = new Map<string, string>();
  try {
    valeurs = await lire(env.DB);
  } catch {
    console.warn('incident: reglages_illisibles');
  }
  const regle: Record<string, unknown> = { ...env };
  for (const r of REGLAGES_TEXTE) regle[r.nom] = valeurs.get(cleDeReglage(r.nom));
  for (const [id, nom] of Object.entries(CLES_DU_WORKER)) regle[nom] = valeurs.get(settingKeyFor(id));
  for (const nom of ['PAGE_PAIEMENT', 'PAGE_INSCRIPTION', 'PAGE_CRENEAU', 'PAGE_ORACLE'] as const) {
    regle[nom] = pageDuSite(regle.ORIGINE_SITE as string | undefined, CHEMINS_DU_SITE[nom]);
  }
  return regle as unknown as Env;
};


/** Une valeur reçue de l'écran, à la forme de son réglage ; `null` si elle n'y est pas. */
export const valeurValide = (r: ReglageTexte, brute: string): string | null => {
  const v = brute.trim();
  if (!v || v.length > 300) return null;
  switch (r.forme) {
    case 'url':
      try {
        const u = new URL(v);
        return u.protocol === 'https:' || u.hostname === 'localhost' ? v : null;
      } catch { return null; }
    case 'email': return /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/.test(v) ? v : null;
    case 'telephone': return /^\+[1-9]\d{7,14}$/.test(v.replace(/\s/g, '')) ? v.replace(/\s/g, '') : null;
    case 'nombre': return /^\d+(\.\d+)?$/.test(v) ? v : null;
    default: return /[\r\n]/.test(v) ? null : v;
  }
};
