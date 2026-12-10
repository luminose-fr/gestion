/**
 * Clés des fournisseurs d'IA.
 *
 * Elles vivaient uniquement dans les secrets du Worker ; elles peuvent
 * désormais être posées depuis l'administration et sont alors stockées dans
 * `app_settings`, sous `provider_key:<adaptateur>`.
 *
 * L'invariant tient toujours : **une clé ne ressort jamais de ce Worker**.
 * Elle entre (PUT), elle sert (chat, test), elle s'efface (DELETE) — mais
 * aucune route ne la relit vers le client. L'administration n'en voit que
 * l'empreinte, quatre caractères : assez pour reconnaître laquelle est posée,
 * trop peu pour s'en servir.
 *
 * Le repli sur la variable d'environnement est conservé : un déploiement qui
 * pose ses secrets avec `wrangler secret put` continue de fonctionner sans que
 * personne ait à toucher à l'interface.
 */
import type { Env } from './env';

const PREFIX = 'provider_key:';

/** Modèle affecté à une action, dans la même table (`action_model:<ACTION>`). */
const ACTION_PREFIX = 'action_model:';

export const settingKeyForAction = (action: string) => `${ACTION_PREFIX}${action}`;
export const ACTION_PATTERN = `${ACTION_PREFIX}%`;

/** Modèle d'une famille (`famille_model:<famille>`), depuis le 03/11/2026 — même table. */
const FAMILLE_PREFIX = 'famille_model:';
export const settingKeyForFamille = (famille: string) => `${FAMILLE_PREFIX}${famille}`;

/** Tri et filtre retenus par une liste (`vue:<id>`), dans la même table. */
const VUE_PREFIX = 'vue:';

export const settingKeyForVue = (vue: string) => `${VUE_PREFIX}${vue}`;
export const VUE_PATTERN = `${VUE_PREFIX}%`;
export const vueFromSettingKey = (key: string) => key.slice(VUE_PREFIX.length);

/**
 * Où en est chaque surface vis-à-vis du corpus.
 *
 * Même table que les vues et les clés (`app_settings`) : c'est un réglage du
 * compte, pas une donnée métier. Une ligne par surface, sa valeur en JSON.
 */
const POSE_PREFIX = 'contexte_pose:';
export const settingKeyForPose = (surface: string) => `${POSE_PREFIX}${surface}`;
export const POSE_PATTERN = `${POSE_PREFIX}%`;
export const poseFromSettingKey = (key: string) => key.slice(POSE_PREFIX.length);

export const settingKeyFor = (providerId: string) => `${PREFIX}${providerId}`;

/** Les lignes de `app_settings` qui portent une clé — à ne jamais exporter (§9.4). */
export const KEY_PATTERN = `${PREFIX}%`;

/**
 * Les secrets du Worker qui portaient ces clés avant la console. Ils ne servent
 * plus (« code ou console », Florent, 10/12/2026 : pas de repli) : la liste ne
 * reste que pour la doublure des essais (test/setup-reglages.ts), où
 * l'environnement de test tient lieu de console.
 */
/**
 * Où se pose une clé, dans les mots de l'écran (passation 08, 10/12/2026) :
 * un message d'erreur nomme « Réglages › Services › [service] ».
 */
const NOMS_DES_SERVICES: Record<string, string> = {
  onemin: '1min.ai', openai: 'OpenAI', openrouter: 'OpenRouter', openrouter_gestion: 'OpenRouter',
  anthropic: 'Anthropic', github: 'GitHub', cloudflare: 'Cloudflare', stancer: 'Stancer',
  qonto: 'Qonto', qonto_staging: 'Qonto', brevo: 'Brevo',
};
export const ouSePose = (id: string) => `Réglages › Services › ${NOMS_DES_SERVICES[id] ?? id}`;

export const SECRETS_D_AVANT: Record<string, keyof Env> = {
  onemin: 'ONE_MIN_API_KEY',
  openai: 'OPENAI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  qonto: 'QONTO_CLE',
  stancer: 'STANCER_CLE',
  brevo: 'BREVO_CLE',
};

const clean = (value: unknown): string | null => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length > 0 ? text : null;
};

/** 1 requête. La clé posée en base, si elle existe. */
export const readStoredKey = async (env: Env, providerId: string): Promise<string | null> => {
  if (!env.DB) return null;
  const row = await env.DB
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .bind(settingKeyFor(providerId)).first();
  return clean(row?.value);
};

/** La clé posée dans la console, et nulle part ailleurs. 1 requête. */
export const resolveApiKey = async (env: Env, providerId: string): Promise<string | null> =>
  readStoredKey(env, providerId);

/**
 * Empreinte affichable d'une clé. Quatre caractères, jamais plus : on doit
 * pouvoir dire « c'est bien celle-là » sans pouvoir la rejouer.
 */
export const fingerprint = (key: string): string => `…${key.slice(-4)}`;
