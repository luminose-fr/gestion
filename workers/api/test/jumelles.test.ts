/**
 * Deux fiches pour la même personne ? (Florent, 25/12/2026) — la ligne d'À traiter,
 * l'écran Rattacher, et « Marquer comme vu ». L'ouverture par le site : porte-reservation.test.ts.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { signalerFicheJumelle } from '../src/clients/jumelles';
import { makeEnv, type TestD1 } from './helpers/d1';
import { ajouterClient } from './helpers/clients';

let env: ReturnType<typeof makeEnv>;
let base: TestD1;
const appeler = async (methode: string, chemin: string) => {
  const r = await app.fetch(new Request(`https://api.test/api${chemin}`, { method: methode, headers: { 'X-Session-Token': await createSessionToken(env, true) } }), env as any);
  return { statut: r.status, corps: await r.json() as any };
};
const telephone = (id: string, t: string | null) => base.prepare('UPDATE clients SET telephone = ? WHERE id = ?').bind(t, id).run();

beforeEach(async () => {
  env = makeEnv({ clients: true });
  base = env.CLIENTS as unknown as TestD1;
  await ajouterClient(base, 'ancienne', 'Zoé', 'Martin', 'parent1@example.org');
  await ajouterClient(base, 'neuve', 'Zoe', 'MARTIN', 'parent2@example.org');
  await ajouterClient(base, 'frere', 'Léo', 'Martin', 'parent1@example.org');
  for (const [id, t] of [['ancienne', '0033 6 39 98 00 02'], ['neuve', '06.39.98.00.02'], ['frere', '0639980002']]) await telephone(id, t);
});

describe('deux fiches pour la même personne', () => {
  it('signalées, elles se lisent dans Aujourd’hui et dans Rattacher ; « Marquer comme vu » les fait sortir', async () => {
    await signalerFicheJumelle(env.CLIENTS as any, 'neuve', 1);
    await signalerFicheJumelle(env.CLIENTS as any, 'neuve', 2);
    expect((await appeler('GET', '/seances/aujourdhui')).corps.jumelles.map((j: any) => j.clientId)).toEqual(['neuve']);
    const { jumelles } = (await appeler('GET', '/seances/a-rattacher')).corps;
    expect(jumelles).toHaveLength(1);
    expect(jumelles[0].fiches.map((f: any) => f.email).sort()).toEqual(['parent1@example.org', 'parent2@example.org']);
    expect((await appeler('POST', '/clients/neuve/jumelles/vu')).statut).toBe(200);
    expect((await appeler('POST', '/clients/neuve/jumelles/vu')).statut).toBe(404);
    expect((await appeler('GET', '/seances/aujourdhui')).corps.jumelles).toEqual([]);
    expect((await appeler('GET', '/seances/a-rattacher')).corps.jumelles).toEqual([]);
  });

  it('l’autre fiche effacée : la ligne sort seule ; un frère au même téléphone, une fiche qui n’existe pas : rien', async () => {
    await signalerFicheJumelle(env.CLIENTS as any, 'frere', 1);
    await signalerFicheJumelle(env.CLIENTS as any, 'inconnue', 1);
    expect(base.query('SELECT * FROM alertes')).toEqual([]);
    await signalerFicheJumelle(env.CLIENTS as any, 'neuve', 1);
    await base.prepare("DELETE FROM clients WHERE id = 'ancienne'").bind().run();
    expect((await appeler('GET', '/seances/aujourdhui')).corps.jumelles).toEqual([]);
  });
});
