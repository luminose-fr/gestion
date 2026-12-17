/**
 * Le rangement de Réglages en six rubriques (17/12/2026). Une page garde son
 * adresse ; une adresse d'avant — un favori, un lien d'Aujourd'hui, un lien
 * écrit dans le Flux — mène toujours quelque part.
 */
import { describe, expect, it } from 'vitest';
import {
  PAGES_REGLAGES, PAGE_D_OUVERTURE, RUBRIQUES, isSettingsSection, pageVisible, rubriqueDe, sectionDAvant, serviceDAvant,
} from '../components/Settings/sections';
import { FLUX, LIMITES_FLUX } from '@luminose/pratique';
import { CLES_LIMITES } from '../components/Settings/ReservationReglages';

describe('Réglages : six rubriques', () => {
  it('Pratique puis Outils, six rubriques, et Réglages s’ouvre sur Agenda et réservations', () => {
    expect(RUBRIQUES.map((r) => r.label)).toEqual([
      'Agenda et réservations', 'Flux', 'Coordonnées et habillage', 'Mes alertes', 'Rédaction IA', 'Système et services',
    ]);
    expect(RUBRIQUES.map((r) => r.groupe)).toEqual(['Pratique', 'Pratique', 'Pratique', 'Pratique', 'Outils', 'Outils']);
    expect(rubriqueDe(PAGE_D_OUVERTURE)).toBe('reservations');
  });

  it('les onglets de chaque rubrique', () => {
    const onglets = (r: string) => RUBRIQUES.find((x) => x.id === r)!.pages.map((p) => p.label);
    expect(onglets('reservations')).toEqual(['Types', 'Horaires', 'Réservation en ligne']);
    expect(onglets('redaction')).toEqual(['Modèle par usage', 'Catalogue', 'Coûts et durées']);
    expect(onglets('systeme')).toEqual(['Services', 'Limites', 'Accès', 'État', 'Recette']);
  });

  it('les adresses d’avant mènent à leur nouvelle place', () => {
    expect(sectionDAvant('reservation')).toBe('types');
    expect(sectionDAvant('reception')).toBe('flux');
    expect(sectionDAvant('messages')).toBe('flux');
    expect(sectionDAvant('quotas')).toBe('services');
    expect(serviceDAvant('quotas')).toBe('cloudflare');
    expect(sectionDAvant('agenda')).toBe('services');
    expect(serviceDAvant('agenda')).toBe('google');
    expect(isSettingsSection('personas')).toBe(true);
    expect(isSettingsSection('reception')).toBe(false);
  });

  it('sans la base, la pratique n’a pas de page ; en production, pas de recette', () => {
    const visibles = (base: boolean | null, env: string | null) => PAGES_REGLAGES.filter((p) => pageVisible(p, base, env)).map((p) => p.id);
    expect(visibles(false, 'production')).toEqual(['presets', 'models', 'mesures', 'services', 'securite', 'etat']);
    expect(visibles(true, 'recette')).toContain('recette');
    expect(visibles(true, 'production')).not.toContain('recette');
  });

  it('chaque lien du Flux vers Réglages mène à une page qui existe', () => {
    const adresses = Object.values(FLUX).flatMap((parties) => parties.flatMap((p) => p.declencheurs.flatMap((d) => d.effets)))
      .map((e) => e.ailleurs?.adresse).filter((a): a is string => !!a && a.startsWith('#reglages/'));
    expect(adresses.length).toBeGreaterThan(0);
    for (const a of adresses) expect(isSettingsSection(a.split('/')[1]), a).toBe(true);
  });

  it('chaque limite que le Flux montre se règle dans Limites (17/12/2026)', () => {
    for (const l of LIMITES_FLUX) expect(CLES_LIMITES as readonly string[]).toContain(l.cle);
  });
});
