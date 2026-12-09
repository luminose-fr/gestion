/**
 * La remise directe (SPEC §14.2, règle 9 ; §14.6.9 — v3.19, 09/12/2026) : ce
 * que la réponse d'un service veut dire pour l'ordre qu'on lui a remis.
 *
 * Gestion appelle lui-même Gmail, Brevo, le service de notifications, Google :
 * il connaît la réponse tout de suite. Cinq issues, et une seule façon de les
 * lire, pour que chaque canal traite pareil une même réponse :
 *
 *   - `fait`      : accepté (2xx) ;
 *   - `passagere` : 429, 5xx, réseau coupé avant toute réponse — on réessaie au
 *                   passage suivant ;
 *   - `acces`     : 401, 403, connexion expirée ou sans le droit — le CANAL est
 *                   en attente, pas l'ordre : il repart, sa tentative rendue ;
 *   - `refus`     : tout autre 4xx — l'ordre est en échec, Florent regarde ;
 *   - `inconnue`  : le délai est dépassé — on ne sait pas si c'est parti. Un
 *                   message en double vaut moins qu'un message signalé : échec,
 *                   jamais renvoyé.
 *
 * Aucune réponse d'un service n'est journalisée ni rangée : un code, rien
 * d'autre (règle 7).
 */
export type Issue =
  | { issue: 'fait'; identifiant?: string }
  | { issue: 'passagere' | 'acces' | 'refus' | 'inconnue'; motif: string };

/** Le délai donné à un service : au-delà, l'issue est inconnue. */
export const DELAI_SERVICE_MS = 10_000;

/** L'issue d'un statut HTTP, pour un service nommé (`gmail`, `brevo`…). */
export const issueDuStatut = (service: string, statut: number): Issue =>
  statut >= 200 && statut < 300 ? { issue: 'fait' }
    : statut === 401 || statut === 403 ? { issue: 'acces', motif: `acces_${service}_${statut}` }
      : statut === 429 || statut >= 500 ? { issue: 'passagere', motif: `passagere_${service}_${statut}` }
        : { issue: 'refus', motif: `refus_${service}_${statut}` };

/** Le délai dépassé, distingué d'un réseau coupé : l'un est incertain, l'autre non. */
const estUnDelai = (e: unknown) =>
  e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');

/**
 * Appeler un service et lire son issue. `lire` reçoit une réponse 2xx et rend
 * l'identifiant qu'elle porte ; s'il lève, l'appel a quand même abouti — le
 * service a pris l'ordre — et l'issue reste `fait`.
 */
export const appeler = async (
  service: string,
  url: string,
  init: RequestInit,
  lire?: (r: Response) => Promise<string | undefined>,
  delai = DELAI_SERVICE_MS,
): Promise<Issue> => {
  let reponse: Response;
  try {
    reponse = await fetch(url, { ...init, signal: AbortSignal.timeout(delai) });
  } catch (e) {
    return estUnDelai(e) ? { issue: 'inconnue', motif: `delai_${service}` } : { issue: 'passagere', motif: `reseau_${service}` };
  }
  const issue = issueDuStatut(service, reponse.status);
  if (issue.issue !== 'fait') return issue;
  try {
    return { issue: 'fait', identifiant: lire ? await lire(reponse) : undefined };
  } catch {
    return { issue: 'fait' };
  }
};
