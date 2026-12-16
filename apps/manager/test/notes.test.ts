/**
 * Écrire dans les notes d'une séance sous un titre (retour du 16/12/2026) : le
 * résumé d'un entretien sous « Entretien », le questionnaire sous « Questionnaire ».
 */
import { describe, it, expect } from 'vitest';
import { aLeTitre, insererSousTitre, sousUnTitre } from '../lib/notes';

describe('insérer sous un titre', () => {
  it('à la fin de la section, avant le titre suivant', () => {
    expect(insererSousTitre('## Questionnaire\n\nA\n\n## Entretien\n\n\n## Après\nB', 'Entretien', 'Résumé'))
      .toBe('## Questionnaire\n\nA\n\n## Entretien\n\nRésumé\n\n## Après\nB');
    expect(insererSousTitre('## Entretien\n\nDéjà là', 'Entretien', 'Résumé')).toBe('## Entretien\n\nDéjà là\n\nRésumé\n');
  });
  it('sans le titre : une section neuve à la fin', () => {
    expect(insererSousTitre('Texte', 'Entretien', 'Résumé')).toBe('Texte\n\n## Entretien\n\nRésumé\n');
    expect(insererSousTitre('', 'Entretien', 'Résumé')).toBe('## Entretien\n\nRésumé\n');
  });
  it('les titres du résumé descendent sous celui de la section', () => {
    expect(sousUnTitre('## La demande\nX\n### Détail\n#hashtag')).toBe('### La demande\nX\n#### Détail\n#hashtag');
    expect(aLeTitre('## Questionnaire  \nA', 'Questionnaire')).toBe(true);
    expect(aLeTitre('Questionnaire', 'Questionnaire')).toBe(false);
  });
});
