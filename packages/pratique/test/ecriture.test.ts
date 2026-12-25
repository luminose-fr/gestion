import { describe, it, expect } from 'vitest';
import { dateLue, heureLue, heurePleine, lignesAdresse } from '../src/index.ts';

describe('une heure s’écrit « 11 h 00 »', () => {
  it('l’heure de Paris, sans zéro devant, les minutes sur deux chiffres', () => {
    expect(heureLue('2026-12-17T09:05:00+01:00')).toBe('9 h 05');
    expect(heureLue('2026-12-17T11:00:00+01:00')).toBe('11 h 00');
    expect(heureLue(Date.UTC(2026, 6, 1, 22, 30))).toBe('0 h 30'); // minuit et demi l'été, à Paris
  });
  it('une heure pleine', () => {
    expect(heurePleine(8)).toBe('8 h 00');
  });
  it('refuse ce qui n’est pas une heure', () => {
    expect(() => heureLue('pas une date')).toThrow(RangeError);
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

describe('le premier du mois', () => {
  const jour = dateLue({ timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' });
  it('s’écrit « 1er », et lui seul', () => {
    expect(jour.format(Date.parse('2027-02-01T10:00:00+01:00'))).toBe('lundi 1er février');
    expect(jour.format(Date.parse('2027-02-11T10:00:00+01:00'))).toBe('jeudi 11 février');
    expect(jour.format(Date.parse('2027-02-21T10:00:00+01:00'))).toBe('dimanche 21 février');
  });
});
