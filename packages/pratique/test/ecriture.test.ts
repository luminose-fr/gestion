import { describe, it, expect } from 'vitest';
import { heureLue, heurePleine, heureDuChamp, lignesAdresse } from '../src/index.ts';

describe('une heure s’écrit « 11 h 00 »', () => {
  it('l’heure de Paris, sans zéro devant, les minutes sur deux chiffres', () => {
    expect(heureLue('2026-12-17T09:05:00+01:00')).toBe('9 h 05');
    expect(heureLue('2026-12-17T11:00:00+01:00')).toBe('11 h 00');
    expect(heureLue(Date.UTC(2026, 6, 1, 22, 30))).toBe('0 h 30'); // minuit et demi l'été, à Paris
  });
  it('une heure pleine, et la valeur d’un champ', () => {
    expect(heurePleine(8)).toBe('8 h 00');
    expect(heureDuChamp('09:30')).toBe('9 h 30');
    expect(heureDuChamp('14:00')).toBe('14 h 00');
  });
});

describe('une adresse met le code postal et la ville sur une ligne', () => {
  it('la rue, le complément, puis « 75011 Paris »', () => {
    expect(lignesAdresse({ adresse: '3 rue des Lilas', complement: 'Bât. B', codePostal: '75011', ville: 'Paris', pays: 'FR' }))
      .toEqual(['3 rue des Lilas', 'Bât. B', '75011 Paris']);
  });
  it('hors de France, le pays entre parenthèses sur la même ligne', () => {
    expect(lignesAdresse({ adresse: 'a', codePostal: '1000', ville: 'Bruxelles', pays: 'BE' })).toEqual(['a', '1000 Bruxelles (BE)']);
  });
  it('les morceaux absents tombent', () => {
    expect(lignesAdresse({ ville: 'Lyon' })).toEqual(['Lyon']);
    expect(lignesAdresse({})).toEqual([]);
  });
});
