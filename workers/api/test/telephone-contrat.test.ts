/**
 * Un numéro de téléphone : le contrat (ce que la porte accepte) et `packages/pratique`
 * (ce qu'un SMS sait appeler) disent la même chose. Le contrat n'importe que zod :
 * la règle y est écrite une seconde fois, et ce test les tient ensemble.
 */
import { describe, expect, it } from 'vitest';
import { identite } from '@luminose/contrat';
import { telephoneInternational } from '@luminose/pratique';

const accepte = (telephone: string) =>
  identite.safeParse({ prenom: 'Zoé', nom: 'Essai', email: 'zoe@example.org', telephone }).success;

describe('un numéro de téléphone', () => {
  it.each([
    '06 39 98 00 01', '0639980001', '06.39.98.00.01', '06-39-98-00-01', ' 06 39 98 00 01 ', '+33 6 39 98 00 01',
    '+33 (0)6 39 98 00 01', '0033 6 39 98 00 01', '+32 470 12 34 56', '+590 690 00 12 34', '+1 202 555 0123',
  ])('« %s » : accepté des deux côtés', (n) => {
    expect(telephoneInternational(n)).not.toBeNull();
    expect(accepte(n)).toBe(true);
  });

  it.each(['070000000', '07 00 00 00 000', '00 00 00 00 00', '+33 7 00 00 00 0', '+33 7 00 00 00 00 0', '639980001', '12', '+0 123 456 789', '--'])(
    '« %s » : refusé des deux côtés', (n) => {
      expect(telephoneInternational(n)).toBeNull();
      expect(accepte(n)).toBe(false);
    });

  it('vide : pas donné', () => expect(accepte('')).toBe(true));

  it('une adresse e-mail en « .c » est refusée', () => {
    expect(identite.safeParse({ prenom: 'Zoé', nom: 'Essai', email: 'zoe@example.c' }).success).toBe(false);
  });
});
