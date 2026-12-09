/**
 * La console saisit les données des AUTRES : une fiche, un rendez-vous, une
 * recherche parmi les personnes accompagnées. Toute suggestion du navigateur y
 * est fausse par nature — au mieux du bruit, au pire les coordonnées de Florent
 * posées dans la fiche d'un client (Safari proposait « mot de passe enregistré »
 * dans la recherche de Clients, brief du 09/12/2026).
 *
 * `autoComplete="off"` ne suffit pas toujours : Safari passe outre quand il croit
 * voir un identifiant, et les gestionnaires de mots de passe ont leurs propres
 * attributs (`data-1p-ignore` pour 1Password, `data-lpignore` pour LastPass).
 *
 * Seule la page de connexion demande une suggestion, et le dit explicitement
 * (`username`, `current-password`).
 */
export const SANS_SUGGESTION = {
  autoComplete: 'off',
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
} as const;

/**
 * Pour un composant de champ : sans `autoComplete` explicite, ou avec `off`,
 * aucune suggestion ; une valeur explicite (`username`…) passe telle quelle.
 */
export const suggestions = (autoComplete?: string) =>
  autoComplete === undefined || autoComplete === 'off' ? SANS_SUGGESTION : { autoComplete };
