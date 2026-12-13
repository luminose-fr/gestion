/**
 * Le libellé d'un paiement chez Stancer (lot 1 du 13/12/2026) : 64 caractères
 * au plus, raccourci avec sens, la date toujours gardée. Identités fictives.
 */
import { describe, it, expect } from 'vitest';
import {
  LIBELLE_MAX, libelleDePaiement, raccourcir, nettoyer, dateLongue, datesDeStage, nomClientStancer, identifiantStancer,
} from '../src/stancer-libelle';

/** Paris, 9 h 30 le 13 février 2027 ; 17 h le 14. */
const SAMEDI = Date.UTC(2027, 1, 13, 8, 30);
const DIMANCHE = Date.UTC(2027, 1, 14, 16, 0);
const PREMIER = Date.UTC(2027, 1, 1, 9, 0);

/** Aucune moitié de paire de substitution, aucune lettre décomposée laissée seule. */
const bienForme = (t: string) => {
  expect(t.length).toBeLessThanOrEqual(LIBELLE_MAX);
  expect(t).toBe(t.normalize('NFC'));
  expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(t)).toBe(false);
  expect(/^\p{M}/u.test(t)).toBe(false);
};

describe('le libellé d’un paiement', () => {
  it('le stage de deux jours de la recette : 72 caractères hier, 64 au plus aujourd’hui, les deux dates gardées', () => {
    const l = libelleDePaiement({ sorte: 'inscription', stage: 'Stage d’essai — deux jours de breathwork', debut: SAMEDI, fin: DIMANCHE, nom: 'Inès Essai-L3-C1' });
    bienForme(l);
    expect(l).toContain('13–14 février 2027');
    expect(l).toContain('Inès Essai-L3-C1');
    expect(l.startsWith('Stage d’essai')).toBe(true);
    expect(l).toBe('Stage d’essai — deux… — 13–14 février 2027 — Inès Essai-L3-C1');
  });

  it('un nom très long : le stage d’abord, puis la personne, puis la personne disparaît — jamais la date', () => {
    const tresLong = 'Journée de respiration holotropique et de méditation guidée au bord de la mer Méditerranée';
    const l = libelleDePaiement({ sorte: 'inscription', stage: tresLong, debut: SAMEDI, fin: null, nom: 'Marie-Christine de La Rochefoucauld-Montmorency' });
    bienForme(l);
    expect(l).toContain('13 février 2027');
    const sansPersonne = libelleDePaiement({ sorte: 'inscription', stage: tresLong, debut: SAMEDI, fin: Date.UTC(2027, 2, 1, 9), nom: 'X'.repeat(200) });
    bienForme(sansPersonne);
    expect(sansPersonne).toContain('13 février–1er mars 2027');
  });

  it('un nom avec accents et émoticône : les accents restent entiers, l’émoticône ne part pas', () => {
    const decompose = 'Séance énergétique'; // « é » en deux caractères
    const l = libelleDePaiement({ sorte: 'seance', type: `${decompose} 🌞✨`, debut: PREMIER, nom: 'Zoé 🌈 Lefèvre-Hériché' });
    bienForme(l);
    expect(l).toBe('Séance énergétique du 1er février 2027 — Zoé Lefèvre-Hériché');
    // Un mot plus long que la place se coupe entre deux graphèmes.
    const coupe = raccourcir('é'.repeat(80), 20);
    expect(coupe.length).toBeLessThanOrEqual(20);
    expect(coupe.endsWith('…')).toBe(true);
  });

  it('les trois sortes de paiement', () => {
    const seance = libelleDePaiement({ sorte: 'seance', type: 'Séance individuelle', debut: PREMIER, nom: 'Paul Martin' });
    expect(seance).toBe('Séance individuelle du 1er février 2027 — Paul Martin');
    const sansType = libelleDePaiement({ sorte: 'seance', type: null, debut: SAMEDI, nom: 'Paul Martin' });
    expect(sansType).toBe('Séance du 13 février 2027 — Paul Martin');
    const stage = libelleDePaiement({ sorte: 'inscription', stage: 'Journée d’essai', debut: SAMEDI, fin: null, nom: 'Émilie Martin' });
    expect(stage).toBe('Journée d’essai — 13 février 2027 — Émilie Martin');
    const oracle = libelleDePaiement({ sorte: 'oracle', quantite: 2, nom: 'Léo Bernard' });
    expect(oracle).toBe('L’Oracle de mes ressources × 2 — Léo Bernard');
    for (const l of [seance, sansType, stage, oracle]) bienForme(l);
    // Long, chacun tient.
    const long = 'Un nom de personne vraiment très très long pour voir';
    for (const l of [
      libelleDePaiement({ sorte: 'seance', type: 'Séance de breathwork holotropique individuelle à distance', debut: PREMIER, nom: long }),
      libelleDePaiement({ sorte: 'oracle', quantite: 5, nom: long }),
    ]) {
      bienForme(l);
    }
  });

  it('ni guillemet double ni barre oblique inverse ; les dates en français, « 1er »', () => {
    expect(nettoyer('Martin "Mimi" \\ Paul')).toBe('Martin Mimi Paul');
    expect(dateLongue(PREMIER)).toBe('1er février 2027');
    expect(datesDeStage(SAMEDI, DIMANCHE)).toBe('13–14 février 2027');
    expect(datesDeStage(Date.UTC(2026, 11, 31, 9), Date.UTC(2027, 0, 1, 16))).toBe('31 décembre 2026–1er janvier 2027');
    expect(datesDeStage(SAMEDI, SAMEDI + 3_600_000)).toBe('13 février 2027');
  });

  it('les autres bornes de Stancer : le nom du client à 64, les identifiants à 36, lettres et chiffres', () => {
    expect(nomClientStancer('A'.repeat(30) + ' ' + 'B'.repeat(60)).length).toBeLessThanOrEqual(64);
    expect(identifiantStancer('0f8fad5b-d9cb-469f-a165-70867728950e-et-plus')).toMatch(/^[A-Za-z0-9]{1,36}$/);
  });
});
