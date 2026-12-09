/**
 * La console saisit les données des autres : aucun champ de texte n'y demande
 * de suggestion au navigateur (lib/sansSuggestion.ts, brief du 09/12/2026).
 *
 * Le rendu ne peut pas voir un champ écrit à la main dans un écran que les
 * tests ne montent pas ; ce relevé des sources, si. Chaque `<input>` ou
 * `<textarea>` porte `SANS_SUGGESTION`, ou passe par un composant de champ qui
 * le pose — sauf les cases, radios, curseurs et fichiers, et la connexion.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const RACINE = join(import.meta.dirname, '..', 'components');

/** Les composants de champ eux-mêmes posent la règle par `suggestions(...)`. */
const EXEMPTES = new Set(['LoginPage.tsx']);

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((entree) => {
    const p = join(dir, entree);
    return statSync(p).isDirectory() ? sources(p) : /\.tsx$/.test(p) ? [p] : [];
  });

describe('aucune suggestion du navigateur dans la console', () => {
  it('chaque champ de texte écrit à la main porte SANS_SUGGESTION', () => {
    const fautifs: string[] = [];
    for (const f of sources(RACINE)) {
      if (EXEMPTES.has(f.split('/').pop()!)) continue;
      const texte = readFileSync(f, 'utf8');
      // L'élément entier, jusqu'à la fin de sa balise ouvrante.
      for (const m of texte.matchAll(/<(input|textarea)\b([\s\S]*?)\/?>/g)) {
        const attrs = m[2];
        if (/type="(checkbox|radio|range|file)"/.test(attrs)) continue;
        if (/SANS_SUGGESTION|suggestions\(/.test(attrs)) continue;
        // Les commentaires qui citent la balise (« un `<input>` »).
        if (/^`|^>`/.test(attrs) || attrs.trim() === '') continue;
        const ligne = texte.slice(0, m.index).split('\n').length;
        fautifs.push(`${f.replace(RACINE + '/', '')}:${ligne}`);
      }
    }
    expect(fautifs).toEqual([]);
  });
});
