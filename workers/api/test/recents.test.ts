/**
 * Lot 06 (docs/refonte/06-volumes-et-saisies.md) : les sections de « Récents »,
 * « Toutes les fiches » filtrée et triée, les valeurs d'origine, l'âge estimé.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv, type TestD1 } from './helpers/d1';
import { ajouterClient, TYPES, MINUTE } from './helpers/clients';

let env: ReturnType<typeof makeEnv>;
let base: TestD1;
const JOUR = 86_400_000;
const MAINTENANT = Date.UTC(2027, 0, 15, 10, 0);

const appeler = async (methode: string, chemin: string, corps?: unknown) => app.fetch(new Request(`https://api.test${chemin}`, {
  method: methode,
  headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(env) },
  body: corps === undefined ? undefined : JSON.stringify(corps),
}), env as any);
const json = async (r: Response) => (await r.json()) as any;

const seance = (id: string, client: string, debut: number, statut: string, type: string = TYPES.seance) =>
  base.prepare(`INSERT INTO seances (id, client_id, type_seance_id, debut, duree_min, occupe_jusqua, statut, etat_paiement, origine, created_at, updated_at)
    VALUES (?, ?, ?, ?, 90, ?, ?, 'a_payer', 'console', 0, 0)`).bind(id, client, type, debut, debut + 90 * MINUTE, statut).run();

beforeEach(async () => {
  env = makeEnv({ clients: true });
  base = env.CLIENTS as unknown as TestD1;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MAINTENANT);
  // a : rendez-vous dans 3 jours, déjà venue ; b : nouvelle, rencontre dans 5 jours ;
  // c : vue il y a 25 jours, rien de prévu ; d : vue il y a 6 semaines, rien de prévu ; e : jamais venue, vieille fiche.
  for (const [id, p, n, creee, origine] of [['a', 'Ana', 'Martin', 400, 'Google Ads'], ['b', 'Béa', 'Durand', 3, 'google ads'], ['c', 'Cyr', 'Petit', 300, 'Bouche à oreille'], ['d', 'Dan', 'Roux', 300, null], ['e', 'Éve', 'Simon', 500, null]] as const) {
    await ajouterClient(base, id, p, n);
    await base.prepare('UPDATE clients SET created_at = ?, origine = ?, ville = ? WHERE id = ?').bind(MAINTENANT - creee * JOUR, origine, id === 'a' ? 'Toulouse' : 'Revel', id).run();
  }
  await base.prepare("UPDATE clients SET telephone = '+33 6 12 34 56 78' WHERE id = 'c'").run();
  await seance('a1', 'a', MAINTENANT - 20 * JOUR, 'realisee');
  await seance('a2', 'a', MAINTENANT + 3 * JOUR, 'prevue');
  await seance('b1', 'b', MAINTENANT + 5 * JOUR, 'prevue', TYPES.rencontre);
  await seance('c1', 'c', MAINTENANT - 25 * JOUR, 'realisee');
  await seance('d1', 'd', MAINTENANT - 42 * JOUR, 'realisee');
});
afterEach(() => { vi.useRealTimers(); });

describe('Récents (§2.2, simplifié le 29/11/2026)', () => {
  it('une liste : la fiche ou une de ses séances modifiée le plus récemment d’abord ; les pastilles', async () => {
    // Les dates de modification : d la fiche hier, c une séance il y a 2 jours, b créée il y a 3 jours.
    await base.prepare('UPDATE clients SET updated_at = created_at').run();
    await base.prepare("UPDATE clients SET updated_at = ? WHERE id = 'd'").bind(MAINTENANT - 1 * JOUR).run();
    await base.prepare("UPDATE seances SET updated_at = ? WHERE id = 'c1'").bind(MAINTENANT - 2 * JOUR).run();
    await base.prepare("UPDATE seances SET updated_at = ? WHERE id = 'a1'").bind(MAINTENANT - 10 * JOUR).run();
    const r = await json(await appeler('GET', '/api/clients/recents'));
    expect(r.recents.map((l: { id: string }) => l.id)).toEqual(['d', 'c', 'b', 'a', 'e']);
    expect(r.fiches).toBe(5);
    expect(r.recents.find((l: any) => l.id === 'b').premiereFois).toBe(true);
    expect(r.recents.find((l: any) => l.id === 'a').premiereFois).toBe(false);
    expect(r.recents.find((l: any) => l.id === 'c').aReprogrammer).toBe(true);
  });

  it('dix lignes au plus', async () => {
    for (let i = 0; i < 9; i++) await ajouterClient(base, `n${i}`, `Nouvelle${i}`, 'Essai');
    const r = await json(await appeler('GET', '/api/clients/recents'));
    expect(r.recents).toHaveLength(10);
    expect(r.fiches).toBe(14);
  });
});

describe('Toutes les fiches (§2.3)', () => {
  const toutes = async (f: object) => json(await appeler('POST', '/api/clients/toutes', f));

  it('par défaut, la dernière séance d’abord ; le total', async () => {
    const r = await toutes({});
    expect(r.total).toBe(5);
    expect(r.fiches.slice(0, 3).map((f: { id: string }) => f.id)).toEqual(['a', 'c', 'd']);
  });

  it('statut, ville, provenance, et le tri inversé', async () => {
    expect((await toutes({ statut: 'jamais' })).fiches.map((f: any) => f.id).sort()).toEqual(['b', 'e']);
    expect((await toutes({ statut: 'en_pause' })).fiches.map((f: any) => f.id)).toEqual([]);
    expect((await toutes({ statut: 'en_cours' })).total).toBe(4);
    expect((await toutes({ ville: 'Toulouse' })).fiches.map((f: any) => f.id)).toEqual(['a']);
    expect((await toutes({ provenance: 'Bouche à oreille' })).fiches.map((f: any) => f.id)).toEqual(['c']);
    expect((await toutes({ tri: 'nom', sens: 'desc' })).fiches[0].id).toBe('e');
    // L'abécédaire : la première lettre du prénom, sans accent (« Éve » sous E), trié par prénom.
    expect((await toutes({ lettre: 'e', tri: 'nom', sens: 'asc' })).fiches.map((f: any) => f.id)).toEqual(['e']);
    expect((await toutes({ lettre: 'b' })).fiches.map((f: any) => f.id)).toEqual(['b']);
    expect((await appeler('POST', '/api/clients/toutes', { lettre: 'É' })).status).toBe(400);
  });

  it('la recherche : sans accents, l’e-mail, les chiffres du téléphone, un 06 trouve un +33 6', async () => {
    const { id } = await json(await appeler('POST', '/api/clients', { prenom: 'Élodie', nom: 'Gérard' }));
    expect((await toutes({ q: 'elodie ge' })).fiches.map((f: any) => f.id)).toEqual([id]);
    expect((await toutes({ q: '06 12 34' })).fiches.map((f: any) => f.id)).toEqual(['c']);
    expect((await toutes({ q: 'zzz' })).total).toBe(0);
  });
});

describe('Les valeurs et l’âge estimé (§5)', () => {
  it('les origines, fondues sans casse ni accents, de la plus fréquente à la moins fréquente', async () => {
    const { origines } = await json(await appeler('GET', '/api/clients/valeurs'));
    expect(origines[0]).toEqual({ valeur: expect.stringMatching(/^google ads$/i), n: 2 });
    expect(origines.map((o: { n: number }) => o.n)).toEqual([2, 1]);
  });

  it('« Ne saisir que l’âge » : l’année estimée donne un âge approché', async () => {
    expect((await appeler('PATCH', '/api/clients/e', { dateNaissance: null, anneeNaissanceEstimee: 1993, naissanceApprox: true })).status).toBe(200);
    const f = await json(await appeler('GET', '/api/clients/e'));
    expect([f.age, f.naissanceApprox]).toEqual([34, true]);
    expect((await appeler('PATCH', '/api/clients/e', { dateNaissance: '2000-02-29', naissanceApprox: false })).status).toBe(200);
    expect((await json(await appeler('GET', '/api/clients/e'))).age).toBe(26);
  });
});
