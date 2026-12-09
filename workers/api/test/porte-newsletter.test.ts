/**
 * S'inscrire à la lettre d'information depuis le site, à travers la porte
 * (SPEC §14.5, §14.12 point 2) : la porte de workers/porte, et l'entrée nommée
 * de gestion à la place de la liaison de service. Brevo est simulé ; identités
 * fictives seulement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { envPortes, executer } from './helpers/portes';
import { PortePublique, PorteService } from '../src/index';
import porte from '../../porte/src/index';

const SITE = 'https://recette.luminose.fr';
const CLE = 'repere-cle-brevo-0123';
const CONTACTS = 'https://api.brevo.com/v3/contacts';
const ADRESSE = 'camille.durand@example.org';
const DETOURNEMENT = 'florent@example.org';

let env: any;
let base: TestD1;
let appels: { url: string; entetes: Record<string, string>; corps: any }[];
let reponseBrevo: () => Response | Promise<Response>;
let journal: string[];

const ctx = () => ({ waitUntil: () => {}, passThroughOnException: () => {} }) as unknown as ExecutionContext;
const libre = { limit: async () => ({ success: true }) };
const envPorte = (extra: Record<string, unknown> = {}) => ({
  ENVIRONNEMENT: 'recette', ORIGINE_SITE: SITE,
  GESTION_PUBLIQUE: new PortePublique(ctx(), env), GESTION_SERVICE: new PorteService(ctx(), env),
  LIMITE_NEWSLETTER: libre, ...extra,
});

const inscrire = async (envoi: unknown, extra: Record<string, unknown> = {}) => {
  const r = await porte.fetch(new Request('https://api-recette.luminose.fr/v1/newsletter', {
    method: 'POST', body: JSON.stringify(envoi), headers: { Origin: SITE, 'Content-Type': 'application/json' },
  }), envPorte(extra));
  return { statut: r.status, corps: r.status === 200 ? await r.json() as any : await r.text(), origine: r.headers.get('Access-Control-Allow-Origin') };
};

const liste = (n: number) => executer(base, `UPDATE reglages SET valeur = ${n} WHERE cle = 'newsletter_liste_brevo'`);
const ouvrir = (valeur = 1) => executer(base, `INSERT OR REPLACE INTO reglages (cle, valeur, created_at, updated_at) VALUES ('porte_publique_ouverte', ${valeur}, 0, 0)`);

beforeEach(() => {
  ({ env, base } = envPortes({
    ENVIRONNEMENT: 'recette', BREVO_CLE: CLE, DETOURNEMENT_EMAIL: DETOURNEMENT,
  }));
  ouvrir();
  liste(2);
  appels = [];
  reponseBrevo = () => Response.json({ id: 42 }, { status: 201 });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    appels.push({ url, entetes: init.headers as Record<string, string>, corps: JSON.parse(String(init.body)) });
    return reponseBrevo();
  });
  journal = [];
  for (const niveau of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, niveau).mockImplementation((...a: unknown[]) => { journal.push(a.map(String).join(' ')); });
  }
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('s’inscrire à la lettre — POST /v1/newsletter', () => {
  it('l’adresse part chez Brevo, dans la liste réglée, détournée hors production ; la page reçoit { ok: true }', async () => {
    const r = await inscrire({ email: ADRESSE, site_web: '' });
    expect(r).toEqual({ statut: 200, corps: { ok: true }, origine: SITE });
    expect(appels).toHaveLength(1);
    expect(appels[0].url).toBe(CONTACTS);
    expect(appels[0].entetes['api-key']).toBe(CLE);
    // Les attributs du scénario Make d'avant, et une adresse déjà connue mise à jour plutôt que refusée.
    expect(appels[0].corps).toEqual({
      email: DETOURNEMENT, listIds: [2], updateEnabled: true, attributes: { ABONNE_VIA_SITE_WEB: true, OPT_IN: true },
    });
  });

  it('en production, l’adresse reçue, telle quelle, dans la liste de la production', async () => {
    env.ENVIRONNEMENT = 'production';
    liste(5);
    expect((await inscrire({ email: ADRESSE })).corps).toEqual({ ok: true });
    expect(appels[0].corps).toMatchObject({ email: ADRESSE, listIds: [5] });
  });

  it('une adresse déjà inscrite (Brevo répond 204) : ce n’est pas une erreur', async () => {
    reponseBrevo = () => new Response(null, { status: 204 });
    expect((await inscrire({ email: ADRESSE })).corps).toEqual({ ok: true });
  });

  it('gestion n’en garde rien : aucune ligne écrite dans la base des clients', async () => {
    const tables = (base as any).db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t: any) => t.name);
    const compte = () => tables.map((t: string) => (base as any).db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n).join(',');
    const avant = compte();
    await inscrire({ email: ADRESSE });
    expect(compte()).toBe(avant);
  });

  it('le champ piège rempli : invalide, sans champ nommé, et Brevo n’est pas appelé', async () => {
    expect((await inscrire({ email: ADRESSE, site_web: 'https://example.org' })).corps).toEqual({ ok: false, motif: 'invalide', champs: [] });
    expect(appels).toHaveLength(0);
  });

  it('une adresse fausse ou un champ de plus : invalide, par le nom du champ seulement', async () => {
    expect((await inscrire({ email: 'pas-une-adresse' })).corps).toEqual({ ok: false, motif: 'invalide', champs: ['email'] });
    expect((await inscrire({ email: ADRESSE, prenom: 'Camille' })).corps).toEqual({ ok: false, motif: 'invalide', champs: ['champ_inconnu'] });
    expect(appels).toHaveLength(0);
  });

  it('gestion revalide : un appel direct à l’entrée avec le piège rempli est refusé', async () => {
    const r = await new PortePublique(ctx(), env).newsletter({ email: ADRESSE, site_web: 'x' });
    expect(r).toEqual({ ok: false, motif: 'invalide', champs: [] });
    expect(appels).toHaveLength(0);
  });

  it('la porte coupée : ferme, et rien ne part', async () => {
    ouvrir(0);
    expect((await inscrire({ email: ADRESSE })).corps).toEqual({ ok: false, motif: 'ferme' });
    expect(appels).toHaveLength(0);
  });

  it.each([
    ['sans clé Brevo', () => { env.BREVO_CLE = undefined; }],
    ['sans liste réglée', () => liste(0)],
    ['hors production sans détournement', () => { env.DETOURNEMENT_EMAIL = undefined; }],
    ['hors production avec un détournement multiple', () => { env.DETOURNEMENT_EMAIL = 'a@example.org, b@example.org'; }],
  ])('%s : en attente — la panne (503), et rien ne part', async (_, retirer) => {
    retirer();
    expect((await inscrire({ email: ADRESSE })).statut).toBe(503);
    expect(appels).toHaveLength(0);
  });

  it.each([
    ['Brevo refuse', () => new Response('{"code":"invalid_parameter"}', { status: 400 })],
    ['Brevo en panne', () => new Response('', { status: 500 })],
    ['Brevo injoignable', () => { throw new TypeError('réseau'); }],
  ])('%s : une panne (503), et le journal ne dit qu’un code — ni l’adresse, ni la clé', async (_, brevo) => {
    reponseBrevo = brevo;
    const r = await inscrire({ email: ADRESSE });
    expect(r.statut).toBe(503);
    expect(r.corps).toBe('');
    expect(journal.length).toBeGreaterThan(0);
    for (const ligne of journal) {
      for (const repere of [ADRESSE, DETOURNEMENT, CLE]) expect(ligne).not.toContain(repere);
    }
  });

  it('la base des clients absente : une panne, et Brevo n’est pas appelé', async () => {
    delete env.CLIENTS;
    expect((await inscrire({ email: ADRESSE })).statut).toBe(503);
    expect(appels).toHaveLength(0);
  });

  it('sans limiteur, la porte ne s’ouvre pas', async () => {
    expect((await inscrire({ email: ADRESSE }, { LIMITE_NEWSLETTER: undefined })).statut).toBe(503);
    expect(appels).toHaveLength(0);
  });

  it('la limite atteinte : trop_de_demandes, sans appeler gestion', async () => {
    const pleine = { limit: async () => ({ success: false }) };
    expect((await inscrire({ email: ADRESSE }, { LIMITE_NEWSLETTER: pleine })).corps).toEqual({ ok: false, motif: 'trop_de_demandes' });
    expect(appels).toHaveLength(0);
  });

  it('le préliminaire CORS est servi sur cette adresse', async () => {
    const r = await porte.fetch(new Request('https://api-recette.luminose.fr/v1/newsletter', {
      method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': 'POST' },
    }), envPorte());
    expect(r.status).toBe(204);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
  });
});
