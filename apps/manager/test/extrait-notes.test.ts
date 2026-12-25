/** Ce qu'on relit de la séance d'avant (25/12/2026) : le début, et les idées pour la suite. */
import { describe, it, expect } from 'vitest';
import { extraitDesNotes, sectionDe } from '../lib/notes';

describe('l’extrait des notes', () => {
  it('le début de « Séance » et « Idées pour la suite », sans la mise en forme', () => {
    const e = extraitDesNotes('## Séance\n\nUn **texte** _d’essai_\n\n## Travail personnel\n\nDeux\n\n## Idées pour la suite\n\n- Trois\n- Quatre');
    expect(e).toEqual({ debut: 'Un texte d’essai', suite: '• Trois\n• Quatre', entier: false });
  });
  it('un texte sans titre se lit depuis son début ; court, il est entier', () => {
    expect(extraitDesNotes('Un texte d’essai')).toEqual({ debut: 'Un texte d’essai', suite: '', entier: true });
  });
  it('un texte long se coupe entre deux mots', () => {
    const { debut, entier } = extraitDesNotes(`## Séance\n\n${'mot '.repeat(200)}`);
    expect(debut.length).toBeLessThanOrEqual(241);
    expect(debut.endsWith('mot…')).toBe(true);
    expect(entier).toBe(false);
  });
  it('le modèle resté vide ne donne rien', () => {
    expect(extraitDesNotes('## Séance\n\n\n## Travail personnel\n\n\n## Idées pour la suite\n\n')).toMatchObject({ debut: '', suite: '', entier: true });
  });
  it('une section s’arrête au titre suivant', () => {
    expect(sectionDe('## Séance\nA\n### Détail\nB', 'Séance')).toBe('A');
    expect(sectionDe('sans titre', 'Séance')).toBe('');
  });
});
