/**
 * Les modèles de la console, prêtés au serveur MCP (routes/ia-mcp.ts,
 * SPEC §7 v3.11).
 *
 * Ce que ces tests protègent : le jeton du serveur n'ouvre que SES deux routes
 * — jamais `/api/ai/chat` ni le catalogue complet —, aucune clé ne ressort,
 * la mesure se signe `MCP` quoi que dise la requête, et au-delà des plafonds
 * du jour rien ne part chez un fournisseur.
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { BORNES } from '../src/routes/ia-mcp';
import { makeEnv } from './helpers/d1';

const JETON_MCP = 'jeton-du-serveur-mcp-de-test';
const empreinte = async (jeton: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jeton)))]
    .map((o) => o.toString(16).padStart(2, '0')).join('');

let env: ReturnType<typeof makeEnv> & Record<string, any>;
let session: string;
let sortants: { url: string; corps: any; entetes: any }[];

const requete = (chemin: string, methode: string, corps: unknown, auth: { porteur?: string; session?: boolean }) =>
  app.fetch(new Request(`https://api.test${chemin}`, {
    method: methode,
    headers: {
      'Content-Type': 'application/json',
      ...(auth.porteur ? { Authorization: `Bearer ${auth.porteur}` } : {}),
      ...(auth.session ? { 'X-Session-Token': session } : {}),
    },
    ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
  }), env as any);
const mcp = (chemin: string, methode = 'GET', corps?: unknown) => requete(chemin, methode, corps, { porteur: JETON_MCP });
const json = async (r: Response) => await r.json() as any;

const modele = async (id: string, champs: { name?: string; apiCode?: string; provider?: string; sortie?: string; deleted?: boolean } = {}) => {
  const ts = Date.now();
  await (env.DB as any).prepare(
    `INSERT INTO ai_models (id, name, api_code, provider, is_default, sortie, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`,
  ).bind(id, champs.name ?? `Modèle ${id}`, champs.apiCode ?? `code-${id}`, champs.provider ?? 'openrouter',
    champs.sortie ?? 'texte', ts, ts, champs.deleted ? ts : null).run();
};
const reglage = (cle: string, valeur: string) =>
  (env.DB as any).prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)').bind(cle, valeur, Date.now()).run();
const mesuresMcp = () =>
  (env.DB as any).prepare("SELECT * FROM mesures_ia WHERE action = 'MCP'").all().then((r: any) => r.results);
const mesure = (cout: number | null, ilYA = 0) =>
  (env.DB as any).prepare(
    `INSERT INTO mesures_ia (id, action, model_label, provider, cost_usd, duree_ms, ok, created_at)
     VALUES (?, 'MCP', 'x', 'openrouter', ?, 10, 1, ?)`,
  ).bind(crypto.randomUUID(), cout, Date.now() - ilYA).run();

const CLE = 'sk-or-v1-secrete-de-test-1234';
const demande = (champs: Record<string, unknown> = {}) => ({ modele: 'm1', messages: [{ role: 'user', content: 'Relis ce texte.' }], ...champs });

beforeEach(async () => {
  env = { ...makeEnv(), MCP_JETON_EMPREINTE: await empreinte(JETON_MCP) };
  session = await createSessionToken(env, true);
  sortants = [];
  vi.stubGlobal('fetch', async (url: string, init: any) => {
    sortants.push({ url: String(url), corps: JSON.parse(init.body), entetes: init.headers });
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'Deuxième avis : la chute est faible.' } }],
      usage: { prompt_tokens: 12, completion_tokens: 8, cost: 0.004 },
    }), { status: 200 });
  });
  await modele('m1', { name: 'GPT Essai', apiCode: 'openai/gpt-essai' });
  await reglage('provider_key:openrouter', CLE);
});
afterEach(() => vi.unstubAllGlobals());

describe('NORMATIF — le jeton du serveur MCP et les modèles', () => {
  it('ouvre ses deux routes, et seulement elles : ni /api/ai/chat, ni le catalogue complet, ni les réglages', async () => {
    expect((await mcp('/api/ai/mcp/modeles')).status).toBe(200);
    expect((await mcp('/api/ai/mcp', 'POST', demande())).status).toBe(200);
    for (const [chemin, methode, corps] of [
      ['/api/ai/chat', 'POST', { modelId: 'm1', messages: [{ role: 'user', content: 'x' }] }],
      ['/api/ai/test', 'POST', { apiCode: 'x', provider: 'openrouter' }],
      ['/api/ai/image', 'POST', { modelId: 'm1', prompt: 'x'.repeat(30) }],
      ['/api/models', 'GET', undefined],
      ['/api/settings/providers', 'GET', undefined],
    ] as const) {
      expect((await mcp(chemin, methode, corps)).status, `${methode} ${chemin}`).toBe(403);
    }
  });

  it('la liste : les modèles de texte, qui a une clé, quelle famille s’en sert — et jamais une clé', async () => {
    await modele('m2', { name: 'Claude Essai', provider: 'anthropic' });
    await modele('img', { name: 'Image Essai', sortie: 'image' });
    await modele('ancien', { deleted: true });
    await reglage('famille_model:juger', 'm1');
    const res = await mcp('/api/ai/mcp/modeles');
    const corps = await json(res);
    expect(corps.items.map((m: any) => m.id)).toEqual(['m2', 'm1']);
    expect(corps.items.find((m: any) => m.id === 'm1')).toMatchObject({ provider: 'openrouter', apiCode: 'openai/gpt-essai', cle: true, familles: ['juger'] });
    expect(corps.items.find((m: any) => m.id === 'm2')).toMatchObject({ provider: 'anthropic', cle: false, familles: [] });
    expect(corps.plafonds).toEqual({ appels: 100, coutUsd: 5 });
    expect(JSON.stringify(corps)).not.toContain(CLE.slice(-8));
  });

  it('une demande : le modèle par son code, la clé posée part chez le fournisseur, la mesure se signe MCP', async () => {
    const res = await mcp('/api/ai/mcp', 'POST', demande({ modele: 'openai/gpt-essai', system: 'Sois bref.', action: undefined }));
    expect(res.status).toBe(200);
    const corps = await json(res);
    expect(corps).toMatchObject({
      text: 'Deuxième avis : la chute est faible.',
      modele: { id: 'm1', name: 'GPT Essai', provider: 'openrouter' },
      usage: { entree: 12, sortie: 8, coutUsd: 0.004 },
      jour: { appels: 1 },
    });
    expect(JSON.stringify(corps)).not.toContain(CLE.slice(-8));
    expect(sortants).toHaveLength(1);
    expect(sortants[0].url).toContain('openrouter.ai');
    expect(sortants[0].corps.model).toBe('openai/gpt-essai');
    // Aucune feuille de salle : le modèle lit ce que l'appelant envoie, et rien d'autre.
    expect(JSON.stringify(sortants[0].corps.messages)).not.toMatch(/Luminose/);
    await new Promise((r) => setTimeout(r, 0));
    expect(await mesuresMcp()).toEqual([expect.objectContaining({ action: 'MCP', model_id: 'm1', ok: 1, feuille_car: 0 })]);
  });

  it('la requête ne choisit ni l’action de la mesure, ni la feuille : un champ de trop est refusé', async () => {
    const res = await mcp('/api/ai/mcp', 'POST', demande({ action: 'DRAFT_CONTENT' }));
    expect(res.status).toBe(400);
    expect(sortants).toHaveLength(0);
  });

  it('un nom ambigu se refuse avec les identifiants ; un modèle inconnu, d’image, ou sans clé aussi — rien ne part', async () => {
    await modele('m3', { name: 'Double', apiCode: 'meme-code', provider: 'openrouter' });
    await modele('m4', { name: 'Double', apiCode: 'meme-code', provider: 'onemin' });
    await modele('img', { name: 'Image Essai', sortie: 'image' });
    await modele('m5', { provider: 'openai' });
    const cas: [string, number, RegExp][] = [
      ['meme-code', 409, /2 modèles.*id m3.*id m4|2 modèles.*id m4.*id m3/],
      ['fantome', 404, /« fantome » n'est ni au catalogue de la console, ni un code OpenRouter/],
      ['Gemini 4 argon', 404, /ni un code OpenRouter/],
      ['img', 409, /modèle d'image/],
      ['m5', 409, /Aucune clé configurée pour le fournisseur « openai »/],
    ];
    for (const [nom, statut, message] of cas) {
      const res = await mcp('/api/ai/mcp', 'POST', demande({ modele: nom }));
      expect(res.status, nom).toBe(statut);
      expect((await json(res)).error, nom).toMatch(message);
    }
    // L'identifiant exact l'emporte sur l'ambiguïté.
    expect((await mcp('/api/ai/mcp', 'POST', demande({ modele: 'm3' }))).status).toBe(200);
    expect(sortants).toHaveLength(1);
  });

  it('hors du catalogue, un code OpenRouter part tel quel, avec la clé d’OpenRouter, mesuré et plafonné pareil', async () => {
    const res = await mcp('/api/ai/mcp', 'POST', demande({ modele: 'google/gemini-4-argon' }));
    expect(res.status).toBe(200);
    expect((await json(res)).modele).toEqual({ id: null, name: 'google/gemini-4-argon', provider: 'openrouter', apiCode: 'google/gemini-4-argon', horsCatalogue: true });
    expect(sortants[0].url).toContain('openrouter.ai');
    expect(sortants[0].corps.model).toBe('google/gemini-4-argon');
    await new Promise((r) => setTimeout(r, 0));
    expect(await mesuresMcp()).toEqual([expect.objectContaining({ action: 'MCP', model_id: null, model_label: 'google/gemini-4-argon', provider: 'openrouter', ok: 1 })]);

    // Sans clé OpenRouter, le même refus que pour un modèle du catalogue.
    await (env.DB as any).prepare("DELETE FROM app_settings WHERE key = 'provider_key:openrouter'").run();
    const sansCle = await mcp('/api/ai/mcp', 'POST', demande({ modele: 'google/gemini-4-argon' }));
    expect(sansCle.status).toBe(409);
    expect(sortants).toHaveLength(1);
  });

  it('le plafond compte aussi les appels hors catalogue', async () => {
    env.MCP_IA_APPELS_MAX_JOUR = '1';
    expect((await mcp('/api/ai/mcp', 'POST', demande({ modele: 'mistralai/mistral-large' }))).status).toBe(200);
    await new Promise((r) => setTimeout(r, 0));
    expect((await mcp('/api/ai/mcp', 'POST', demande({ modele: 'mistralai/mistral-large' }))).status).toBe(429);
    expect(sortants).toHaveLength(1);
  });

  it('les bornes de taille : au-delà, refus avant tout appel', async () => {
    const trop = 'x'.repeat(BORNES.total - 10);
    const res = await mcp('/api/ai/mcp', 'POST', demande({ system: 'y'.repeat(20), messages: [{ role: 'user', content: trop }] }));
    expect(res.status).toBe(400);
    expect((await mcp('/api/ai/mcp', 'POST', demande({ messages: [{ role: 'user', content: '  ' }] }))).status).toBe(400);
    expect(sortants).toHaveLength(0);
  });

  it('plafond d’appels sur 24 heures : refus, rien ne part ; les mesures d’hier ne comptent pas', async () => {
    env.MCP_IA_APPELS_MAX_JOUR = '2';
    await mesure(null, 25 * 60 * 60 * 1000);
    await mesure(null);
    expect((await mcp('/api/ai/mcp', 'POST', demande())).status).toBe(200);
    await new Promise((r) => setTimeout(r, 0));
    const res = await mcp('/api/ai/mcp', 'POST', demande());
    expect(res.status).toBe(429);
    expect((await json(res)).error).toMatch(/2 appels sur les dernières 24 heures \(MCP_IA_APPELS_MAX_JOUR = 2\)/);
    expect(sortants).toHaveLength(1);
  });

  it('plafond en dollars : refus, rien ne part ; un plafond illisible ferme la route', async () => {
    env.MCP_IA_COUT_MAX_JOUR_USD = '1';
    await mesure(0.6);
    await mesure(0.5);
    const res = await mcp('/api/ai/mcp', 'POST', demande());
    expect(res.status).toBe(429);
    expect((await json(res)).error).toMatch(/1\.10 \$ dépensés/);
    env.MCP_IA_COUT_MAX_JOUR_USD = 'beaucoup';
    expect((await mcp('/api/ai/mcp', 'POST', demande())).status).toBe(409);
    expect(sortants).toHaveLength(0);
  });

  it('une panne du fournisseur revient en clair, et se mesure', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { message: 'Insufficient credits' } }), { status: 402 }));
    const res = await mcp('/api/ai/mcp', 'POST', demande());
    expect(res.status).toBe(502);
    expect((await json(res)).error).toMatch(/GPT Essai \(openrouter\) : .*Insufficient credits/);
    await new Promise((r) => setTimeout(r, 0));
    expect(await mesuresMcp()).toEqual([expect.objectContaining({ ok: 0 })]);
  });

  it('la console garde /api/ai/chat, et peut lire ces routes avec sa session', async () => {
    expect((await requete('/api/ai/mcp/modeles', 'GET', undefined, { session: true })).status).toBe(200);
    expect((await requete('/api/ai/chat', 'POST', { modelId: 'm1', messages: [{ role: 'user', content: 'x' }] }, { session: true })).status).toBe(200);
  });
});
