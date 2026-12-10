/**
 * « Code ou console » (règle de Florent du 10/12/2026, reglages.ts) : ce qui
 * n'est pas l'installation se règle dans la console. La valeur de la console
 * l'emporte sur l'ancien emplacement, qui reste un repli ; une clé ne ressort
 * jamais ; une écriture se voit à la requête suivante.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv } from './helpers/d1';
import { avecReglages, REGLAGES_TEXTE, CLES_DU_WORKER, valeurValide, reglageConnu } from '../src/reglages';

let env: any;
const appeler = async (methode: string, chemin: string, corps?: unknown) => app.fetch(new Request(`https://api.test/api${chemin}`, {
  method: methode, headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(env, true) },
  body: corps === undefined ? undefined : JSON.stringify(corps),
}), env);

beforeEach(() => { env = makeEnv({ clients: true }); });

describe('Réglages › Site et adresses', () => {
  it('la liste : chaque réglage, sa valeur et d’où elle vient', async () => {
    env.SITE_BRANCHE = 'branche-du-toml';
    const r = await (await appeler('GET', '/settings/reglages')).json() as any;
    expect(r.reglages.map((x: any) => x.nom)).toEqual(REGLAGES_TEXTE.map((x) => x.nom));
    expect(r.reglages.find((x: any) => x.nom === 'SITE_BRANCHE')).toMatchObject({ valeur: 'branche-du-toml', source: 'environnement' });
    expect(r.reglages.find((x: any) => x.nom === 'PAGE_ORACLE')).toMatchObject({ valeur: null, source: null });
  });

  it('posée dans la console, la valeur l’emporte aussitôt — et l’écran de l’Oracle le voit', async () => {
    delete env.PAGE_ORACLE;
    expect((await (await appeler('GET', '/oracle')).json() as any).page).toBe('sans_page');
    const r = await appeler('PUT', '/settings/reglages/PAGE_ORACLE', { valeur: ' https://exemple.org/oracle/commande.html ' });
    expect(r.status).toBe(200);
    expect((await (await appeler('GET', '/oracle')).json() as any).page).toBe('pret');
    const liste = await (await appeler('GET', '/settings/reglages')).json() as any;
    expect(liste.reglages.find((x: any) => x.nom === 'PAGE_ORACLE')).toMatchObject({ valeur: 'https://exemple.org/oracle/commande.html', source: 'console' });
    // Effacée : le repli revient.
    env.PAGE_ORACLE = 'https://repli.example.org/oracle';
    await appeler('DELETE', '/settings/reglages/PAGE_ORACLE');
    expect((await (await appeler('GET', '/settings/reglages')).json() as any).reglages.find((x: any) => x.nom === 'PAGE_ORACLE'))
      .toMatchObject({ valeur: 'https://repli.example.org/oracle', source: 'environnement' });
  });

  it('une valeur hors de sa forme est refusée en le disant ; un réglage inconnu, 404', async () => {
    const r = await appeler('PUT', '/settings/reglages/PAGE_ORACLE', { valeur: 'http://exemple.org' });
    expect(r.status).toBe(400);
    expect((await r.json() as any).error).toContain('https://');
    expect((await appeler('PUT', '/settings/reglages/ENVIRONNEMENT', { valeur: 'production' })).status).toBe(404);
    expect(valeurValide(reglageConnu('DETOURNEMENT_SMS')!, '+33 6 00 00 00 00')).toBe('+33600000000');
    expect(valeurValide(reglageConnu('DETOURNEMENT_EMAIL')!, 'pas une adresse')).toBeNull();
    expect(valeurValide(reglageConnu('MCP_IA_APPELS_MAX_JOUR')!, '150')).toBe('150');
  });

  it('l’installation ne se règle pas dans la console', () => {
    const noms = REGLAGES_TEXTE.map((r) => r.nom as string).concat(Object.values(CLES_DU_WORKER));
    for (const interdit of ['ENVIRONNEMENT', 'DB', 'CLIENTS', 'AUTH_USERNAME', 'AUTH_PASSWORD', 'SESSION_SECRET', 'PORTES_SECRET', 'MCP_JETON_EMPREINTE']) {
      expect(noms).not.toContain(interdit);
    }
  });
});

describe('Réglages › Connexions : les accès qui étaient des secrets du Worker', () => {
  it('le jeton GitHub posé dans la console sert au Worker, et ne ressort jamais', async () => {
    env.GITHUB_TOKEN = undefined;
    expect((await appeler('PUT', '/settings/providers/github', { apiKey: 'ghp_jeton-de-la-console-1234' })).status).toBe(200);
    expect((await avecReglages(env)).GITHUB_TOKEN).toBe('ghp_jeton-de-la-console-1234');
    const liste = await (await appeler('GET', '/settings/providers')).text();
    expect(liste).not.toContain('jeton-de-la-console');
    expect(JSON.parse(liste).providers.find((p: any) => p.id === 'github')).toMatchObject({ configured: true, hint: '…1234', source: 'base' });
  });

  it('sans valeur dans la console, l’ancien secret reste le repli, et la liste le dit', async () => {
    env.QONTO_JETON_STAGING = 'jeton-du-secret-9876';
    expect((await avecReglages(env)).QONTO_JETON_STAGING).toBe('jeton-du-secret-9876');
    const liste = await (await appeler('GET', '/settings/providers')).json() as any;
    expect(liste.providers.find((p: any) => p.id === 'qonto_staging')).toMatchObject({ configured: true, source: 'environnement' });
  });

  it('une base illisible n’emporte rien : l’environnement tel quel', async () => {
    const casse = { ...env, DB: { prepare: () => { throw new Error('base indisponible'); } } };
    expect(await avecReglages(casse)).toBe(casse);
  });
});
