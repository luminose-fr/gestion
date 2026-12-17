import { describe, it, expect } from 'vitest';
import { causesDeBlocage, modulesBloques, effetsDuFlux, type EtatBloquant } from '../src/index.ts';

// Ce que l'écran et la pastille de Réglages › Flux comptent : un module qui attend, une seule fois.
const SAIN: EtatBloquant = {
  envoisOuverts: true, canaux: { email: null, sms: null }, iban: true, limites: { email: false, sms: false }, textesAbsents: [],
};
const messages = effetsDuFlux().filter((x) => x.effet.nature === 'message' && x.effet.message);
const parCanal = (c: 'email' | 'sms') => messages.filter((x) => x.effet.canaux?.includes(c));

describe('causesDeBlocage et modulesBloques', () => {
  it('rien ne bloque : aucune cause, pastille à zéro', () => {
    expect(causesDeBlocage(SAIN)).toEqual([]);
    expect(modulesBloques(SAIN).size).toBe(0);
  });

  it('les envois retenus bloquent tous les messages, et la pastille les compte une fois même sous d’autres causes', () => {
    const e = { ...SAIN, envoisOuverts: false, canaux: { email: 'google_non_relie', sms: 'brevo_cle_absente' } };
    const causes = causesDeBlocage(e);
    expect(causes[0]).toMatchObject({ id: 'retenus', lien: { adresse: '#reglages/flux' } });
    expect(causes.map((c) => c.id)).toEqual(['retenus', 'canal_email', 'canal_sms']);
    const m = modulesBloques(e);
    expect(m.size).toBe(messages.length);
    expect([...m.values()].every((x) => x.cause.id === 'retenus')).toBe(true);
  });

  it('un canal coupé ne bloque que ses messages, avec le lien qui le répare', () => {
    const e = { ...SAIN, canaux: { email: null, sms: 'brevo_cle_absente' } };
    const [cause] = causesDeBlocage(e);
    expect(cause.id).toBe('canal_sms');
    expect(cause.lien.adresse).toMatch(/^#reglages\//);
    expect(modulesBloques(e).size).toBe(parCanal('sms').length);
  });

  it('une raison inconnue garde une phrase et un lien', () => {
    const [cause] = causesDeBlocage({ ...SAIN, canaux: { email: 'raison_future', sms: null } });
    expect(cause).toMatchObject({ id: 'canal_email', raison: 'Les e-mails ne peuvent pas partir.' });
  });

  it('sans IBAN, seuls les messages du virement attendent', () => {
    const e = { ...SAIN, iban: false };
    const [cause] = causesDeBlocage(e);
    expect(cause.id).toBe('iban');
    expect(cause.effets.length).toBeGreaterThan(0);
    expect(cause.effets.every((x) => x.effet.attendSansIban)).toBe(true);
  });

  it('les textes absents font une seule ligne, qui ouvre le premier', () => {
    const [a, b] = parCanal('email').map((x) => x.effet.message!).filter((v, i, t) => t.indexOf(v) === i);
    const un = causesDeBlocage({ ...SAIN, textesAbsents: [a] });
    expect(un).toHaveLength(1);
    expect(un[0]).toMatchObject({ id: 'textes', lien: { libelle: 'L’écrire', adresse: `#reglages/flux/texte/${encodeURIComponent(a)}` } });
    const deux = causesDeBlocage({ ...SAIN, textesAbsents: [a, b] });
    expect(deux).toHaveLength(1);
    expect(deux[0].lien.libelle).toBe('Écrire le premier');
    // Un texte inconnu du Flux ne fabrique pas de ligne vide.
    expect(causesDeBlocage({ ...SAIN, textesAbsents: ['inconnu'] })).toEqual([]);
  });

  it('une limite du jour atteinte renvoie à Système et services › Limites', () => {
    const causes = causesDeBlocage({ ...SAIN, limites: { email: true, sms: true } });
    expect(causes.map((c) => c.id)).toEqual(['limite_email', 'limite_sms']);
    expect(causes.every((c) => c.lien.adresse === '#reglages/limites')).toBe(true);
  });
});

describe('ce que fait chaque module', () => {
  it('chaque module dit ce qu’il fait, en phrases', () => {
    for (const { effet } of effetsDuFlux()) {
      expect(effet.detail.length, effet.id).toBeGreaterThan(30);
      expect(effet.detail, effet.id).toMatch(/[.!]$/);
    }
  });
});
