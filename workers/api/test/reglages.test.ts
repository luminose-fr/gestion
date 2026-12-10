/**
 * « Code ou console » (règle de Florent du 10/12/2026, reglages.ts) : ce qui
 * n'est pas l'installation se règle dans la console, et seulement là : une
 * variable ou un secret du même nom ne sert plus ; une clé ne ressort jamais ;
 * une écriture se voit à la requête suivante.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

// La console seule, sans la doublure des autres essais (setup-reglages.ts).
vi.unmock('../src/reglages');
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
  it('la liste : chaque réglage et sa valeur ; une variable du Worker du même nom ne compte pas', async () => {
    env.SITE_BRANCHE = 'branche-du-toml';
    const r = await (await appeler('GET', '/settings/reglages')).json() as any;
    expect(r.reglages.map((x: any) => x.nom)).toEqual(REGLAGES_TEXTE.map((x) => x.nom));
    expect(r.reglages.find((x: any) => x.nom === 'SITE_BRANCHE')).toMatchObject({ valeur: null, requis: true });
    // Facultatif (une valeur par défaut) : pas « à saisir ». Les détournements : pas en production.
    expect(r.reglages.find((x: any) => x.nom === 'SITE_DEPOT')).toMatchObject({ valeur: null, requis: false });
    expect(r.reglages.find((x: any) => x.nom === 'DETOURNEMENT_EMAIL')).toMatchObject({ requis: false });
    env.ENVIRONNEMENT = 'recette';
    const recette = await (await appeler('GET', '/settings/reglages')).json() as any;
    expect(recette.reglages.find((x: any) => x.nom === 'DETOURNEMENT_EMAIL')).toMatchObject({ requis: true });
  });

  it('l’adresse du site posée dans la console : les quatre pages en découlent, et l’Oracle le voit', async () => {
    env.PAGE_ORACLE = 'https://ancien-emplacement.example.org/oracle';
    expect((await (await appeler('GET', '/oracle')).json() as any).page).toBe('sans_page');
    const r = await appeler('PUT', '/settings/reglages/ORIGINE_SITE', { valeur: ' https://exemple.org ' });
    expect(r.status).toBe(200);
    expect((await (await appeler('GET', '/oracle')).json() as any).page).toBe('pret');
    const regle = await avecReglages(env);
    expect(regle.PAGE_PAIEMENT).toBe('https://exemple.org/payer-seance.html');
    expect(regle.PAGE_INSCRIPTION).toBe('https://exemple.org/respiration-holotropique/inscription-etape-2.html');
    expect(regle.PAGE_CRENEAU).toBe('https://exemple.org/rendez-vous/avancer.html');
    expect(regle.PAGE_ORACLE).toBe('https://exemple.org/outils/oracle/commande.html');
    // Les pages ne se règlent plus une à une.
    expect((await appeler('PUT', '/settings/reglages/PAGE_ORACLE', { valeur: 'https://x.org' })).status).toBe(404);
    // Effacée : plus rien, l'ancien emplacement ne revient pas.
    await appeler('DELETE', '/settings/reglages/ORIGINE_SITE');
    expect((await avecReglages(env)).PAGE_ORACLE).toBeUndefined();
    expect((await (await appeler('GET', '/oracle')).json() as any).page).toBe('sans_page');
  });

  it('une valeur hors de sa forme est refusée en le disant ; un réglage inconnu, 404', async () => {
    const r = await appeler('PUT', '/settings/reglages/ORIGINE_SITE', { valeur: 'http://exemple.org' });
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

  it('un ancien secret du Worker ne sert plus : sans la console, la clé manque, et la liste le dit', async () => {
    env.QONTO_JETON_STAGING = 'jeton-du-secret-9876';
    env.ENVIRONNEMENT = 'recette';
    expect((await avecReglages(env)).QONTO_JETON_STAGING).toBeUndefined();
    const liste = await (await appeler('GET', '/settings/providers')).json() as any;
    expect(liste.providers.find((p: any) => p.id === 'qonto_staging')).toMatchObject({ configured: false, source: null });
  });

  it('une base illisible : ce que la console porte manque, le reste de l’environnement demeure', async () => {
    const casse = { ...env, GITHUB_TOKEN: 'ancien', DB: { prepare: () => { throw new Error('base indisponible'); } } };
    const r = await avecReglages(casse);
    expect(r.GITHUB_TOKEN).toBeUndefined();
    expect(r.ENVIRONNEMENT).toBe(casse.ENVIRONNEMENT);
  });
});
