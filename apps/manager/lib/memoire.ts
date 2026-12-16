/**
 * Ce qu'un écran a déjà lu, gardé le temps de l'onglet (retour de Florent du
 * 16/12/2026 : passer de Semaine à Mois, ou d'une semaine à l'autre, rechargeait
 * tout à chaque fois). Un écran qui revient sur une période déjà vue l'affiche
 * aussitôt, puis la relit en arrière-plan : la donnée montrée n'est jamais plus
 * vieille que le temps d'un aller-retour.
 *
 * En mémoire seulement, jamais dans le stockage du navigateur : ces lectures
 * portent des noms de personnes accompagnées, qui ne doivent pas survivre à
 * l'onglet. Toute écriture vers l'API vide la mémoire (`clientsService`) : après
 * « Poser un rendez-vous », aucun écran ne montre l'agenda d'avant, même un instant.
 */
const BORNE = 60;
const memoire = new Map<string, unknown>();

export const souvenir = <T>(cle: string): T | undefined => memoire.get(cle) as T | undefined;

export const retenir = (cle: string, donnees: unknown) => {
  memoire.delete(cle);
  memoire.set(cle, donnees);
  // La plus ancienne part la première : une Map garde l'ordre d'insertion.
  while (memoire.size > BORNE) memoire.delete(memoire.keys().next().value as string);
};

export const toutOublier = () => memoire.clear();
