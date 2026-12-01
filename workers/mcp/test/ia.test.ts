/**
 * Les modèles de la console — décision du 02/12/2026
 * (workers/mcp/decisions/2026-12-02-modeles-ia.md).
 *
 * La console est simulée par ses deux routes, sous leur forme exacte ; ce
 * qu'elle accepte, mesure et plafonne est testé de son côté
 * (workers/api/test/api-ia-mcp.test.ts). Ici : ce qui part chez elle, et
 * seulement quand il le faut.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { appelerOutil, creerEnv, simulerFetch, texteDe, type Appel } from './aides';

afterEach(() => vi.unstubAllGlobals());

const CONSOLE = 'https://gestion.luminose.fr';
const IA = ['ads:lire', 'ia:appeler'];
const JOUR = { appels: 3, coutUsd: 0.0123, sansPrix: 1 };
const PLAFONDS = { appels: 100, coutUsd: 5 };

const simulerConsole = (options: { refus?: { statut: number; corps: unknown }; texte?: string } = {}) => {
  const appels = simulerFetch((a: Appel) => {
    if (!a.url.startsWith(CONSOLE)) return undefined;
    const chemin = new URL(a.url).pathname;
    if (options.refus) return Response.json(options.refus.corps, { status: options.refus.statut });
    if (chemin === '/api/ai/mcp/modeles' && a.methode === 'GET') {
      return Response.json({
        items: [
          { id: 'm2', name: 'Claude Essai', apiCode: 'claude-essai', provider: 'anthropic', vendor: 'Anthropic', cost: '$$$', strengths: 'nuance',
            bestUseCases: 'relecture', textQuality: 'excellente', isDefault: true, familles: ['porter_la_voix'], cle: true },
          { id: 'm1', name: 'GPT Essai', apiCode: 'openai/gpt-essai', provider: 'openrouter', vendor: null, cost: null, strengths: null,
            bestUseCases: null, textQuality: null, isDefault: false, familles: [], cle: false },
        ],
        jour: JOUR, plafonds: PLAFONDS,
      });
    }
    if (chemin === '/api/ai/mcp' && a.methode === 'POST') {
      return Response.json({
        text: options.texte ?? 'Deuxième avis : la chute est faible.',
        modele: { id: 'm1', name: 'GPT Essai', provider: 'openrouter', apiCode: 'openai/gpt-essai' },
        usage: { entree: 1200, sortie: 80, coutUsd: 0.004 }, dureeMs: 3200,
        jour: { appels: 4, coutUsd: 0.0163, sansPrix: 1 }, plafonds: PLAFONDS,
      });
    }
    return Response.json({ error: 'Not found' }, { status: 404 });
  });
  return { appels, versConsole: () => appels.filter((a) => a.url.startsWith(CONSOLE)) };
};

describe('NORMATIF — ia_modeles_lister', () => {
  it('lit la console avec le jeton du serveur, sans case à cocher, et dit qui a une clé', async () => {
    const env = creerEnv();
    const { versConsole } = simulerConsole();
    const t = texteDe((await appelerOutil(env, 'ia_modeles_lister', {}, ['ads:lire'])).corps);
    expect(t).toMatch(/^2 modèles de texte au catalogue\./);
    expect(t).toContain('- « Claude Essai » — id m2 — anthropic · code claude-essai · éditeur Anthropic · clé posée · modèle par défaut · famille : porter_la_voix');
    expect(t).toContain('coût : $$$ · écriture : excellente · forces : nuance · usages : relecture');
    expect(t).toContain('- « GPT Essai » — id m1 — openrouter · code openai/gpt-essai · SANS CLÉ — ne répondra pas');
    expect(t).toMatch(/Sur 24 heures, les appels de Claude : 3 sur 100, 0,0123 \$ sur 5,00 \$ — plus 1 appel dont le fournisseur ne dit pas le prix\./);
    expect(versConsole()).toHaveLength(1);
    expect(versConsole()[0].entetes.authorization).toBe('Bearer jeton-console-de-test');
  });
});

describe('NORMATIF — ia_demander', () => {
  it('sans la case « Interroger les modèles », refus — rien ne part chez la console', async () => {
    const env = creerEnv();
    const { versConsole } = simulerConsole();
    const { corps } = await appelerOutil(env, 'ia_demander', { modele: 'm1', prompt: 'Relis.' }, ['ads:lire', 'contenus:ecrire']);
    expect(corps.result.isError).toBe(true);
    expect(texteDe(corps)).toMatch(/cocher « Interroger les modèles »/);
    expect(versConsole()).toHaveLength(0);
  });

  it('envoie le modèle, la demande et la consigne — rien d’autre — et rend la réponse avec son décompte', async () => {
    const env = creerEnv();
    const { versConsole } = simulerConsole();
    const t = texteDe((await appelerOutil(env, 'ia_demander', { modele: 'GPT Essai', prompt: 'Relis ce post.', consigne: 'Sois bref.' }, IA)).corps);
    expect(versConsole()).toHaveLength(1);
    const a = versConsole()[0];
    expect(a.methode).toBe('POST');
    expect(new URL(a.url).pathname).toBe('/api/ai/mcp');
    expect(a.entetes.authorization).toBe('Bearer jeton-console-de-test');
    expect(JSON.parse(a.corps)).toEqual({ modele: 'GPT Essai', messages: [{ role: 'user', content: 'Relis ce post.' }], system: 'Sois bref.' });
    expect(t).toMatch(/^Réponse de « GPT Essai » \(openrouter, openai\/gpt-essai\) — 1 200 jetons en entrée, 80 en sortie, 0,004 \$, 3,2 s\./);
    expect(t).toMatch(/4 sur 100/);
    expect(t).toMatch(/---\n\nDeuxième avis : la chute est faible\.$/);
  });

  it('une conversation passe telle quelle ; prompt et messages ensemble, un dernier tour qui n’est pas de l’utilisateur, ou une demande vide : refus sans appel', async () => {
    const env = creerEnv();
    const { versConsole } = simulerConsole();
    const conversation = [{ role: 'user', content: 'Un titre ?' }, { role: 'assistant', content: 'La peur, une boussole.' }, { role: 'user', content: 'Plus court.' }];
    await appelerOutil(env, 'ia_demander', { modele: 'm1', messages: conversation, json: true }, IA);
    expect(JSON.parse(versConsole()[0].corps)).toEqual({ modele: 'm1', messages: conversation, json: true });

    for (const [args, motif] of [
      [{ modele: 'm1', prompt: 'x', messages: conversation }, /l’un des deux, pas les deux/],
      [{ modele: 'm1' }, /l’un des deux/],
      [{ modele: 'm1', messages: conversation.slice(0, 2) }, /Le dernier message doit être de l’utilisateur/],
      [{ modele: 'm1', prompt: '   ' }, /La demande est vide/],
      [{ modele: 'm1', prompt: 'x'.repeat(150_000), consigne: 'y'.repeat(50_001) }, /Arguments invalides|200 000 au plus/],
      [{ modele: 'm1', prompt: 'x'.repeat(160_000), consigne: 'y'.repeat(45_000) }, /205 000 caractères, consigne comprise : 200 000 au plus/],
    ] as const) {
      const { corps } = await appelerOutil(env, 'ia_demander', args as never, IA);
      expect(corps.result.isError, JSON.stringify(args).slice(0, 80)).toBe(true);
      expect(texteDe(corps)).toMatch(motif);
    }
    expect(versConsole()).toHaveLength(1);
  });

  it('un code OpenRouter hors du catalogue part tel quel, et la réponse le dit', async () => {
    const env = creerEnv();
    const appels = simulerFetch((a: Appel) => (a.url.startsWith(CONSOLE) ? Response.json({
      text: 'Bonjour.', modele: { id: null, name: 'google/gemini-4-argon', provider: 'openrouter', apiCode: 'google/gemini-4-argon', horsCatalogue: true },
      usage: { entree: 5, sortie: 2, coutUsd: 0.0001 }, dureeMs: 900, jour: { appels: 1, coutUsd: 0.0001, sansPrix: 0 }, plafonds: PLAFONDS,
    }) : undefined));
    const t = texteDe((await appelerOutil(env, 'ia_demander', { modele: 'google/gemini-4-argon', prompt: 'Bonjour ?' }, IA)).corps);
    expect(JSON.parse(appels[0].corps).modele).toBe('google/gemini-4-argon');
    expect(t).toMatch(/^Réponse de « google\/gemini-4-argon » \(openrouter, hors du catalogue\)/);
  });

  it('une réponse trop longue est coupée, et le dit', async () => {
    const env = creerEnv();
    simulerConsole({ texte: 'a'.repeat(60_000) });
    const t = texteDe((await appelerOutil(env, 'ia_demander', { modele: 'm1', prompt: 'Écris.' }, IA)).corps);
    expect(t).toMatch(/\[… coupé à 50 000 caractères sur 60 000\]$/);
  });

  it('le plafond du jour, tenu par la console, revient en clair', async () => {
    const env = creerEnv();
    simulerConsole({ refus: { statut: 429, corps: { error: 'Plafond du jour atteint : 100 appels sur les dernières 24 heures (MCP_IA_APPELS_MAX_JOUR = 100). Rien n’est parti.' } } });
    const { corps } = await appelerOutil(env, 'ia_demander', { modele: 'm1', prompt: 'Relis.' }, IA);
    expect(corps.result.isError).toBe(true);
    expect(texteDe(corps)).toMatch(/La console refuse : Plafond du jour atteint : 100 appels/);
  });
});
