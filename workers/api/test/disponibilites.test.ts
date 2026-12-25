/**
 * Les jours de l'Agenda (refonte de la console, lot 5) — `GET /api/seances/disponibilites`.
 * Fermés par habitude ou par exception, et les créneaux libres comptés comme le
 * site les proposerait.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv, type TestD1 } from './helpers/d1';
import { ajouterClient, TYPES, MINUTE } from './helpers/clients';
import { creneaux as creneauxDuSite } from '../src/clients/portes/reservation';

let env: ReturnType<typeof makeEnv>;
let base: TestD1;

const appeler = async (methode: string, chemin: string, corps?: unknown, e = env) => app.fetch(new Request(`https://api.test${chemin}`, {
  method: methode,
  headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(e, true) },
  body: corps === undefined ? undefined : JSON.stringify(corps),
}), e as any);

beforeEach(async () => {
  env = makeEnv({ clients: true });
  base = env.CLIENTS as unknown as TestD1;
  await ajouterClient(base, 'client-a', 'Émilie', 'Martin');
  vi.useFakeTimers({ toFake: ['Date'] });
  // Le 1er décembre 2026 : la semaine du lundi 11 janvier est dans la fenêtre de la séance
  // (de 21 jours à six mois, migration 0002).
  vi.setSystemTime(Date.UTC(2026, 11, 1, 9, 0));
  // Du lundi au vendredi, 9 h – 12 h ; ni samedi, ni dimanche.
  const plages = [1, 2, 3, 4, 5].map((jour) => ({ jour, debut: '09:00', fin: '12:00' }));
  expect((await appeler('PUT', '/api/reservation/semaine', { plages })).status).toBe(200);
});
afterEach(() => { vi.useRealTimers(); });

const lire = async (du: string, au: string) => (await (await appeler('GET', `/api/seances/disponibilites?du=${du}&au=${au}`)).json()) as any;

describe('les jours de l’Agenda', () => {
  it('la semaine : ouverts en semaine, fermés par habitude le week-end', async () => {
    const { jours } = await lire('2027-01-11', '2027-01-17');
    expect(jours.map((j: any) => j.ferme)).toEqual([null, null, null, null, null, 'habitude', 'habitude']);
    expect(jours[0].libres).toBeGreaterThan(0);
    expect(jours[5].libres).toBe(0);
  });

  it('une date d’exception fermée se dit « exception », et « Ouvrir ce jour » la retire', async () => {
    expect((await appeler('PUT', '/api/reservation/dates/2027-01-12', { plages: [] })).status).toBe(200);
    let { jours } = await lire('2027-01-12', '2027-01-12');
    expect(jours[0]).toEqual({ date: '2027-01-12', ferme: 'exception', exception: true, libres: 0, indisponibles: [{ debut: '00:00', fin: '24:00' }] });
    expect((await appeler('DELETE', '/api/reservation/dates/2027-01-12')).status).toBe(200);
    ({ jours } = await lire('2027-01-12', '2027-01-12'));
    expect(jours[0].ferme).toBeNull();
  });

  it('une séance posée fait baisser le compte des libres de ce jour-là', async () => {
    const avant = (await lire('2027-01-11', '2027-01-11')).jours[0].libres;
    const debut = Date.UTC(2027, 0, 11, 8, 0); // 9 h à Paris
    await base.prepare(`INSERT INTO seances (id, client_id, type_seance_id, debut, duree_min, occupe_jusqua, statut, etat_paiement, origine, created_at, updated_at)
      VALUES ('s', 'client-a', ?, ?, 90, ?, 'prevue', 'a_payer', 'console', 0, 0)`).bind(TYPES.seance, debut, debut + 90 * MINUTE).run();
    expect((await lire('2027-01-11', '2027-01-11')).jours[0].libres).toBeLessThan(avant);
  });

  it('les moments indisponibles : hors des horaires, et la séance avec sa marge', async () => {
    expect((await lire('2027-01-11', '2027-01-11')).jours[0].indisponibles).toEqual([{ debut: '00:00', fin: '09:00' }, { debut: '12:00', fin: '24:00' }]);
    const debut = Date.UTC(2027, 0, 11, 8, 30); // 9 h 30 à Paris
    await base.prepare(`INSERT INTO seances (id, client_id, type_seance_id, debut, duree_min, occupe_jusqua, statut, etat_paiement, origine, created_at, updated_at)
      VALUES ('s', 'client-a', ?, ?, 60, ?, 'prevue', 'a_payer', 'console', 0, 0)`).bind(TYPES.seance, debut, debut + 75 * MINUTE).run();
    expect((await lire('2027-01-11', '2027-01-11')).jours[0].indisponibles)
      .toEqual([{ debut: '00:00', fin: '09:00' }, { debut: '09:30', fin: '10:45' }, { debut: '12:00', fin: '24:00' }]);
    // La veille n'en garde rien : une occupation s'arrête aux bords de son jour.
    expect((await lire('2027-01-10', '2027-01-10')).jours[0].indisponibles).toEqual([{ debut: '00:00', fin: '24:00' }]);
  });

  it('63 jours : refusé', async () => {
    expect((await appeler('GET', '/api/seances/disponibilites?du=2027-01-01&au=2027-03-04')).status).toBe(400);
  });
});

describe('les heures libres d’un type, pour poser un rendez-vous (retours du 28/11, §5)', () => {
  const creneauxConsole = async (du: string, au: string, sauf?: string) =>
    (await (await appeler('GET', `/api/seances/creneaux?type=${TYPES.seance}&du=${du}&au=${au}${sauf ? `&sauf=${sauf}` : ''}`)).json()) as { creneaux: string[] };

  it('dans la fenêtre du site, les mêmes heures que le site — le même calcul', async () => {
    const site = await creneauxDuSite(env as any, { type: 'seance', du: '2027-01-11', au: '2027-01-15' }, Date.now());
    expect(site.ok).toBe(true);
    const console = await creneauxConsole('2027-01-11', '2027-01-15');
    expect(console.creneaux.map(Date.parse)).toEqual((site as unknown as { creneaux: string[] }).creneaux.map(Date.parse));
    expect(console.creneaux.length).toBeGreaterThan(0);
  });

  it('hors de la fenêtre du site, la console propose encore : Florent remplit sa semaine', async () => {
    const site = await creneauxDuSite(env as any, { type: 'seance', du: '2026-12-07', au: '2026-12-07' }, Date.now());
    expect((site as unknown as { creneaux: string[] }).creneaux).toEqual([]);
    expect((await creneauxConsole('2026-12-07', '2026-12-07')).creneaux.length).toBeGreaterThan(0);
  });

  it('hors planning : toute la journée, un jour fermé aussi, sauf une séance déjà posée (25/12/2026)', async () => {
    const debut = Date.UTC(2027, 0, 10, 9, 0); // dimanche, 10 h à Paris
    await base.prepare(`INSERT INTO seances (id, client_id, type_seance_id, debut, duree_min, occupe_jusqua, statut, etat_paiement, origine, created_at, updated_at)
      VALUES ('s', 'client-a', ?, ?, 90, ?, 'prevue', 'a_payer', 'console', 0, 0)`).bind(TYPES.seance, debut, debut + 90 * MINUTE).run();
    expect((await creneauxConsole('2027-01-10', '2027-01-10')).creneaux).toEqual([]);
    const { creneaux } = (await (await appeler('GET', `/api/seances/creneaux?type=${TYPES.seance}&du=2027-01-10&au=2027-01-10&horsPlanning=1`)).json()) as { creneaux: string[] };
    expect(creneaux).toContain('2027-01-10T08:00:00+01:00');
    expect(creneaux).toContain('2027-01-10T18:00:00+01:00');
    expect(creneaux).not.toContain('2027-01-10T10:00:00+01:00');
  });

  it('la séance qu’on déplace ne s’occupe pas elle-même ; un type inconnu → 404', async () => {
    const debut = Date.UTC(2027, 0, 11, 8, 0); // 9 h à Paris
    await base.prepare(`INSERT INTO seances (id, client_id, type_seance_id, debut, duree_min, occupe_jusqua, statut, etat_paiement, origine, created_at, updated_at)
      VALUES ('s', 'client-a', ?, ?, 90, ?, 'prevue', 'a_payer', 'console', 0, 0)`).bind(TYPES.seance, debut, debut + 90 * MINUTE).run();
    const occupe = (await creneauxConsole('2027-01-11', '2027-01-11')).creneaux.map(Date.parse);
    const libre = (await creneauxConsole('2027-01-11', '2027-01-11', 's')).creneaux.map(Date.parse);
    expect(occupe).not.toContain(debut);
    expect(libre).toContain(debut);
    expect((await appeler('GET', '/api/seances/creneaux?type=inconnu&du=2027-01-11&au=2027-01-11')).status).toBe(404);
  });
});

describe('Paiements par mode (18/12/2026)', () => {
  // « Maintenant » : le 1er décembre 2026, 9 h UTC (beforeEach).
  const seance = (id: string, jour: number, statut: string, paiement: string, mode: string | null, montant = 8000) => {
    const debut = Date.UTC(2026, 11, jour, 8, 0);
    return base.prepare(`INSERT INTO seances (id, client_id, type_seance_id, debut, duree_min, occupe_jusqua, statut, etat_paiement, mode_paiement, montant_centimes, origine, created_at, updated_at)
      VALUES (?, 'client-a', ?, ?, 60, ?, ?, ?, ?, ?, 'console', 0, 0)`).bind(id, TYPES.seance, debut, debut + 60 * MINUTE, statut, paiement, mode, montant).run();
  };
  const paiement = (id: string, lien: { seance?: string; inscription?: string }, prestataire: string, statut: string, reussiLe: number | null) =>
    base.prepare(`INSERT INTO paiements (id, seance_id, inscription_id, prestataire, reference, montant_centimes, statut, reussi_le, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 8000, ?, ?, ?, ?)`).bind(id, lien.seance ?? null, lien.inscription ?? null, prestataire, `ref-${id}`, statut, reussiLe, reussiLe ?? 0, reussiLe ?? 0).run();

  it('attendu passé ou à venir, reçu ; le mode, la nature, l’échu, la tentative', async () => {
    const maintenant = Date.UTC(2026, 11, 1, 9, 0);
    await seance('virement-a-venir', 21, 'prevue', 'a_payer', 'virement');
    await seance('absente', 0, 'absent', 'a_payer', 'especes', 5000); // le 30/11 : échue
    await seance('carte-refusee', 20, 'prevue', 'a_payer', 'carte');
    await paiement('p-refuse', { seance: 'carte-refusee' }, 'stancer', 'echoue', null);
    await seance('sans-mode', 22, 'prevue', 'a_payer', null);
    await seance('especes-attendues', 23, 'prevue', 'attente_especes', null);
    await seance('payee-avance', 28, 'prevue', 'payee', 'carte');
    await paiement('p-avance', { seance: 'payee-avance' }, 'stancer', 'reussi', maintenant - 86_400_000);
    await seance('offerte', 24, 'prevue', 'offerte', null);
    await seance('annulee', 25, 'annulee', 'a_payer', 'carte');
    await base.prepare(`INSERT INTO evenements (id, nom, type, debut, fin, ville, places_totales, prix_centimes, created_at, updated_at)
      VALUES ('ev', 'Week-end de breathwork', 'respiration-holotropique', ?, ?, 'Toulouse', 12, 28000, 0, 0)`).bind(Date.UTC(2027, 1, 13, 9), Date.UTC(2027, 1, 14, 17)).run();
    await ajouterClient(base, 'client-b', 'Inès', 'Durand');
    await base.prepare(`INSERT INTO inscriptions (id, evenement_id, client_id, statut, mode_paiement, retenue_jusqua, reference, origine, created_at, updated_at) VALUES
      ('i-virement', 'ev', 'client-a', 'retenue', 'virement', ?1, 'ref-i-virement-00001', 'site', 0, 0),
      ('i-zettle', 'ev', 'client-b', 'payee', 'virement', NULL, 'ref-i-zettle-0000001', 'site', 0, 0)`).bind(maintenant + 86_400_000).run();
    await paiement('p-zettle', { inscription: 'i-zettle' }, 'zettle', 'reussi', maintenant - 3_600_000);
    await base.prepare(`INSERT INTO achats (id, cle, reference, statut, prenom, nom, email, adresse, code_postal, ville, prix_centimes, port_centimes,
      montant_centimes, quantite, client_id, payee_le, created_at, updated_at) VALUES ('achat', 'cle-achat-0000000000', 'ref-achat-0000000000', 'payee', 'Émilie', 'Martin',
      'emilie.martin@example.org', '1 rue', '33000', 'Bordeaux', 3500, 800, 4300, 1, NULL, ?, 0, 0)`).bind(maintenant - 7_200_000).run();

    const { lignes } = await (await appeler('GET', '/api/seances/paiements')).json() as any;
    const vue = (id: string) => {
      const l = lignes.find((x: any) => x.id === id);
      return l && [l.nature, l.mode, l.etat, l.echu, l.tentative];
    };
    expect(vue('absente')).toEqual(['seance', 'especes', 'attendu', true, null]);
    expect(lignes.find((x: any) => x.id === 'absente').absente).toBe(true);
    expect(vue('virement-a-venir')).toEqual(['seance', 'virement', 'attendu', false, null]);
    expect(vue('carte-refusee')).toEqual(['seance', 'carte', 'attendu', false, 'refusee']);
    expect(vue('sans-mode')).toEqual(['seance', null, 'attendu', false, null]);
    // En attente d'espèces sans mode noté : c'est des espèces.
    expect(vue('especes-attendues')).toEqual(['seance', 'especes', 'attendu', false, null]);
    // Payée d'avance : reçue, même si la séance est à venir.
    expect(vue('payee-avance')).toEqual(['seance', 'carte', 'recu', false, null]);
    expect(vue('offerte')).toBeUndefined();
    expect(vue('annulee')).toBeUndefined();
    expect(vue('i-virement')).toEqual(['stage', 'virement', 'attendu', false, null]);
    // Le paiement reçu l'emporte sur le mode choisi : le terminal, c'est la carte, sur place.
    expect(vue('i-zettle')).toEqual(['stage', 'carte', 'recu', false, null]);
    expect(lignes.find((x: any) => x.id === 'i-zettle').surPlace).toBe(true);
    expect(vue('achat')).toEqual(['oracle', 'carte', 'recu', false, null]);
    expect((await appeler('GET', '/api/seances/paiements?vue=a_encaisser')).status).toBe(400);
  });
});
