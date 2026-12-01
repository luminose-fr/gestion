/**
 * Les changements poussés à l'app Mac (SPEC §17.5) : une écriture réussie
 * signale sa famille, et rien d'autre ; une lecture ou un refus ne signalent
 * rien ; sans la liaison, tout fonctionne comme avant.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { familleDe } from '../src/changements';
import { passageAChange } from '../src/clients/passage';
import { makeEnv } from './helpers/d1';

const ORIGINE = 'https://gestion.luminose.fr';

/** Un Durable Object qui ne fait que noter ce qu'on lui signale. */
const espion = () => {
  const notes: string[][] = [];
  return {
    notes,
    liaison: {
      idFromName: (n: string) => n,
      get: () => ({ noter: async (f: string[]) => { notes.push(f); } }),
    },
  };
};

let env: ReturnType<typeof makeEnv> & { CHANGEMENTS?: unknown };
let jeton: string;
beforeEach(async () => { env = makeEnv({ clients: true }); jeton = await createSessionToken(env, true); });

const appeler = (methode: string, chemin: string, corps?: unknown) => {
  const attentes: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => { attentes.push(p); }, passThroughOnException() {} } as unknown as ExecutionContext;
  return Promise.resolve(app.fetch(new Request(`${ORIGINE}${chemin}`, {
    method: methode,
    headers: { 'Content-Type': 'application/json', Origin: ORIGINE, 'X-Session-Token': jeton },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  }), env as never, ctx)).then(async (r: Response) => { await Promise.all(attentes); return r; });
};

describe('la famille d’une adresse', () => {
  it('est le segment qui suit /api ou /v1', () => {
    expect(familleDe('/api/seances/abc/notes')).toBe('seances');
    expect(familleDe('/api/contents?x=1')).toBe('contents');
    expect(familleDe('/v1/questionnaires/lien')).toBe('questionnaires');
    expect(familleDe('/auth/login')).toBeNull();
    expect(familleDe('/api')).toBeNull();
  });
});

describe('le signal d’une écriture', () => {
  it('une écriture réussie signale sa famille, et elle seule', async () => {
    const { notes, liaison } = espion();
    env.CHANGEMENTS = liaison;
    const r = await appeler('POST', '/api/contents', { title: 'Une idée', status: 'Idée' });
    expect(r.status).toBeLessThan(400);
    expect(notes).toEqual([['contents']]);
  });

  it('une lecture ne signale rien', async () => {
    const { notes, liaison } = espion();
    env.CHANGEMENTS = liaison;
    await appeler('GET', '/api/contents');
    expect(notes).toEqual([]);
  });

  it('un refus ne signale rien', async () => {
    const { notes, liaison } = espion();
    env.CHANGEMENTS = liaison;
    const r = await appeler('PUT', '/api/contents/n-existe-pas', { title: 'x' });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(notes).toEqual([]);
  });

  it('sans la liaison, l’écriture se fait comme avant', async () => {
    const r = await appeler('POST', '/api/contents', { title: 'Une idée', status: 'Idée' });
    expect(r.status).toBeLessThan(400);
  });

  it('sans la liaison, les versions sont vides', async () => {
    const r = await appeler('GET', '/api/changements');
    expect(await r.json()).toEqual({ versions: {} });
  });
});

describe('l’abonnement', () => {
  const abonner = (entetes: Record<string, string>) =>
    app.fetch(new Request(`${ORIGINE}/api/changements/flux`, { headers: entetes }), env as never, {} as ExecutionContext);

  it('exige une websocket', async () => {
    expect((await abonner({ 'X-Session-Token': jeton })).status).toBe(426);
  });

  it('exige une session', async () => {
    expect((await abonner({ Upgrade: 'websocket' })).status).toBe(401);
  });

  it('sans la liaison, le dit', async () => {
    expect((await abonner({ Upgrade: 'websocket', 'X-Session-Token': jeton })).status).toBe(409);
  });
});

describe('le passage planifié', () => {
  const ordres = (n: Partial<{ remis: number; enEchec: number; annules: number }>) => ({ examines: 1, remis: 0, enEchec: 0, annules: 0, ...n }) as never;
  it('ne signale que s’il a changé ce que la console montre', () => {
    expect(passageAChange(null)).toBe(false);
    expect(passageAChange({ ordres: null, fiches: 0, purgees: 3, agendas: 0 })).toBe(false);
    expect(passageAChange({ ordres: ordres({}), fiches: 0, purgees: 0, agendas: 0 })).toBe(false);
    expect(passageAChange({ ordres: ordres({ remis: 1 }), fiches: 0, purgees: 0, agendas: 0 })).toBe(true);
    expect(passageAChange({ ordres: null, fiches: 1, purgees: 0, agendas: 0 })).toBe(true);
  });
});
