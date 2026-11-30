/**
 * Le pont de connexion de l'app Mac (SPEC §17.2) : la page connectée demande
 * un code, l'app l'échange avec son vérificateur. Ce qui est éprouvé : le code
 * ne sert qu'une fois, ne sert à rien sans le bon vérificateur, expire, et
 * rend un jeton qui vaut ce que valait la session de la page — pas plus.
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { defiDe } from '../src/pont-app';
import { makeEnv } from './helpers/d1';

let env: ReturnType<typeof makeEnv>;
beforeEach(() => { env = makeEnv({ clients: true }); });
afterEach(() => { vi.useRealTimers(); });

const ORIGINE = 'https://gestion.luminose.fr';
const VERIFICATEUR = 'v'.repeat(20) + '-un-verificateur-assez-long-pour-pkce';

const appel = (chemin: string, corps: unknown, jeton?: string, origine: string | null = ORIGINE) => app.fetch(new Request(`${ORIGINE}${chemin}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(origine ? { Origin: origine } : {}), ...(jeton ? { 'X-Session-Token': jeton } : {}) },
  body: JSON.stringify(corps),
}), env as any);

const demanderCode = async (deuxFacteurs: boolean) => {
  const session = await createSessionToken(env, deuxFacteurs);
  const r = await appel('/auth/app/code', { defi: await defiDe(VERIFICATEUR) }, session);
  expect(r.status).toBe(200);
  return (await r.json() as { code: string }).code;
};

// L'app est un client natif : elle n'envoie pas d'origine.
const echanger = (code: string, verificateur = VERIFICATEUR) => appel('/auth/app/echange', { code, verificateur }, undefined, null);

describe('le pont de l’app Mac', () => {
  it('sans session, la page n’obtient pas de code', async () => {
    const r = await appel('/auth/app/code', { defi: await defiDe(VERIFICATEUR) });
    expect(r.status).toBe(401);
  });

  it('un défi mal formé est refusé', async () => {
    const r = await appel('/auth/app/code', { defi: 'court' }, await createSessionToken(env, true));
    expect(r.status).toBe(400);
  });

  it('le code s’échange contre un jeton qui ouvre les clients, comme la session de la page', async () => {
    const r = await echanger(await demanderCode(true));
    expect(r.status).toBe(200);
    const { jeton, deuxFacteurs, expireLe } = await r.json() as { jeton: string; deuxFacteurs: boolean; expireLe: number };
    expect(deuxFacteurs).toBe(true);
    expect(expireLe).toBeGreaterThan(Date.now());
    const session = await app.fetch(new Request(`${ORIGINE}/auth/session`, { headers: { 'X-Session-Token': jeton } }), env as any);
    expect(session.status).toBe(200);
    expect((await session.json() as { deuxFacteurs: boolean }).deuxFacteurs).toBe(true);
  });

  it('une session au mot de passe seul ne donne pas plus à l’app', async () => {
    const { jeton, deuxFacteurs } = await (await echanger(await demanderCode(false))).json() as { jeton: string; deuxFacteurs: boolean };
    expect(deuxFacteurs).toBe(false);
    const clients = await app.fetch(new Request(`${ORIGINE}/api/clients`, { headers: { 'X-Session-Token': jeton } }), env as any);
    expect(clients.status).toBe(403);
  });

  it('le code ne sert qu’une fois', async () => {
    const code = await demanderCode(true);
    expect((await echanger(code)).status).toBe(200);
    expect((await echanger(code)).status).toBe(401);
  });

  it('sans le bon vérificateur, le code ne vaut rien', async () => {
    const code = await demanderCode(true);
    expect((await echanger(code, 'x'.repeat(60))).status).toBe(401);
    // Et l'essai raté ne l'a pas consommé : l'app légitime passe encore.
    expect((await echanger(code)).status).toBe(200);
  });

  it('un code falsifié est refusé', async () => {
    const code = await demanderCode(false);
    const [charge, signature] = code.split('.');
    const lu = JSON.parse(atob(charge.replace(/-/g, '+').replace(/_/g, '/')));
    const forge = btoa(JSON.stringify({ ...lu, af: 1 })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect((await echanger(`${forge}.${signature}`)).status).toBe(401);
  });

  it('le code expire au bout de deux minutes', async () => {
    const code = await demanderCode(true);
    vi.useFakeTimers({ now: Date.now() + 2 * 60 * 1000 + 1, toFake: ['Date'] });
    expect((await echanger(code)).status).toBe(401);
  });

  it('un jeton de session n’est pas un code', async () => {
    expect((await echanger(await createSessionToken(env, true))).status).toBe(401);
  });
});
