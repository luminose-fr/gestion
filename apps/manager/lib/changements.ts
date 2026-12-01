/**
 * Les changements poussés par l'app Mac (SPEC §17.5). Dans l'app, la coquille
 * reçoit du serveur, par websocket, le nom des familles de données qui ont
 * bougé, et le dit à la page par cet évènement. Dans un navigateur, il ne se
 * produit jamais : rien ne change pour la console web.
 */
export const EVENEMENT_CHANGEMENT = 'luminose:changement';

/** S'abonner ; la fonction rendue désabonne (à rendre depuis un `useEffect`). */
export const surChangement = (agir: (familles: string[]) => void): (() => void) => {
  const ecouter = (e: Event) => {
    const familles = (e as CustomEvent<{ familles?: unknown }>).detail?.familles;
    agir(Array.isArray(familles) ? familles.filter((f): f is string => typeof f === 'string') : []);
  };
  window.addEventListener(EVENEMENT_CHANGEMENT, ecouter);
  return () => window.removeEventListener(EVENEMENT_CHANGEMENT, ecouter);
};
