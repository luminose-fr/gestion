/**
 * Les modèles de la console, prêtés au serveur MCP (routes/ia-mcp.ts,
 * SPEC §7 v3.11, §7.1 v3.15).
 *
 * Ce que ces tests protègent : le jeton du serveur n'ouvre que SES routes —
 * jamais `/api/ai/chat` ni le catalogue complet —, aucune clé ne ressort, une
 * demande est un travail rangé en base et exécuté par la file, la même clé
 * d'idempotence n'appelle jamais deux fois le fournisseur, les plafonds
 * comptent une demande dès qu'elle est lancée, et rien du contenu ne reste
 * au-delà de 24 heures ni ne passe dans les journaux du Worker.
 *
 * Le fournisseur est simulé : aucun appel réel. La file aussi — elle range les
 * messages, et le test joue le consommateur (`executerDemande`) quand il veut.
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { executerDemande, purgerIa } from '../src/routes/ia-mcp';
import { makeEnv } from './helpers/d1';

const JETON_MCP = 'jeton-du-serveur-mcp-de-test';
const empreinte = async (jeton: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jeton)))]
    .map((o) => o.toString(16).padStart(2, '0')).join('');

let env: ReturnType<typeof makeEnv> & Record<string, any>;
let session: string;
let sortants: { url: string; corps: any }[];
let file: { numero: number }[];
/** Le fournisseur simulé : une réponse tout de suite, ou une promesse que le test tient. */
let repondre: (url: string, corps: any) => Response | Promise<Response>;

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
const db = () => env.DB as any;

const modele = async (id: string, champs: { name?: string; apiCode?: string; provider?: string; sortie?: string; deleted?: boolean } = {}) => {
  const ts = Date.now();
  await db().prepare(
    `INSERT INTO ai_models (id, name, api_code, provider, is_default, sortie, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`,
  ).bind(id, champs.name ?? `Modèle ${id}`, champs.apiCode ?? `code-${id}`, champs.provider ?? 'openrouter',
    champs.sortie ?? 'texte', ts, ts, champs.deleted ? ts : null).run();
};
const reglage = (cle: string, valeur: string) =>
  db().prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)').bind(cle, valeur, Date.now()).run();
const demandes = () => db().prepare('SELECT * FROM ia_demandes ORDER BY numero').all().then((r: any) => r.results);
const mesuresMcp = () => db().prepare("SELECT * FROM mesures_ia WHERE action = 'MCP'").all().then((r: any) => r.results);
const versChez = (morceau: string) => sortants.filter((s) => s.url.includes(morceau));

const CLE = 'sk-or-v1-secrete-de-test-1234';
const SECRET = 'Le texte confidentiel à relire, mot pour mot.';
const demande = (champs: Record<string, unknown> = {}) => ({ modele: 'm1', messages: [{ role: 'user', content: SECRET }], ...champs });

/** Lance une demande, puis joue le consommateur : ce que fait la file en production. */
const lancerEtExecuter = async (champs: Record<string, unknown> = {}) => {
  const res = await mcp('/api/ai/mcp', 'POST', demande(champs));
  const corps = await json(res);
  if (res.status === 201) await executerDemande(env as any, corps.numero);
  return { res, corps };
};

const OPENROUTER_OK = () => new Response(JSON.stringify({
  id: 'gen-essai-1',
  choices: [{ message: { content: 'Deuxième avis :\n```\nla chute est faible\n```' } }],
  usage: { prompt_tokens: 12, completion_tokens: 900, cost: 0.004, completion_tokens_details: { reasoning_tokens: 850 } },
}), { status: 200 });

beforeEach(async () => {
  env = { ...makeEnv(), MCP_JETON_EMPREINTE: await empreinte(JETON_MCP) };
  file = [];
  env.IA_FILE = { send: async (m: { numero: number }) => { file.push(m); } };
  session = await createSessionToken(env, true);
  sortants = [];
  repondre = () => OPENROUTER_OK();
  vi.stubGlobal('fetch', async (url: string, init: any) => {
    sortants.push({ url: String(url), corps: init?.body ? JSON.parse(init.body) : null });
    return repondre(String(url), init?.body ? JSON.parse(init.body) : null);
  });
  await modele('m1', { name: 'GPT Essai', apiCode: 'openai/gpt-essai' });
  await reglage('provider_key:openrouter', CLE);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('NORMATIF — le jeton du serveur MCP et les modèles', () => {
  it('ouvre ses routes, et seulement elles : ni /api/ai/chat, ni le catalogue complet, ni les réglages', async () => {
    expect((await mcp('/api/ai/mcp/modeles')).status).toBe(200);
    const cree = await mcp('/api/ai/mcp', 'POST', demande());
    expect(cree.status).toBe(201);
    expect((await mcp(`/api/ai/mcp/demandes/${(await json(cree)).numero}`)).status).toBe(200);
    expect((await mcp('/api/ai/mcp/journal')).status).toBe(200);
    expect((await mcp('/api/ai/mcp/pieces')).status).toBe(200);
    for (const [chemin, methode, corps] of [
      ['/api/ai/chat', 'POST', { modelId: 'm1', messages: [{ role: 'user', content: 'x' }] }],
      ['/api/ai/test', 'POST', { apiCode: 'x', provider: 'openrouter' }],
      ['/api/ai/image', 'POST', { modelId: 'm1', prompt: 'x'.repeat(30) }],
      ['/api/models', 'GET', undefined],
      ['/api/settings/providers', 'GET', undefined],
      ['/api/mesures/mcp', 'GET', undefined],
    ] as const) {
      expect((await mcp(chemin, methode, corps)).status, `${methode} ${chemin}`).toBe(403);
    }
  });

  it('la liste : les modèles de texte, qui a une clé, quelle famille s’en sert — et jamais une clé', async () => {
    await modele('m2', { name: 'Claude Essai', provider: 'anthropic' });
    await modele('img', { name: 'Image Essai', sortie: 'image' });
    await modele('ancien', { deleted: true });
    await reglage('famille_model:juger', 'm1');
    const corps = await json(await mcp('/api/ai/mcp/modeles'));
    expect(corps.items.map((m: any) => m.id)).toEqual(['m2', 'm1']);
    expect(corps.items.find((m: any) => m.id === 'm1')).toMatchObject({ provider: 'openrouter', apiCode: 'openai/gpt-essai', cle: true, familles: ['juger'] });
    expect(corps.items.find((m: any) => m.id === 'm2')).toMatchObject({ provider: 'anthropic', cle: false, familles: [] });
    expect(corps.plafonds).toEqual({ appels: 100, coutUsd: 5, taille: 200_000 });
    expect(JSON.stringify(corps)).not.toContain(CLE.slice(-8));
  });
});

describe('NORMATIF — une demande est un travail, exécuté par la file', () => {
  it('créée en attente, la file ne reçoit que son numéro ; exécutée, elle se relit finie, texte intact, décompte complet, mesurée MCP', async () => {
    const res = await mcp('/api/ai/mcp', 'POST', demande({ system: 'Sois bref.', effort: 'moyen', maxTokens: 2000 }));
    expect(res.status).toBe(201);
    const cree = await json(res);
    expect(cree).toMatchObject({ statut: 'en_attente', existante: false, modele: { id: 'm1', provider: 'openrouter' }, avertissements: [] });
    expect(file).toEqual([{ numero: cree.numero }]);
    expect(sortants).toHaveLength(0);

    await executerDemande(env as any, cree.numero);
    expect(versChez('openrouter.ai')).toHaveLength(1);
    const envoye = sortants[0].corps;
    expect(envoye).toMatchObject({ model: 'openai/gpt-essai', reasoning: { effort: 'medium' }, max_tokens: 2000 });
    // Aucune feuille de salle : le modèle lit ce que l'appelant envoie, et rien d'autre.
    expect(envoye.messages).toEqual([{ role: 'system', content: 'Sois bref.' }, { role: 'user', content: SECRET }]);

    const lu = await json(await mcp(`/api/ai/mcp/demandes/${cree.numero}`));
    expect(lu).toMatchObject({
      statut: 'finie', reponse: 'Deuxième avis :\n```\nla chute est faible\n```',
      usage: { entree: 12, sortie: 900, raisonnement: 850, coutUsd: 0.004 }, generationId: 'gen-essai-1',
    });
    expect(JSON.stringify(lu)).not.toContain(SECRET);
    expect(await mesuresMcp()).toEqual([expect.objectContaining({ action: 'MCP', model_id: 'm1', ok: 1, feuille_car: 0, cost_usd: 0.004 })]);
  });

  it('une réponse longue : en cours tant que le fournisseur réfléchit, puis la réponse', async () => {
    let tenir: ((r: Response) => void) | undefined;
    repondre = () => new Promise<Response>((r) => { tenir = r; });
    const cree = await json(await mcp('/api/ai/mcp', 'POST', demande()));
    const execution = executerDemande(env as any, cree.numero);
    await vi.waitFor(() => expect(tenir).toBeTypeOf('function'));
    expect((await json(await mcp(`/api/ai/mcp/demandes/${cree.numero}`))).statut).toBe('en_cours');
    tenir!(OPENROUTER_OK());
    await execution;
    expect(await json(await mcp(`/api/ai/mcp/demandes/${cree.numero}`))).toMatchObject({ statut: 'finie', reponse: expect.stringContaining('Deuxième avis') });
  });

  it('une livraison répétée par la file ne rappelle pas le fournisseur', async () => {
    const { corps } = await lancerEtExecuter();
    await executerDemande(env as any, corps.numero);
    expect(versChez('openrouter.ai')).toHaveLength(1);
  });

  it('la même clé deux fois : la même demande, un seul appel au fournisseur', async () => {
    const premiere = await lancerEtExecuter({ cle: 'relecture-feuille-1' });
    const seconde = await json(await mcp('/api/ai/mcp', 'POST', demande({ cle: 'relecture-feuille-1' })));
    expect(seconde).toMatchObject({ numero: premiere.corps.numero, existante: true, statut: 'finie' });
    expect(file).toHaveLength(1);
    expect(versChez('openrouter.ai')).toHaveLength(1);
    expect(await demandes()).toHaveLength(1);
  });

  it('un fournisseur en erreur : échouée, comptée dans le plafond, visible au journal', async () => {
    env.MCP_IA_APPELS_MAX_JOUR = '1';
    repondre = () => new Response(JSON.stringify({ error: { message: 'Insufficient credits' } }), { status: 402 });
    const { corps } = await lancerEtExecuter();
    const lu = await json(await mcp(`/api/ai/mcp/demandes/${corps.numero}`));
    expect(lu.statut).toBe('echouee');
    expect(lu.erreur).toMatch(/GPT Essai \(openrouter\) : .*Insufficient credits/);
    const journal = await json(await mcp('/api/ai/mcp/journal'));
    expect(journal.items).toEqual([expect.objectContaining({ numero: corps.numero, statut: 'echouee', erreur: expect.stringMatching(/Insufficient/) })]);
    expect(journal.jour.appels).toBe(1);
    const refus = await mcp('/api/ai/mcp', 'POST', demande());
    expect(refus.status).toBe(429);
    expect((await json(refus)).error).toMatch(/1 appels sur les dernières 24 heures \(MCP_IA_APPELS_MAX_JOUR = 1\)/);
    expect(await mesuresMcp()).toEqual([expect.objectContaining({ ok: 0 })]);
  });

  it('une demande lancée compte dans le plafond avant d’être finie ; le plafond en dollars compte sa dépense', async () => {
    env.MCP_IA_APPELS_MAX_JOUR = '1';
    expect((await mcp('/api/ai/mcp', 'POST', demande())).status).toBe(201);
    expect((await mcp('/api/ai/mcp', 'POST', demande())).status).toBe(429);

    env.MCP_IA_APPELS_MAX_JOUR = '10';
    env.MCP_IA_COUT_MAX_JOUR_USD = '0.003';
    await executerDemande(env as any, 1);
    const res = await mcp('/api/ai/mcp', 'POST', demande());
    expect(res.status).toBe(429);
    expect((await json(res)).error).toMatch(/0\.00 \$ dépensés.*MCP_IA_COUT_MAX_JOUR_USD = 0\.003/);
    env.MCP_IA_COUT_MAX_JOUR_USD = 'beaucoup';
    expect((await mcp('/api/ai/mcp', 'POST', demande())).status).toBe(409);
  });

  it('sans file reliée, la demande est refusée en le disant, rien n’est rangé', async () => {
    delete env.IA_FILE;
    const res = await mcp('/api/ai/mcp', 'POST', demande());
    expect(res.status).toBe(409);
    expect((await json(res)).error).toMatch(/IA_FILE/);
    expect(await demandes()).toHaveLength(0);
  });

  it('un nom ambigu, un modèle inconnu, d’image ou sans clé : refusés à la création, rien n’est rangé', async () => {
    await modele('m3', { name: 'Double', apiCode: 'meme-code', provider: 'openrouter' });
    await modele('m4', { name: 'Double', apiCode: 'meme-code', provider: 'onemin' });
    await modele('img', { name: 'Image Essai', sortie: 'image' });
    await modele('m5', { provider: 'openai' });
    for (const [nom, statut, message] of [
      ['meme-code', 409, /2 modèles/],
      ['fantome', 404, /ni au catalogue de la console, ni un code OpenRouter/],
      ['Gemini 4 argon', 404, /ni un code OpenRouter/],
      ['img', 409, /modèle d'image/],
      ['m5', 409, /Aucune clé configurée pour le fournisseur « openai »/],
    ] as [string, number, RegExp][]) {
      const res = await mcp('/api/ai/mcp', 'POST', demande({ modele: nom }));
      expect(res.status, nom).toBe(statut);
      expect((await json(res)).error, nom).toMatch(message);
    }
    expect(await demandes()).toHaveLength(0);
  });

  it('hors du catalogue, un code OpenRouter part tel quel, mesuré pareil', async () => {
    const { corps } = await lancerEtExecuter({ modele: 'google/gemini-4-neon' });
    expect(corps.modele).toEqual({ id: null, name: 'google/gemini-4-neon', apiCode: 'google/gemini-4-neon', provider: 'openrouter' });
    expect(sortants[0].corps.model).toBe('google/gemini-4-neon');
    expect(await mesuresMcp()).toEqual([expect.objectContaining({ model_id: null, model_label: 'google/gemini-4-neon' })]);
  });
});

describe('NORMATIF — l’effort et la longueur', () => {
  it('chez Anthropic, l’effort ne part pas, et la demande le dit ; max_tokens, lui, passe', async () => {
    await modele('claude', { name: 'Claude Essai', apiCode: 'claude-essai', provider: 'anthropic' });
    await reglage('provider_key:anthropic', 'sk-ant-essai');
    repondre = () => new Response(JSON.stringify({ content: [{ type: 'text', text: 'Bien.' }], usage: { input_tokens: 5, output_tokens: 2 }, stop_reason: 'end_turn' }), { status: 200 });
    const { corps } = await lancerEtExecuter({ modele: 'claude', effort: 'haut', maxTokens: 3000 });
    expect(corps.avertissements).toEqual(['effort non transmis : fournisseur anthropic']);
    const envoye = versChez('anthropic.com')[0].corps;
    expect(envoye.max_tokens).toBe(3000);
    expect(JSON.stringify(envoye)).not.toMatch(/effort|reasoning/);
    expect((await json(await mcp(`/api/ai/mcp/demandes/${corps.numero}`))).avertissements).toEqual(['effort non transmis : fournisseur anthropic']);
  });

  it('sans effort ni longueur, rien ne part de plus qu’avant', async () => {
    await lancerEtExecuter();
    expect(sortants[0].corps).not.toHaveProperty('reasoning');
    expect(sortants[0].corps).not.toHaveProperty('max_tokens');
  });
});

describe('NORMATIF — les pièces', () => {
  const deposer = async (titre: string, texte: string) => json(await mcp('/api/ai/mcp/pieces', 'POST', { titre, texte }));

  it('déposées une fois, assemblées dans l’ordre donné devant le premier message de l’utilisateur ; la liste ne rend jamais le texte', async () => {
    const a = await deposer('Feuille de conduite', 'AAA');
    const b = await deposer('Plan directeur', 'BBB');
    expect(a).toMatchObject({ titre: 'Feuille de conduite', taille: 3 });
    const liste = await json(await mcp('/api/ai/mcp/pieces'));
    expect(liste.items.map((p: any) => p.id)).toEqual([a.id, b.id]);
    expect(JSON.stringify(liste)).not.toMatch(/AAA|BBB/);

    await lancerEtExecuter({ pieces: [b.id, a.id], messages: [{ role: 'user', content: 'Trois questions.' }] });
    const user = sortants[0].corps.messages.find((m: any) => m.role === 'user');
    expect(user.content).toBe('==== Plan directeur ====\nBBB\n\n==== Feuille de conduite ====\nAAA\n\nTrois questions.');
  });

  it('une pièce expirée ou inconnue est refusée avec son identifiant ; supprimée, elle disparaît', async () => {
    const a = await deposer('Vieille', 'x');
    await db().prepare('UPDATE ia_pieces SET expire_at = ? WHERE id = ?').bind(Date.now() - 1, a.id).run();
    const res = await mcp('/api/ai/mcp', 'POST', demande({ pieces: [a.id, 'p-inconnue'] }));
    expect(res.status).toBe(404);
    expect((await json(res)).error).toMatch(new RegExp(`${a.id}, p-inconnue`));
    const b = await deposer('Neuve', 'y');
    expect((await mcp(`/api/ai/mcp/pieces/${b.id}`, 'DELETE')).status).toBe(200);
    expect((await mcp(`/api/ai/mcp/pieces/${b.id}`, 'DELETE')).status).toBe(404);
    expect(await demandes()).toHaveLength(0);
  });

  it('la limite de taille s’applique après l’assemblage, et se règle', async () => {
    env.MCP_IA_TAILLE_MAX = '100';
    const a = await deposer('Long', 'x'.repeat(90));
    const res = await mcp('/api/ai/mcp', 'POST', demande({ pieces: [a.id], messages: [{ role: 'user', content: 'Question ?' }] }));
    expect(res.status).toBe(400);
    expect((await json(res)).error).toMatch(/pièces et consigne comprises : 100 au plus \(MCP_IA_TAILLE_MAX\)/);
    env.MCP_IA_TAILLE_MAX = '1000';
    expect((await mcp('/api/ai/mcp', 'POST', demande({ pieces: [a.id] }))).status).toBe(201);
  });
});

describe('NORMATIF — la conservation et les journaux', () => {
  it('24 heures après la fin : contenu et réponse effacés, pièces parties, la ligne reste au journal', async () => {
    const piece = await json(await mcp('/api/ai/mcp/pieces', 'POST', { titre: 'Pièce', texte: 'texte de la pièce' }));
    const { corps } = await lancerEtExecuter({ pieces: [piece.id] });
    const lendemain = Date.now() + 24 * 60 * 60 * 1000 + 60_000;
    await purgerIa(env as any, lendemain);
    const [ligne] = await demandes();
    expect(ligne).toMatchObject({ numero: corps.numero, statut: 'finie', contenu: null, reponse: null, cout_usd: 0.004 });
    expect(ligne.efface_at).toBe(lendemain);
    expect(await db().prepare('SELECT COUNT(*) AS n FROM ia_pieces').first()).toEqual({ n: 0 });
    expect(await json(await mcp(`/api/ai/mcp/demandes/${corps.numero}`))).toMatchObject({ statut: 'finie', reponse: null, effacee: true });
  });

  it('une demande perdue en route devient expirée', async () => {
    const cree = await json(await mcp('/api/ai/mcp', 'POST', demande()));
    await db().prepare('UPDATE ia_demandes SET created_at = ? WHERE numero = ?').bind(Date.now() - 21 * 60 * 1000, cree.numero).run();
    expect((await json(await mcp(`/api/ai/mcp/demandes/${cree.numero}`))).statut).toBe('expiree');
    await purgerIa(env as any, Date.now());
    expect((await demandes())[0]).toMatchObject({ statut: 'expiree' });
    // Prise trop tard, elle n'appelle plus personne.
    await executerDemande(env as any, cree.numero);
    expect(versChez('openrouter.ai')).toHaveLength(0);
  });

  it('le journal complète un coût OpenRouter manquant par l’identifiant de génération', async () => {
    repondre = (url) => (url.includes('/generation')
      ? new Response(JSON.stringify({ data: { total_cost: 0.0123, native_tokens_reasoning: 4000 } }), { status: 200 })
      : new Response(JSON.stringify({ id: 'gen-sans-cout', choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 }));
    await lancerEtExecuter();
    const journal = await json(await mcp('/api/ai/mcp/journal'));
    expect(journal.items[0]).toMatchObject({ generationId: 'gen-sans-cout', usage: { coutUsd: 0.0123, raisonnement: 4000 } });
    expect(versChez('/generation?id=gen-sans-cout')).toHaveLength(1);
    expect(JSON.stringify(journal)).not.toContain(SECRET);
  });

  it('rien du contenu dans les journaux du Worker, même quand tout échoue', async () => {
    const espions = (['log', 'info', 'warn', 'error', 'debug'] as const).map((n) => vi.spyOn(console, n).mockImplementation(() => {}));
    repondre = () => { throw new Error(`réseau coupé au milieu de « ${SECRET} »`); };
    await lancerEtExecuter();
    env.IA_FILE = { send: async () => { throw new Error(SECRET); } };
    await mcp('/api/ai/mcp', 'POST', demande());
    const ecrit = espions.flatMap((e) => e.mock.calls.flat().map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a))));
    expect(ecrit.join('\n')).not.toContain(SECRET);
  });

  it('la console lit le résumé des 24 heures : lancées, finies, échouées', async () => {
    await lancerEtExecuter();
    repondre = () => new Response('{}', { status: 400 });
    await lancerEtExecuter();
    await mcp('/api/ai/mcp', 'POST', demande());
    const res = await requete('/api/mesures/mcp', 'GET', undefined, { session: true });
    expect(await json(res)).toEqual({ lancees: 3, finies: 1, echouees: 1, enCours: 1 });
  });
});
