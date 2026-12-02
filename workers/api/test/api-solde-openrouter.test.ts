/**
 * Le crédit OpenRouter (route `/api/quotas/openrouter`, 02/12/2026).
 *
 * Ce que ces tests protègent : chaque clé ne part que vers SON adresse — la clé
 * de gestion vers `/credits`, celle des modèles vers `/key` —, aucune ne revient
 * dans la réponse, et l'échec de l'une n'efface pas l'autre.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv } from './helpers/d1';

let env: ReturnType<typeof makeEnv>;
let token: string;
let sortants: { url: string; cle: string }[];

const CLE_MODELES = 'sk-or-v1-modeles-de-test-AAAA';
const CLE_GESTION = 'sk-or-v1-gestion-de-test-BBBB';

const poser = (id: string, valeur: string) =>
  (env.DB as any).prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)').bind(`provider_key:${id}`, valeur, Date.now()).run();

const lire = async () => {
  const res = await app.fetch(new Request('https://api.test/api/quotas/openrouter', { headers: { 'X-Session-Token': token } }), env as any);
  return { res, corps: await res.json() as any, brut: '' };
};

const stub = (reponses: { credits?: [number, unknown]; key?: [number, unknown] } = {}) => {
  sortants = [];
  vi.stubGlobal('fetch', async (url: string, init: any) => {
    sortants.push({ url: String(url), cle: String(new Headers(init.headers).get('Authorization')) });
    const [statut, corps] = String(url).endsWith('/credits')
      ? reponses.credits ?? [200, { data: { total_credits: 50, total_usage: 37.655 } }]
      : reponses.key ?? [200, { data: { label: 'console', limit: null, limit_remaining: null, limit_reset: null, usage: 37, usage_daily: 0.42, usage_weekly: 3.1, usage_monthly: 9.8 } }];
    return new Response(JSON.stringify(corps), { status: statut });
  });
};

beforeEach(async () => {
  env = makeEnv();
  token = await createSessionToken(env, true);
  stub();
});
afterEach(() => vi.unstubAllGlobals());

describe('le crédit OpenRouter', () => {
  it('sans clé : rien ne part, la réponse dit ce qui manque', async () => {
    const { res, corps } = await lire();
    expect(res.status).toBe(200);
    expect(corps).toEqual({ gestionPosee: false, compte: null, compteErreur: null, clePosee: false, cle: null, cleErreur: null });
    expect(sortants).toHaveLength(0);
  });

  it('les deux clés : le solde par la clé de gestion, la consommation par celle des modèles — et aucune clé ne revient', async () => {
    await poser('openrouter', CLE_MODELES);
    await poser('openrouter_gestion', CLE_GESTION);
    const res = await app.fetch(new Request('https://api.test/api/quotas/openrouter', { headers: { 'X-Session-Token': token } }), env as any);
    const brut = await res.text();
    const corps = JSON.parse(brut);
    expect(corps.compte).toEqual({ credite: 50, consomme: 37.655, solde: expect.closeTo(12.345, 6) });
    expect(corps.cle).toEqual({ libelle: 'console', limite: null, reste: null, reinitialisation: null, jour: 0.42, semaine: 3.1, mois: 9.8 });
    expect(sortants.find((s) => s.url.endsWith('/credits'))!.cle).toBe(`Bearer ${CLE_GESTION}`);
    expect(sortants.find((s) => s.url.endsWith('/key'))!.cle).toBe(`Bearer ${CLE_MODELES}`);
    expect(brut).not.toContain('AAAA');
    expect(brut).not.toContain('BBBB');
  });

  it('la clé des modèles seule : pas de solde, la consommation quand même', async () => {
    await poser('openrouter', CLE_MODELES);
    const { corps } = await lire();
    expect(corps).toMatchObject({ gestionPosee: false, compte: null, compteErreur: null, clePosee: true, cle: { jour: 0.42 } });
    expect(sortants.map((s) => s.url)).toEqual(['https://openrouter.ai/api/v1/key']);
  });

  it('une clé ordinaire posée comme clé de gestion : le refus d’OpenRouter dit quoi faire, et la consommation reste', async () => {
    stub({ credits: [403, { error: { message: 'Only management keys can perform this operation' } }] });
    await poser('openrouter', CLE_MODELES);
    await poser('openrouter_gestion', CLE_MODELES);
    const { res, corps } = await lire();
    expect(res.status).toBe(200);
    expect(corps.compte).toBeNull();
    expect(corps.compteErreur).toMatch(/Only management keys.*clé de gestion/);
    expect(corps.cle).toMatchObject({ mois: 9.8 });
  });

  it('une limite fixée à la clé se rend, avec ce qu’il en reste', async () => {
    stub({ key: [200, { data: { label: null, limit: 20, limit_remaining: 4.5, limit_reset: 'monthly', usage_daily: 0, usage_weekly: 0, usage_monthly: 15.5 } }] });
    await poser('openrouter', CLE_MODELES);
    const { corps } = await lire();
    expect(corps.cle).toMatchObject({ limite: 20, reste: 4.5, reinitialisation: 'monthly' });
  });

  it('OpenRouter injoignable : une phrase, pas une panne', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('réseau coupé'); });
    await poser('openrouter', CLE_MODELES);
    const { res, corps } = await lire();
    expect(res.status).toBe(200);
    expect(corps.cleErreur).toMatch(/OpenRouter n’a pas répondu \(réseau coupé\)/);
  });
});
