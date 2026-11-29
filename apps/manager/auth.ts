import { WORKER_URL } from './constants';

const envoyer = (chemin: string, methode: string, corps?: unknown) => fetch(`${WORKER_URL}${chemin}`, {
  method: methode, credentials: 'same-origin',
  headers: corps === undefined ? {} : { 'Content-Type': 'application/json' },
  body: corps === undefined ? undefined : JSON.stringify(corps),
});
const erreurDe = async (r: Response, repli: string) => new Error((await r.json().catch(() => null))?.error ?? repli);

/**
 * La connexion, en deux temps quand une clé d'accès existe (SPEC §14.11, S4) :
 * le mot de passe rend le défi, Touch ID le signe. `false` : identifiants faux.
 */
export const login = async (username: string, password: string): Promise<boolean> => {
  const response = await envoyer('/auth/login', 'POST', { username, password });
  if (response.status === 401) return false;
  if (!response.ok) throw await erreurDe(response, 'Connexion impossible. Réessayez.');
  const data = await response.json().catch(() => null);
  if (data?.etape === 'cle') {
    const { startAuthentication } = await import('@simplewebauthn/browser');
    let signee;
    try { signee = await startAuthentication({ optionsJSON: data.options }); } catch {
      throw new Error('La clé d’accès n’a pas répondu. Reprenez la connexion et touchez Touch ID quand il le demande.');
    }
    const fin = await envoyer('/auth/cle/connexion', 'POST', signee);
    if (!fin.ok) throw await erreurDe(fin, 'Clé d’accès refusée. Reprenez la connexion.');
  }
  localStorage.removeItem('session_token');
  return true;
};

// ─── Les clés d'accès (Réglages › Sécurité) ─────────────────────────────────

export type CleAcces = { id: string; appareil: string | null; creeeLe: number; utiliseeLe: number | null };

export const lireCles = async (): Promise<{ cles: CleAcces[]; deuxFacteurs: boolean }> => {
  const r = await envoyer('/auth/cles', 'GET');
  if (!r.ok) throw await erreurDe(r, 'Lecture des clés impossible.');
  return r.json();
};

/** L'appareil, pour que la liste des clés se lise : « Mac », « iPhone »… */
const appareilCourant = () => {
  const ua = navigator.userAgent;
  return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Macintosh/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'PC' : 'Appareil';
};

export const ajouterCle = async (): Promise<void> => {
  const o = await envoyer('/auth/cles/options', 'POST');
  if (!o.ok) throw await erreurDe(o, 'Ajout impossible.');
  const { startRegistration } = await import('@simplewebauthn/browser');
  let creee;
  try { creee = await startRegistration({ optionsJSON: await o.json() }); } catch (e) {
    throw new Error((e as { name?: string })?.name === 'InvalidStateError'
      ? 'Cet appareil a déjà une clé pour la console.'
      : 'La clé n’a pas été créée : Touch ID a été annulé, ou l’appareil ne sait pas faire de clé d’accès.');
  }
  const r = await envoyer('/auth/cles', 'POST', { reponse: creee, appareil: appareilCourant() });
  if (!r.ok) throw await erreurDe(r, 'La clé n’a pas été enregistrée. Recommencez.');
};

export const retirerCle = async (id: string): Promise<void> => {
  const r = await envoyer(`/auth/cles/${encodeURIComponent(id)}`, 'DELETE');
  if (!r.ok) throw await erreurDe(r, 'Retrait impossible.');
};

export const logout = async (): Promise<void> => {
  const res = await fetch(`${WORKER_URL}/auth/logout`, { method: 'POST', credentials: 'same-origin' });
  if (!res.ok && res.status !== 401) throw new Error('La déconnexion a échoué. Réessayez.');
  localStorage.removeItem('session_token');
};

/** Convertit une ancienne session en cookie avant d'en retirer la copie accessible à JavaScript. */
export const isAuthenticated = async (): Promise<boolean> => {
  try {
    const ancien = localStorage.getItem('session_token');
    const res = await fetch(`${WORKER_URL}/auth/session`, {
      credentials: 'same-origin', headers: ancien ? { 'X-Session-Token': ancien } : {},
    });
    if (res.ok || res.status === 401) localStorage.removeItem('session_token');
    return res.ok;
  } catch { return false; }
};

/** Compatibilité des appelants : la session voyage désormais dans le cookie HttpOnly. */
export const getSessionToken = (): null => null;
