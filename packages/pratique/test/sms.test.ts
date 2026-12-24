import { describe, it, expect } from 'vitest';
import { segmentsSms, telephoneInternational, composerSms, instantDuRappel, isoDeParis, instantDeParis } from '../src/index.ts';

describe('segmentsSms', () => {
  it('160 caractères GSM tiennent en un SMS, 161 en deux', () => {
    expect(segmentsSms('a'.repeat(160))).toEqual({ caracteres: 160, segments: 1, unicode: false });
    expect(segmentsSms('a'.repeat(161)).segments).toBe(2);
  });
  it('é, è, à restent en GSM ; un seul ê fait tout passer en Unicode (70)', () => {
    expect(segmentsSms('Séance confirmée à 9 h, très bien').unicode).toBe(false);
    const u = segmentsSms(`À bientôt ${'a'.repeat(70)}`);
    expect(u.unicode).toBe(true);
    expect(u.segments).toBe(2);
  });
  it('l’euro compte double', () => {
    expect(segmentsSms('10 €').caracteres).toBe(5);
  });
});

describe('telephoneInternational', () => {
  it.each([
    ['06 39 98 00 01', '+33639980001'],
    ['+33 6 39 98 00 01', '+33639980001'],
    ['0033 6 39 98 00 01', '+33639980001'],
    ['+33 (0)6 39 98 00 01', '+33639980001'],
    ['06.39.98.00.01', '+33639980001'],
    ['+32 470 12 34 56', '+32470123456'],
  ])('%s → %s', (saisi, attendu) => expect(telephoneInternational(saisi)).toBe(attendu));
  it.each(['', '12', '06 39 98', '070000000', '07 00 00 00 000', '+33 7 00 00 00 0', 'pas un numéro', null])('%s → null', (saisi) => expect(telephoneInternational(saisi as string | null)).toBeNull());
});

describe('composerSms', () => {
  it('remplit les champs, garde visible un champ inconnu, ne laisse pas de double espace', () => {
    expect(composerSms('Bonjour {{prenom}} {{vide}}, rdv {{quand}}. {{inconnu}}', { prenom: 'Camille', vide: '', quand: 'lundi à 9 h' }))
      .toBe('Bonjour Camille, rdv lundi à 9 h. {{inconnu}}');
  });
});

describe('instantDuRappel', () => {
  const lundi = instantDeParis('2027-01-11', '09:30');
  it('J-2 à 8 h, heure de Paris (hiver)', () => {
    expect(isoDeParis(instantDuRappel(lundi, 2, 8))).toBe('2027-01-09T08:00:00+01:00');
  });
  it('par-dessus le changement d’heure : J-1 à 8 h, heure d’été', () => {
    expect(isoDeParis(instantDuRappel(instantDeParis('2027-03-29', '07:00'), 1, 8))).toBe('2027-03-28T08:00:00+02:00');
  });
  it('par-dessus un changement de mois', () => {
    expect(isoDeParis(instantDuRappel(instantDeParis('2027-03-01', '10:00'), 3, 8))).toBe('2027-02-26T08:00:00+01:00');
  });
});

describe('composerSms : lot 07', () => {
  it('la fin commune s’ajoute ; une ligne à champ vide disparaît, sauf si elle emportait tout', () => {
    expect(composerSms('Bonjour {{prenom}}, à lundi.', { prenom: 'Zoé' }, 'Florent, Luminose 06 39 98 00 00')).toBe('Bonjour Zoé, à lundi. Florent, Luminose 06 39 98 00 00');
    expect(composerSms('Bonjour {{prenom}}.\nLien : {{visio}}', { prenom: 'Zoé', visio: '' })).toBe('Bonjour Zoé.');
    expect(composerSms('Rendez-vous {{quand}} {{lieu}}.', { quand: 'lundi', lieu: '' })).toBe('Rendez-vous lundi.');
  });
});
