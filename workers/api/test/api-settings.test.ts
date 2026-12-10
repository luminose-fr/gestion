/**
 * Clés des fournisseurs — l'invariant est le silence.
 *
 * Ce qui est vérifié ici n'est pas qu'on puisse poser une clé : c'est qu'on ne
 * puisse JAMAIS la relire. Une seule route qui renvoie la valeur, et la règle 1
 * de CLAUDE.md tombe — sans que rien ne casse, ce qui est bien pire.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv, TestD1 } from './helpers/d1';

let env: ReturnType<typeof makeEnv> & { OPENROUTER_API_KEY?: string };
let token: string;

const call = (path: string, init: RequestInit = {}) =>
  app.fetch(new Request(`https://api.test${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'X-Session-Token': token, ...(init.headers || {}) },
  }), env as any);

const put = (p: string, b: unknown) => call(p, { method: 'PUT', body: JSON.stringify(b) });
const post = (p: string, b: unknown) => call(p, { method: 'POST', body: JSON.stringify(b) });
const json = async (r: Response) => await r.json() as any;

const CLE = 'sk-or-v1-0123456789abcdef';

const seedModel = async (id: string, provider: string) => {
  const ts = Date.now();
  await (env.DB as any).prepare(
    `INSERT INTO ai_models (id, name, api_code, provider, is_default, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`
  ).bind(id, `Modèle ${id}`, `code-${id}`, provider, ts, ts).run();
};

beforeEach(async () => {
  env = makeEnv();
  token = await createSessionToken(env, true);
});

describe('clés des fournisseurs', () => {
  it('liste les adaptateurs connus, sans clé posée', async () => {
    const { providers } = await json(await call('/api/settings/providers'));
    expect(providers.map((p: any) => p.id).sort()).toEqual(['anthropic', 'brevo', 'cloudflare', 'github', 'google_ads_client_id', 'google_ads_client_secret',
      'google_ads_developer_token', 'google_ads_refresh_token', 'onemin', 'openai', 'openrouter', 'openrouter_gestion', 'qonto', 'stancer']);
    // Le bac à sable de Qonto ne se montre qu'hors production.
    // Qonto (29/11/2026) : une clé posée au même endroit, mais pas un adaptateur de modèles. Les accès
    // qui étaient des secrets du Worker les ont rejoints le 10/12/2026 (« code ou console »).
    expect(providers.filter((p: any) => p.service).map((p: any) => p.id)).toEqual(['qonto', 'stancer', 'openrouter_gestion', 'brevo',
      'github', 'google_ads_client_id', 'google_ads_client_secret', 'google_ads_refresh_token', 'google_ads_developer_token', 'cloudflare']);

    const openrouter = providers.find((p: any) => p.id === 'openrouter');
    expect(openrouter).toMatchObject({ configured: false, hint: null, source: null });
  });

  it('pose une clé et n’en rend que l’empreinte', async () => {
    const res = await put('/api/settings/providers/openrouter', { apiKey: CLE });
    expect(res.status).toBe(200);

    const body = await json(res);
    expect(body).toMatchObject({ id: 'openrouter', configured: true, source: 'base' });
    expect(body.hint).toBe('…cdef');
    expect(JSON.stringify(body)).not.toContain(CLE);
  });

  /** LE test : aucune route de lecture ne doit rendre la valeur. */
  it('ne renvoie JAMAIS la clé, ni dans la liste ni dans l’export', async () => {
    await put('/api/settings/providers/openrouter', { apiKey: CLE });

    const liste = JSON.stringify(await json(await call('/api/settings/providers')));
    expect(liste).not.toContain(CLE);

    const sauvegarde = JSON.stringify(await json(await call('/api/export')));
    expect(sauvegarde).not.toContain(CLE);
    expect(sauvegarde).not.toContain('provider_key');
  });

  it('la base l’emporte sur la variable d’environnement', async () => {
    await put('/api/settings/providers/onemin', { apiKey: 'cle-posee-a-la-main' });
    const { providers } = await json(await call('/api/settings/providers'));
    expect(providers.find((p: any) => p.id === 'onemin')).toMatchObject({ source: 'base', hint: '…main' });
  });

  it('effacer la clé coupe l’accès, même avec un ancien secret du même nom (pas de repli, 10/12/2026)', async () => {
    await put('/api/settings/providers/onemin', { apiKey: 'cle-posee-a-la-main' });
    const res = await json(await call('/api/settings/providers/onemin', { method: 'DELETE' }));
    // ONE_MIN_API_KEY existe dans makeEnv : il ne compte plus.
    expect(res).toMatchObject({ configured: false, source: null });
    const { providers } = await json(await call('/api/settings/providers'));
    expect(providers.find((p: any) => p.id === 'onemin')).toMatchObject({ configured: false, source: null });

    expect((env.DB as unknown as TestD1).query("SELECT key FROM app_settings WHERE key LIKE 'provider_key:%'"))
      .toHaveLength(0);
  });

  it('refuse une clé trop courte pour en être une', async () => {
    expect((await put('/api/settings/providers/openrouter', { apiKey: 'x' })).status).toBe(400);
  });

  it('refuse un adaptateur qui n’existe pas', async () => {
    expect((await put('/api/settings/providers/mistral', { apiKey: CLE })).status).toBe(404);
  });

  it('exige un jeton de session', async () => {
    const res = await app.fetch(new Request('https://api.test/api/settings/providers'), env as any);
    expect(res.status).toBe(401);
  });
});

describe('la clé posée est celle qui part au fournisseur', () => {
  it('sert un appel sur un adaptateur sans variable d’environnement', async () => {
    const calls: any[] = [];
    vi.stubGlobal('fetch', async (url: string, init: any) => {
      calls.push({ url: String(url), headers: init.headers });
      return new Response(JSON.stringify({ choices: [{ message: { content: 'réponse' } }] }), { status: 200 });
    });

    await seedModel('m-or', 'openrouter');
    // Sans clé : refus explicite (4xx), pas un appel qui échoue plus loin —
    // et pas un 500, qui ferait passer une configuration manquante pour une panne.
    expect((await post('/api/ai/chat', { modelId: 'm-or', messages: [{ role: 'user', content: 'x' }] })).status).toBe(409);

    await put('/api/settings/providers/openrouter', { apiKey: CLE });
    const res = await post('/api/ai/chat', { modelId: 'm-or', messages: [{ role: 'user', content: 'x' }] });

    expect(res.status).toBe(200);
    expect(calls[0].url).toContain('openrouter.ai');
    expect(calls[0].headers.Authorization).toBe(`Bearer ${CLE}`);
  });
});

describe('modèle par action', () => {
  const creerModele = async (nom: string) =>
    (await json(await post('/api/models', { name: nom, apiCode: `code-${nom}` }))).model;

  it('sans réglage, aucune action n’est affectée ; Illustrer garde le défaut d’avant, Nano Banana Pro', async () => {
    const { actions, familles } = await json(await call('/api/settings/actions'));
    expect(actions).toEqual({});
    expect(familles).toEqual({ illustrer: 'image-nano-banana-pro' });
  });

  it('affecte un modèle à une action et le relit', async () => {
    const modele = await creerModele('Rédacteur premium');
    const res = await put('/api/settings/actions/DRAFT_CONTENT', { modelId: modele.id });
    expect(res.status).toBe(200);

    const { actions } = await json(await call('/api/settings/actions'));
    expect(actions).toEqual({ DRAFT_CONTENT: modele.id });
  });

  /** Un preset qui pointe vers un modèle absent échouerait au moment de rédiger. */
  it('refuse un modèle qui n’est pas au catalogue', async () => {
    expect((await put('/api/settings/actions/DRAFT_CONTENT', { modelId: 'fantome' })).status).toBe(404);
  });

  it('refuse une action inconnue', async () => {
    const modele = await creerModele('M');
    expect((await put('/api/settings/actions/RESUMER_TOUT', { modelId: modele.id })).status).toBe(404);
  });

  it('null remet l’action sur le modèle actif', async () => {
    const modele = await creerModele('M');
    await put('/api/settings/actions/COLD_READ', { modelId: modele.id });
    await put('/api/settings/actions/COLD_READ', { modelId: null });

    const { actions } = await json(await call('/api/settings/actions'));
    expect(actions.COLD_READ).toBeUndefined();
  });

  /** L'ancien Intervieweur n'a plus d'écran : il n'a pas à être réglable. */
  it('ne connaît pas les actions retirées du flux', async () => {
    const modele = await creerModele('M');
    expect((await put('/api/settings/actions/GENERATE_INTERVIEW', { modelId: modele.id })).status).toBe(404);
  });

  it('les presets voyagent dans la sauvegarde, contrairement aux clés', async () => {
    const modele = await creerModele('M');
    await put('/api/settings/actions/DRAFT_CONTENT', { modelId: modele.id });
    await put('/api/settings/providers/openrouter', { apiKey: CLE });

    const sauvegarde = await json(await call('/api/export'));
    const cles = sauvegarde.settings.map((s: any) => s.key);
    expect(cles).toContain('action_model:DRAFT_CONTENT');
    expect(cles.some((k: string) => k.startsWith('provider_key:'))).toBe(false);
  });
});

/**
 * Le tri des listes vit sur le compte, pas dans le navigateur (SPEC §3.7).
 *
 * Ce qui est protégé ici : un réglage illisible ou périmé ne doit JAMAIS
 * empêcher les autres listes de retrouver le leur. Une liste sans réglage
 * repart sur son défaut ; c'est le front qui le connaît, pas le Worker.
 */
describe('tri et filtre retenus par les listes', () => {
  it('sans réglage, aucune liste n’a de tri', async () => {
    const res = await call('/api/settings/vues');
    expect(res.status).toBe(200);
    expect((await json(res)).vues).toEqual({});
  });

  it('pose un tri et le relit tel quel', async () => {
    const pose = await put('/api/settings/vues/ideas', { tri: 'createdAt', sens: 'desc', filtre: 'TO_ANALYZE' });
    expect(pose.status).toBe(200);

    const { vues } = await json(await call('/api/settings/vues'));
    expect(vues.ideas).toEqual({ tri: 'createdAt', sens: 'desc', filtre: 'TO_ANALYZE' });
  });

  it('le filtre est facultatif — une liste qui n’en a pas rend null', async () => {
    await put('/api/settings/vues/series', { tri: 'statut', sens: 'asc' });
    const { vues } = await json(await call('/api/settings/vues'));
    expect(vues.series).toEqual({ tri: 'statut', sens: 'asc', filtre: null });
  });

  it('chaque liste garde le sien', async () => {
    await put('/api/settings/vues/ideas', { tri: 'contenu', sens: 'asc' });
    await put('/api/settings/vues/drafts', { tri: 'format', sens: 'desc' });
    const { vues } = await json(await call('/api/settings/vues'));
    expect(vues.ideas.tri).toBe('contenu');
    expect(vues.drafts.tri).toBe('format');
  });

  it('refuse une liste inconnue', async () => {
    const res = await put('/api/settings/vues/inconnue', { tri: 'contenu', sens: 'asc' });
    expect(res.status).toBe(404);
  });

  it('refuse un sens qui n’en est pas un', async () => {
    const res = await put('/api/settings/vues/ideas', { tri: 'contenu', sens: 'diagonal' });
    expect(res.status).toBe(400);
  });

  /**
   * La colonne n'est PAS validée contre une énumération : elle appartient à
   * l'écran et bouge avec lui. Le Worker n'en garde que la forme, le front
   * retombe sur son défaut s'il ne la connaît plus.
   */
  it('accepte une colonne que le Worker ne connaît pas', async () => {
    const res = await put('/api/settings/vues/ideas', { tri: 'colonneDeDemain', sens: 'asc' });
    expect(res.status).toBe(200);
  });

  it('une valeur illisible en base n’emporte pas les autres listes', async () => {
    await put('/api/settings/vues/ideas', { tri: 'contenu', sens: 'asc' });
    await (env.DB as any).prepare(
      "INSERT INTO app_settings (key, value, updated_at) VALUES ('vue:series', 'ceci n''est pas du JSON', 1)"
    ).run();

    const { vues } = await json(await call('/api/settings/vues'));
    expect(vues.series).toBeUndefined();
    expect(vues.ideas.tri).toBe('contenu');
  });

  it('exige un jeton de session', async () => {
    const res = await app.fetch(new Request('https://api.test/api/settings/vues'), env as any);
    expect(res.status).toBe(401);
  });
});

/**
 * Le 14/09/2026, les surfaces « fichier » du GPT et du Gem existaient à l'écran
 * mais pas ici : le téléchargement réussissait, puis le dépôt était refusé en
 * 404 et la ligne restait « jamais posée ».
 */
describe('dépôts du corpus sur les surfaces', () => {
  it.each(['gpt-fichier', 'gem-fichier'])('note le dépôt du fichier « %s » et le relit', async (surface) => {
    const res = await put(`/api/settings/poses/${surface}`, { profil: 'complet', hash: 'abcdef12' });
    expect(res.status).toBe(200);

    const { poses } = await json(await call('/api/settings/poses'));
    expect(poses[surface]).toMatchObject({ profil: 'complet', hash: 'abcdef12' });
  });

  it('refuse une surface inconnue', async () => {
    const res = await put('/api/settings/poses/inconnue', { profil: 'complet', hash: 'abcdef12' });
    expect(res.status).toBe(404);
  });
});

describe('modèle par famille (03/11/2026)', () => {
  const creerModele = async (nom: string, sortie: 'texte' | 'image' = 'texte') =>
    (await json(await post('/api/models', { name: nom, apiCode: `code-${nom}`, sortie }))).model;

  it('affecte un modèle à une famille, accent compris dans l’adresse, et l’efface', async () => {
    const modele = await creerModele('Opus');
    for (const famille of ['juger', 'synthèse', 'voix']) {
      expect((await put(`/api/settings/familles/${encodeURIComponent(famille)}`, { modelId: modele.id })).status, famille).toBe(200);
    }
    expect((await json(await call('/api/settings/actions'))).familles)
      .toEqual({ juger: modele.id, 'synthèse': modele.id, voix: modele.id, illustrer: 'image-nano-banana-pro' });
    await put('/api/settings/familles/voix', { modelId: null });
    expect((await json(await call('/api/settings/actions'))).familles.voix).toBeUndefined();
  });

  it('un modèle d’image n’écrit pas, un modèle de texte n’illustre pas — par famille comme par action', async () => {
    const texte = await creerModele('Sonnet');
    const image = await creerModele('Flux', 'image');
    const refus = [
      await put('/api/settings/familles/voix', { modelId: image.id }),
      await put('/api/settings/familles/illustrer', { modelId: texte.id }),
      await put('/api/settings/actions/DRAFT_CONTENT', { modelId: image.id }),
    ];
    for (const res of refus) expect(res.status).toBe(409);
    expect((await json(refus[0])).error).toContain("modèle d'image : il n'écrit pas");
    expect((await json(refus[1])).error).toContain('Illustrer attend un modèle d');
    expect((await put('/api/settings/familles/illustrer', { modelId: image.id })).status).toBe(200);
  });

  it('refuse une famille inconnue et un modèle absent', async () => {
    const modele = await creerModele('Haiku');
    expect((await put('/api/settings/familles/resumer', { modelId: modele.id })).status).toBe(404);
    expect((await put('/api/settings/familles/juger', { modelId: 'fantome' })).status).toBe(404);
  });
});
