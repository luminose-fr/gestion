/**
 * La sauvegarde chiffrée et sa restauration (SPEC §14.13.2) : ce qui se prouve
 * sans Cloudflare. Le chiffrement aller-retour, le refus d'une mauvaise clé ou
 * d'un fichier altéré, et surtout le rejeu d'un effacement : les instructions
 * de `planEffacement`, rendues en texte comme les rejoue la restauration,
 * retirent exactement ce que le Worker avait retiré.
 */
import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { chiffrer, dechiffrer, enTexte, litteral } from '../sauvegarde/commun';
import { planEffacement } from '../src/clients/effacement';
import { baseClients, ajouterClient, TYPES, LUNDI_9H30 } from './helpers/clients';

describe('le chiffrement', () => {
  it('aller-retour ; une autre clé, un octet changé : refusés', () => {
    const cle = randomBytes(32);
    const clair = Buffer.from('INSERT INTO clients VALUES (\'Émilie\');'.repeat(50));
    const chiffre = chiffrer(cle, clair);
    expect(chiffre.includes(Buffer.from('Émilie'))).toBe(false);
    expect(dechiffrer(cle, chiffre).equals(clair)).toBe(true);
    expect(() => dechiffrer(randomBytes(32), chiffre)).toThrow(/bonne clé/);
    const altere = Buffer.from(chiffre); altere[altere.length - 1] ^= 1;
    expect(() => dechiffrer(cle, altere)).toThrow(/altéré/);
    expect(() => dechiffrer(cle, Buffer.from('pas une sauvegarde'))).toThrow(/pas une sauvegarde/);
  });

  it('une valeur SQL littérale échappe l’apostrophe', () => {
    expect(litteral("L'Hôte")).toBe("'L''Hôte'");
    expect(litteral(null)).toBe('NULL');
    expect(enTexte({ sql: 'DELETE FROM clients WHERE id = ?1', params: ["a'b"] })).toBe("DELETE FROM clients WHERE id = 'a''b';");
  });
});

describe('rejouer un effacement après une restauration', () => {
  it('les instructions en texte retirent la personne restaurée, et elle seule', async () => {
    const base = baseClients();
    for (const id of ['a', 'b']) {
      await ajouterClient(base, id, `Prénom ${id}`, 'Essai');
      await base.prepare(`INSERT INTO seances (id, client_id, type_seance_id, debut, duree_min, occupe_jusqua, statut, etat_paiement, origine, created_at, updated_at)
        VALUES (?, ?, ?, ?, 90, ?, 'prevue', 'a_payer', 'console', 0, 0)`).bind(`s-${id}`, id, TYPES.seance, LUNDI_9H30 + (id === 'a' ? 0 : 1e8), LUNDI_9H30 + (id === 'a' ? 1 : 1e8 + 1)).run();
    }
    await base.prepare(`INSERT INTO seances (id, identite_recue, debut, duree_min, occupe_jusqua, statut, etat_paiement, origine, created_at, updated_at)
      VALUES ('s-orpheline', '{"email":"a@example.org"}', ?, 20, ?, 'prevue', 'offerte', 'site', 0, 0)`).bind(LUNDI_9H30 + 2e8, LUNDI_9H30 + 2e8 + 1).run();
    await base.prepare(`INSERT INTO alertes (id, sorte, objet_type, objet_id, created_at, updated_at) VALUES ('al', 'a_rapprocher', 'seance', 's-orpheline', 0, 0)`).run();

    const texte = planEffacement('a', { seances: ['s-a', 's-orpheline'], inscriptions: [], sante: [] }).map(enTexte);
    for (const instruction of texte) await base.prepare(instruction).run();

    expect(base.query('SELECT id FROM clients').map((l) => l.id)).toEqual(['b']);
    expect(base.query('SELECT id FROM seances').map((l) => l.id)).toEqual(['s-b']);
    expect(base.query('SELECT id FROM alertes')).toEqual([]);
    // Rejouer deux fois ne casse rien : les instructions ne visent que des identifiants.
    for (const instruction of texte) await base.prepare(instruction).run();
    expect(base.query('SELECT id FROM clients').map((l) => l.id)).toEqual(['b']);
  });
});
