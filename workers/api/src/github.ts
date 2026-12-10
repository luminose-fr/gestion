/**
 * L'accès au dépôt, depuis le Worker.
 *
 * POURQUOI CE MODULE EXISTE — et pourquoi il ne casse pas l'invariant.
 *
 * Le corpus est une constante du bundle : l'application ne peut PAS écrire ce
 * qu'elle sert, et c'est une propriété, pas une discipline. Ce module ne
 * touche pas à ça. Il écrit dans **Git**, qui reste la copie unique et
 * modifiable — versionnée, avec son historique. L'application devient un
 * client de Git, pas un second entrepôt. « Deux copies modifiables » resterait
 * le problème ; une copie modifiable et un instantané servi n'en est pas un.
 *
 * Conséquence pratique, et elle compte : ce qu'on donne à éditer se lit ICI,
 * pas dans le bundle. Le bundle est la photo du dernier déploiement ; éditer
 * la photo, c'est écraser sans le voir tout commit intervenu depuis.
 *
 * LE JETON est facultatif. Absent, tout ce qui LIT le corpus continue de
 * fonctionner à l'identique — c'est la règle : une fonctionnalité en plus ne
 * doit jamais pouvoir emporter celles d'avant.
 */
import { Refus } from './refus';
import type { Env } from './env';

const DEPOT = { proprietaire: 'luminose-fr', nom: 'gestion' };
const BRANCHE = 'main';
const RACINE = 'packages/corpus/content';
const WORKFLOW = 'deploiement.yml';

/** GitHub refuse les appels sans User-Agent — et l'erreur ne le dit pas. */
const UA = 'gestion-luminose-worker';

const API = `https://api.github.com/repos/${DEPOT.proprietaire}/${DEPOT.nom}`;

export const cheminFichier = (chemin: string) => `${RACINE}/${chemin}.md`;

export const lienEdition = (chemin: string) =>
  `https://github.com/${DEPOT.proprietaire}/${DEPOT.nom}/edit/${BRANCHE}/${cheminFichier(chemin)}`;

/** Le dépôt est-il joignable en écriture ? Sert à masquer les boutons plutôt qu'à les casser. */
export const depotConfigure = (env: Env): boolean => Boolean(env.GITHUB_TOKEN);

const exigerJeton = (env: Env): string => {
  if (!env.GITHUB_TOKEN) {
    throw new Refus(
      'Aucun jeton GitHub configuré. Le corpus reste lisible ; pour le modifier depuis ici, ' +
      'posez GITHUB_TOKEN en secret Cloudflare (wrangler secret put GITHUB_TOKEN).',
      409,
    );
  }
  return env.GITHUB_TOKEN;
};

/**
 * Un appel à l'API GitHub, avec ses échecs traduits.
 *
 * Les codes de GitHub deviennent des `Refus` porteurs d'un message en clair :
 * un 401 veut dire « ton jeton est mauvais », pas « erreur interne », et c'est
 * exactement le genre de message qu'il faut lire pour agir.
 */
async function appeler(
  env: Env,
  chemin: string,
  init: RequestInit = {},
): Promise<any> {
  const jeton = exigerJeton(env);
  const res = await fetch(`${API}${chemin}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${jeton}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': UA,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (res.status === 204) return null;

  const texte = await res.text();
  const corps = texte ? JSON.parse(texte) : null;

  if (res.ok) return corps;

  const detail = corps?.message ?? `HTTP ${res.status}`;
  if (res.status === 401) throw new Refus(`GitHub refuse le jeton (${detail}). Vérifiez GITHUB_TOKEN.`, 409);
  if (res.status === 403) throw new Refus(`GitHub refuse l'opération (${detail}). Le jeton a-t-il les droits « Contents » et « Actions » ?`, 403);
  if (res.status === 404) throw new Refus(`Introuvable sur GitHub (${detail}).`, 404);
  if (res.status === 409 || res.status === 422) {
    throw new Refus(
      'Le fichier a changé sur GitHub depuis que vous l\'avez ouvert. ' +
      'Rechargez la fiche pour repartir de la version courante — sans quoi vous écraseriez ce commit.',
      409,
    );
  }
  throw new Error(`GitHub : ${detail}`);
}

/* ── Base64, sans dépendance ────────────────────────────────────────────
 *
 * `atob` / `btoa` ne parlent que d'octets : passer de l'UTF-8 par-dessus
 * transformerait « déontologique » en mojibake au premier accent. On encode
 * donc explicitement, dans les deux sens.
 */

const versBase64 = (texte: string): string => {
  const octets = new TextEncoder().encode(texte);
  let brut = '';
  for (const o of octets) brut += String.fromCharCode(o);
  return btoa(brut);
};

const depuisBase64 = (b64: string): string => {
  const brut = atob(b64.replace(/\n/g, ''));
  const octets = new Uint8Array(brut.length);
  for (let i = 0; i < brut.length; i++) octets[i] = brut.charCodeAt(i);
  return new TextDecoder().decode(octets);
};

/* ── Fichiers ───────────────────────────────────────────────────────── */

export interface Source {
  chemin: string;
  contenu: string;
  /** L'empreinte du blob. À rendre au moment d'écrire : c'est elle qui détecte le conflit. */
  sha: string;
}

/** Le fichier tel qu'il est SUR GITHUB — pas tel que le bundle l'a photographié. */
export async function lireSource(env: Env, chemin: string): Promise<Source> {
  const r = await appeler(env, `/contents/${cheminFichier(chemin)}?ref=${BRANCHE}`);
  if (r?.type !== 'file' || typeof r.content !== 'string') {
    throw new Refus(`« ${chemin} » n'est pas un fichier.`, 409);
  }
  return { chemin, contenu: depuisBase64(r.content), sha: r.sha };
}

/**
 * Écrit le fichier et rend le nouveau sha.
 *
 * `sha` est celui lu à l'ouverture : GitHub rejette l'écriture s'il ne
 * correspond plus. C'est ce qui empêche deux modifications concurrentes de
 * s'écraser en silence — le même raisonnement que l'`expectedMtime` d'un
 * éditeur de fichiers.
 */
export async function ecrireSource(
  env: Env,
  chemin: string,
  contenu: string,
  sha: string,
  message: string,
): Promise<{ sha: string; commit: string }> {
  const r = await appeler(env, `/contents/${cheminFichier(chemin)}`, {
    method: 'PUT',
    body: JSON.stringify({
      message,
      content: versBase64(contenu),
      sha,
      branch: BRANCHE,
    }),
  });
  return { sha: r.content.sha, commit: r.commit.sha };
}

/* ── Déploiement ────────────────────────────────────────────────────── */

/** Lance le workflow. GitHub rend 204 sans corps : le succès est le silence. */
export async function lancerDeploiement(env: Env, cible: 'tout' | 'api' | 'app'): Promise<void> {
  await appeler(env, `/actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'POST',
    // Les entrées d'un workflow_dispatch voyagent en CHAÎNES par l'API, même
    // celles déclarées booléennes. `false` partirait comme un booléen JSON et
    // serait refusé.
    body: JSON.stringify({ ref: BRANCHE, inputs: { cible, repetition: 'false' } }),
  });
}

export interface EtatDeploiement {
  /** `null` = aucun déploiement n'a jamais été lancé. */
  statut: 'en_attente' | 'en_cours' | 'reussi' | 'echoue' | null;
  lance_le: number | null;
  lien: string | null;
}

const STATUT: Record<string, EtatDeploiement['statut']> = {
  queued: 'en_attente',
  requested: 'en_attente',
  pending: 'en_attente',
  waiting: 'en_attente',
  in_progress: 'en_cours',
};

export async function etatDeploiement(env: Env): Promise<EtatDeploiement> {
  const r = await appeler(env, `/actions/workflows/${WORKFLOW}/runs?per_page=1`);
  const run = r?.workflow_runs?.[0];
  if (!run) return { statut: null, lance_le: null, lien: null };

  const statut: EtatDeploiement['statut'] =
    run.status === 'completed'
      ? (run.conclusion === 'success' ? 'reussi' : 'echoue')
      : (STATUT[run.status] ?? 'en_cours');

  return {
    statut,
    lance_le: run.created_at ? Date.parse(run.created_at) : null,
    lien: run.html_url ?? null,
  };
}

/**
 * Le sha du dernier commit touchant le corpus.
 *
 * Sert à répondre « la source a-t-elle bougé depuis le dernier déploiement ? »
 * — la question que l'écran d'état pose déjà pour ChatGPT et Gemini, tournée
 * cette fois vers la maison.
 */
export async function dernierCommitCorpus(env: Env): Promise<{ sha: string; date: number | null } | null> {
  const r = await appeler(env, `/commits?sha=${BRANCHE}&path=${RACINE}&per_page=1`);
  const c = r?.[0];
  if (!c) return null;
  const d = c.commit?.committer?.date ?? c.commit?.author?.date;
  return { sha: c.sha, date: d ? Date.parse(d) : null };
}

/**
 * Les empreintes git des fichiers du corpus, telles que le DÉPÔT les porte.
 *
 * UN seul appel. L'arbre d'un sous-dossier se demande par `<branche>:<chemin>`,
 * ce qui évite de rapatrier l'arbre entier du dépôt — et donc, au passage, le
 * risque qu'il revienne tronqué.
 *
 * Le sha d'un blob ne dépend que de son contenu : comparer ces empreintes à
 * celles enregistrées à l'embarquement dit exactement ce que le Worker sert,
 * sans télécharger une ligne et sans dépendre de la façon dont on a déployé.
 * C'est ce qui remplace la comparaison de dates contre les runs GitHub
 * Actions, aveugle à `npm run deploy` — voir le 01/09/2026.
 */
export async function empreintesDepot(
  env: Env,
): Promise<{ empreintes: Record<string, string>; tronque: boolean }> {
  const ref = encodeURIComponent(`${BRANCHE}:${RACINE}`);
  const arbre = await appeler(env, `/git/trees/${ref}?recursive=1`);

  const empreintes: Record<string, string> = {};
  for (const e of arbre?.tree ?? []) {
    if (e?.type !== 'blob' || typeof e.path !== 'string') continue;
    // Les mêmes filtres que `charger()` : un filtre qui diverge invente des
    // écarts, et un écart imaginaire coûte un déploiement pour rien.
    if (!e.path.endsWith('.md') || e.path.endsWith('README.md')) continue;
    empreintes[e.path.replace(/\.md$/, '')] = String(e.sha);
  }
  return { empreintes, tronque: Boolean(arbre?.truncated) };
}

/* ── Un fichier dans un autre dépôt : le site (§14.6.9) ─────────────────
 *
 * Les stages s'écrivent dans le dépôt du site, sur une branche choisie par
 * Florent. Ces deux appels ne lèvent jamais : le passage planifié lit un
 * statut, et un refus de GitHub devient une alerte sur le stage.
 */

export type EcritureDepot = { issue: 'ecrit' | 'inchange' } | { issue: 'refus' | 'panne'; statut: number };

/** Écrire `contenu` à `chemin`, sur `branche` du dépôt `depot` (`proprietaire/nom`) : lire le sha, puis le remplacer. */
export async function ecrireDansLeDepot(
  env: Env, depot: string, branche: string, chemin: string, contenu: string, message: string,
): Promise<EcritureDepot> {
  const jeton = env.GITHUB_TOKEN;
  if (!jeton) return { issue: 'refus', statut: 401 };
  const entetes = {
    Authorization: `Bearer ${jeton}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': UA,
  };
  const adresse = `https://api.github.com/repos/${depot}/contents/${chemin.split('/').map(encodeURIComponent).join('/')}`;
  const issueDe = (statut: number): EcritureDepot =>
    statut >= 500 || statut === 429 ? { issue: 'panne', statut } : { issue: 'refus', statut };
  try {
    const lu = await fetch(`${adresse}?ref=${encodeURIComponent(branche)}`, { headers: entetes, signal: AbortSignal.timeout(10_000) });
    let sha: string | undefined;
    if (lu.ok) {
      const f = await lu.json() as { sha?: string; content?: string };
      if (typeof f.content === 'string' && depuisBase64(f.content) === contenu) return { issue: 'inchange' };
      sha = f.sha;
    } else if (lu.status !== 404) return issueDe(lu.status);
    const r = await fetch(adresse, {
      method: 'PUT',
      headers: { ...entetes, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, content: versBase64(contenu), branch: branche, ...(sha ? { sha } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    return r.ok ? { issue: 'ecrit' } : issueDe(r.status);
  } catch {
    return { issue: 'panne', statut: 0 };
  }
}

export type RetraitDepot = { issue: 'retire' | 'absent' } | { issue: 'refus' | 'panne'; statut: number };

/** Retirer le fichier `chemin` de `branche` : lire son sha, puis le supprimer. Déjà absent, rien à faire. */
export async function retirerDuDepot(
  env: Env, depot: string, branche: string, chemin: string, message: string,
): Promise<RetraitDepot> {
  const jeton = env.GITHUB_TOKEN;
  if (!jeton) return { issue: 'refus', statut: 401 };
  const entetes = {
    Authorization: `Bearer ${jeton}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': UA,
  };
  const adresse = `https://api.github.com/repos/${depot}/contents/${chemin.split('/').map(encodeURIComponent).join('/')}`;
  const issueDe = (statut: number): RetraitDepot =>
    statut >= 500 || statut === 429 ? { issue: 'panne', statut } : { issue: 'refus', statut };
  try {
    const lu = await fetch(`${adresse}?ref=${encodeURIComponent(branche)}`, { headers: entetes, signal: AbortSignal.timeout(10_000) });
    if (lu.status === 404) return { issue: 'absent' };
    if (!lu.ok) return issueDe(lu.status);
    const f = await lu.json() as { sha?: string };
    if (!f.sha) return { issue: 'absent' };
    const r = await fetch(adresse, {
      method: 'DELETE',
      headers: { ...entetes, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, sha: f.sha, branch: branche }),
      signal: AbortSignal.timeout(10_000),
    });
    return r.ok ? { issue: 'retire' } : r.status === 404 ? { issue: 'absent' } : issueDe(r.status);
  } catch {
    return { issue: 'panne', statut: 0 };
  }
}
