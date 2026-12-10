/**
 * Réglages › Alertes : les appareils qui reçoivent les alertes par notification
 * web (SPEC §14.6.9, routes/appareils.ts). Aucune adresse d'appareil ne
 * ressort ; le service de notifications est simulé.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv } from './helpers/d1';
import { simulerServices, clesVapidDeTest, appareilDeTest } from './helpers/services';
import { empreinteAdresse, APPAREILS_MAX, publiqueVapid } from '../src/clients/appareils';

let env: any;
let services: ReturnType<typeof simulerServices>;

const appeler = async (methode: string, chemin: string, corps?: unknown) =>
  app.fetch(new Request(`https://gestion-recette.luminose.fr/api/appareils${chemin === "/" ? "" : chemin}`, {
    method: methode,
    headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(env, true) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  }), env);

beforeEach(async () => {
  env = makeEnv({ clients: true });
  env.ENVIRONNEMENT = 'recette';
  const { cle: _c, ...vapid } = await clesVapidDeTest();
  Object.assign(env, vapid);
  services = simulerServices();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const sAbonner = async (n = 1, nom = 'iPhone') => {
  const a = await appareilDeTest(n);
  const r = await appeler('POST', '/', { adresse: a.adresse, p256dh: a.p256dh, auth: a.auth, nom });
  return { a, r, corps: await r.json() as any };
};

describe('la clé publique VAPID, déduite de la privée', () => {
  it('le même point que WebCrypto, pour dix paires tirées au hasard', async () => {
    for (let i = 0; i < 10; i += 1) {
      const { VAPID_CLE_PUBLIQUE, VAPID_CLE_PRIVEE } = await clesVapidDeTest();
      expect(publiqueVapid(VAPID_CLE_PRIVEE)).toBe(VAPID_CLE_PUBLIQUE);
    }
  });
});

describe('les appareils des alertes', () => {
  it('sans clé VAPID : la console la crée elle-même, une fois, et elle ne ressort jamais', async () => {
    env.VAPID_CLE_PRIVEE = undefined;
    const premiere = (await (await appeler('GET', '/')).json() as any).clePublique;
    expect(premiere).toMatch(/^[A-Za-z0-9_-]{87}$/);
    const rangee = env.DB.query("SELECT value FROM app_settings WHERE key = 'provider_key:vapid'")[0].value;
    expect(publiqueVapid(rangee)).toBe(premiere);
    expect((await (await appeler('GET', '/')).json() as any).clePublique).toBe(premiere);
    const { r } = await sAbonner();
    expect(r.status).toBe(200);
    // La liste des connexions ne la montre pas : c'est la console qui la tient.
    const liste = await (await app.fetch(new Request('https://gestion-recette.luminose.fr/api/settings/providers', {
      headers: { 'X-Session-Token': await createSessionToken(env, true) } }), env)).json() as any;
    expect(liste.providers.map((p: any) => p.id)).not.toContain('vapid');
    expect(JSON.stringify(liste)).not.toContain(rangee);
  });

  it('s’abonner : l’écran reçoit l’empreinte, jamais l’adresse', async () => {
    const { a, corps } = await sAbonner();
    expect(corps.id).toBe(await empreinteAdresse(a.adresse));
    const texte = await (await appeler('GET', '/')).text();
    expect(JSON.parse(texte)).toEqual({ clePublique: env.VAPID_CLE_PUBLIQUE, appareils: [{ id: corps.id, nom: 'iPhone', depuis: expect.any(Number) }] });
    expect(texte).not.toContain('web.push.apple.com');
    expect(texte).not.toContain(a.p256dh);
  });

  it('une adresse hors des services de notifications connus : refusée, rien n’est écrit', async () => {
    const a = await appareilDeTest();
    const r = await appeler('POST', '/', { adresse: 'https://exemple.org/collecte', p256dh: a.p256dh, auth: a.auth });
    expect(r.status).toBe(400);
    expect((await r.json() as any).champs).toEqual(['adresse']);
    expect((await (await appeler('GET', '/')).json() as any).appareils).toEqual([]);
  });

  it(`au-delà de ${APPAREILS_MAX} appareils, le plus ancien s’efface ; un même appareil ne compte qu’une fois`, async () => {
    const premier = await sAbonner(1, 'Ancien');
    for (let n = 2; n <= APPAREILS_MAX + 1; n++) await sAbonner(n, `Appareil ${n}`);
    await sAbonner(APPAREILS_MAX + 1, 'Renommé');
    const { appareils } = await (await appeler('GET', '/')).json() as any;
    expect(appareils).toHaveLength(APPAREILS_MAX);
    expect(appareils.map((a: any) => a.id)).not.toContain(premier.corps.id);
    expect(appareils.map((a: any) => a.nom)).toContain('Renommé');
  });

  it('l’essai : une notification chiffrée pour cet appareil seulement', async () => {
    const un = await sAbonner(1);
    await sAbonner(2);
    const r = await appeler('POST', `/${un.corps.id}/essai`);
    expect(await r.json()).toEqual({ deposee: true, perime: false });
    const depots = services.vers('web.push.apple.com');
    expect(depots.map((d) => d.url)).toEqual([un.a.adresse]);
    expect(await un.a.lire(depots[0].corps)).toEqual({
      titre: '[Recette] Essai des alertes', texte: 'Cet appareil recevra les alertes de la console.',
      lien: 'https://gestion-recette.luminose.fr/#reglages/alertes',
    });
  });

  it('l’essai sur un abonnement disparu chez le service (410) : il s’efface, l’écran le sait', async () => {
    services = simulerServices({ 'web.push.apple.com': 410 });
    const un = await sAbonner(1);
    expect(await (await appeler('POST', `/${un.corps.id}/essai`)).json()).toEqual({ deposee: false, perime: true });
    expect((await (await appeler('GET', '/')).json() as any).appareils).toEqual([]);
  });

  it('ne plus recevoir sur cet appareil', async () => {
    const un = await sAbonner(1);
    expect((await appeler('DELETE', `/${un.corps.id}`)).status).toBe(200);
    expect((await (await appeler('GET', '/')).json() as any).appareils).toEqual([]);
    expect((await appeler('POST', `/${un.corps.id}/essai`)).status).toBe(404);
  });
});
