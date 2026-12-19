/**
 * Les modèles de la console — décision du 02/12/2026
 * (workers/mcp/decisions/2026-12-02-modeles-ia.md), en différé depuis la
 * SPEC v3.15 (§7.1).
 *
 * La console est simulée par ses routes, sous leur forme exacte, avec une
 * demande qui avance d'un statut à l'autre au fil des relectures ; ce qu'elle
 * range, exécute, plafonne et efface est testé de son côté
 * (workers/api/test/api-ia-mcp.test.ts). Ici : ce qui part chez elle, quand,
 * et ce que Claude en lit.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { appelerOutil, creerEnv, simulerFetch, texteDe, type Appel } from './aides';

afterEach(() => vi.unstubAllGlobals());

const CONSOLE = 'https://gestion.luminose.fr';
const IA = ['ads:lire', 'ia:appeler'];
const JOUR = { appels: 3, coutUsd: 0.0123, sansPrix: 1 };
const PLAFONDS = { appels: 100, coutUsd: 5, taille: 200_000 };
const T0 = Date.parse('2026-12-02T19:00:00Z');

const demande = (champs: Record<string, unknown> = {}) => ({
  numero: 7, statut: 'en_attente', createdAt: T0, debutAt: null, finAt: null,
  modele: { id: null, name: 'google/gemini-4-neon', apiCode: 'google/gemini-4-neon', provider: 'openrouter' },
  usage: { entree: null, sortie: null, raisonnement: null, coutUsd: null }, dureeMs: null, generationId: null, erreur: null,
  avertissements: [], ...champs,
});
const FINIE = demande({
  statut: 'finie', debutAt: T0 + 1000, finAt: T0 + 101_000, reponse: 'Trois remarques.',
  usage: { entree: 45_000, sortie: 9000, raisonnement: 8200, coutUsd: 0.042 }, dureeMs: 100_000, generationId: 'gen-1',
});

/**
 * Une console de comptoir. `etats` : ce que rend chaque relecture successive
 * de la demande — la dernière se répète.
 */
const simulerConsole = (o: { etats?: Record<string, unknown>[]; creation?: Record<string, unknown>; refus?: { statut: number; corps: unknown } } = {}) => {
  let lectures = 0;
  const appels = simulerFetch((a: Appel) => {
    if (!a.url.startsWith(CONSOLE)) return undefined;
    const url = new URL(a.url);
    const chemin = url.pathname;
    if (o.refus) return Response.json(o.refus.corps, { status: o.refus.statut });
    if (chemin === '/api/ai/mcp/modeles') {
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
    if (chemin === '/api/ai/mcp' && a.methode === 'POST') return Response.json({ ...demande(), existante: false, ...o.creation }, { status: 201 });
    if (/^\/api\/ai\/mcp\/demandes\/\d+$/.test(chemin)) {
      const etats = o.etats ?? [FINIE];
      return Response.json(etats[Math.min(lectures++, etats.length - 1)]);
    }
    if (chemin === '/api/ai/mcp/journal') {
      return Response.json({ items: [FINIE, demande({ numero: 6, statut: 'echouee', erreur: 'GPT Essai (openrouter) : Insufficient credits', dureeMs: 1200 })], jour: JOUR, plafonds: PLAFONDS });
    }
    if (chemin === '/api/ai/mcp/pieces' && a.methode === 'POST') {
      const corps = JSON.parse(a.corps);
      return Response.json({ id: 'p-1a2b3c4d', titre: corps.titre, taille: corps.texte.length, expireAt: T0 + 86_400_000 }, { status: 201 });
    }
    if (chemin === '/api/ai/mcp/pieces') return Response.json({ items: [{ id: 'p-1a2b3c4d', titre: 'Plan directeur', taille: 60_000, createdAt: T0, expireAt: T0 + 86_400_000 }] });
    if (/^\/api\/ai\/mcp\/pieces\//.test(chemin) && a.methode === 'DELETE') return Response.json({ supprimee: true });
    return Response.json({ error: 'Not found' }, { status: 404 });
  });
  const versConsole = () => appels.filter((a) => a.url.startsWith(CONSOLE));
  return { appels, versConsole, lectures: () => versConsole().filter((a) => /demandes\/\d+$/.test(a.url)).length };
};

/** Une attente courte pour les tests : 0,2 s, relue toutes les 0,05 s. */
const envRapide = () => creerEnv({ IA_ATTENTE_S: '0.2', IA_ATTENTE_PAS_S: '0.05' } as never);

describe('NORMATIF — ia_modeles_lister', () => {
  it('lit la console avec le jeton du serveur, sans case à cocher, et dit qui a une clé', async () => {
    const env = creerEnv();
    const { versConsole } = simulerConsole();
    const t = texteDe((await appelerOutil(env, 'ia_modeles_lister', {}, ['ads:lire'])).corps);
    expect(t).toMatch(/^2 modèles de texte au catalogue\./);
    expect(t).toContain('- « Claude Essai » — id m2 — anthropic · code claude-essai · éditeur Anthropic · clé posée · modèle par défaut · famille : porter_la_voix');
    expect(t).toContain('- « GPT Essai » — id m1 — openrouter · code openai/gpt-essai · SANS CLÉ — ne répondra pas');
    expect(t).toMatch(/Sur 24 heures, les appels de Claude : 3 sur 100, 0,0123 \$ sur 5,00 \$/);
    expect(versConsole()[0].entetes.authorization).toBe('Bearer jeton-console-de-test');
  });
});

describe('NORMATIF — ia_demander, en différé', () => {
  it('sans la case « Interroger les modèles », refus — rien ne part chez la console', async () => {
    const { versConsole } = simulerConsole();
    for (const [outil, args] of [['ia_demander', { modele: 'm1', prompt: 'Relis.' }], ['ia_piece_deposer', { titre: 't', texte: 'x' }], ['ia_piece_supprimer', { id: 'p-1' }]] as const) {
      const { corps } = await appelerOutil(envRapide(), outil, args, ['ads:lire', 'contenus:ecrire']);
      expect(corps.result.isError, outil).toBe(true);
      expect(texteDe(corps)).toMatch(/cocher « Interroger les modèles »/);
    }
    expect(versConsole()).toHaveLength(0);
  });

  it('une réponse prête à temps : rendue comme avant, avec son décompte ; la demande part avec ses pièces, son effort, sa clé', async () => {
    const { versConsole } = simulerConsole({ etats: [demande({ statut: 'en_cours', debutAt: T0 + 1000 }), FINIE] });
    const t = texteDe((await appelerOutil(envRapide(), 'ia_demander', {
      modele: 'google/gemini-4-neon', prompt: 'Trois questions.', consigne: 'Sois précis.', pieces: ['p-1', 'p-2'], effort: 'moyen', max_tokens: 4000, cle: 'releve-1',
    }, IA)).corps);
    const post = versConsole().find((a) => a.methode === 'POST')!;
    expect(new URL(post.url).pathname).toBe('/api/ai/mcp');
    expect(JSON.parse(post.corps)).toEqual({
      modele: 'google/gemini-4-neon', messages: [{ role: 'user', content: 'Trois questions.' }], system: 'Sois précis.',
      pieces: ['p-1', 'p-2'], effort: 'moyen', maxTokens: 4000, cle: 'releve-1',
    });
    expect(t).toMatch(/^Réponse de « google\/gemini-4-neon » \(openrouter, hors du catalogue\) — demande n° 7 — 45 000 jetons en entrée, 9 000 en sortie dont 8 200 de raisonnement, 0,042 \$, 100 s\./);
    expect(t).toMatch(/---\n\nTrois remarques\.$/);
  });

  it('une réponse qui tarde : le numéro au délai réglé, et la phrase pour la relire ; ia_resultat donne « en cours », puis la réponse', async () => {
    const enCours = demande({ statut: 'en_cours', debutAt: T0 + 1000 });
    const console_ = simulerConsole({ etats: [enCours] });
    const t = texteDe((await appelerOutil(envRapide(), 'ia_demander', { modele: 'm1', prompt: 'Relis.' }, IA)).corps);
    expect(t).toMatch(/Demande n° 7 — « google\/gemini-4-neon » \(openrouter, hors du catalogue\) — en cours au bout de 0,2 s\. .*ia_resultat, numero 7, sans la relancer\./);
    // Le pas borne les relectures : jamais plus de 30 dans un appel.
    expect(console_.lectures()).toBeGreaterThan(0);
    expect(console_.lectures()).toBeLessThanOrEqual(30);

    vi.unstubAllGlobals();
    simulerConsole({ etats: [enCours, FINIE] });
    const env = envRapide();
    expect(texteDe((await appelerOutil(env, 'ia_resultat', { numero: 7 })).corps)).toMatch(/^Demande n° 7 .* en cours, lancée à 20 h 00, prise à 20 h 00\. La relire avec ia_resultat/);
    expect(texteDe((await appelerOutil(env, 'ia_resultat', { numero: 7 })).corps)).toMatch(/Trois remarques\.$/);
  });

  it('attendre = false : le numéro tout de suite, sans relecture', async () => {
    const c = simulerConsole();
    const t = texteDe((await appelerOutil(envRapide(), 'ia_demander', { modele: 'm1', prompt: 'Relis.', attendre: false }, IA)).corps);
    expect(t).toBe('Demande n° 7 lancée — « google/gemini-4-neon » (openrouter, hors du catalogue). La relire avec ia_resultat, numero 7.');
    expect(c.lectures()).toBe(0);
  });

  it('la même clé : la console rend la demande déjà lancée, et Claude le lit', async () => {
    simulerConsole({ creation: { ...FINIE, existante: true }, etats: [FINIE] });
    const t = texteDe((await appelerOutil(envRapide(), 'ia_demander', { modele: 'm1', prompt: 'Relis.', cle: 'releve-1' }, IA)).corps);
    expect(t).toMatch(/^La clé « releve-1 » désigne une demande déjà lancée : rien n’est reparti\.\nRéponse de/);
  });

  it('un effort non transmis se dit ; une demande échouée aussi, avec son message', async () => {
    simulerConsole({
      creation: { avertissements: ['effort non transmis : fournisseur anthropic'] },
      etats: [demande({ statut: 'echouee', erreur: 'Claude Essai (anthropic) : surchargé', dureeMs: 2000 })],
    });
    const t = texteDe((await appelerOutil(envRapide(), 'ia_demander', { modele: 'm2', prompt: 'Relis.', effort: 'haut' }, IA)).corps);
    expect(t).toMatch(/échouée au bout de 2 s : Claude Essai \(anthropic\) : surchargé\. Elle compte dans le plafond du jour/);
  });

  it('prompt et messages ensemble, un dernier tour qui n’est pas de l’utilisateur, une demande vide : refus sans appel', async () => {
    const { versConsole } = simulerConsole();
    const conversation = [{ role: 'user', content: 'Un titre ?' }, { role: 'assistant', content: 'La peur, une boussole.' }];
    for (const [args, motif] of [
      [{ modele: 'm1', prompt: 'x', messages: conversation }, /l’un des deux, pas les deux/],
      [{ modele: 'm1' }, /l’un des deux/],
      [{ modele: 'm1', messages: conversation }, /Le dernier message doit être de l’utilisateur/],
      [{ modele: 'm1', prompt: '   ' }, /La demande est vide/],
    ] as const) {
      const { corps } = await appelerOutil(envRapide(), 'ia_demander', args as never, IA);
      expect(corps.result.isError).toBe(true);
      expect(texteDe(corps)).toMatch(motif);
    }
    expect(versConsole()).toHaveLength(0);
  });

  it('une réponse trop longue se lit par morceaux', async () => {
    const longue = `${'a'.repeat(50_000)}${'b'.repeat(10_000)}`;
    simulerConsole({ etats: [{ ...FINIE, reponse: longue }] });
    const env = envRapide();
    const t = texteDe((await appelerOutil(env, 'ia_resultat', { numero: 7 })).corps);
    expect(t).toMatch(/\[… coupé à 50 000 caractères sur 60 000 — la suite : ia_resultat, numero 7, a_partir_de 50000\]$/);
    const suite = texteDe((await appelerOutil(env, 'ia_resultat', { numero: 7, a_partir_de: 50_000 })).corps);
    expect(suite).toMatch(/\(à partir du caractère 50 000\)/);
    expect(suite.endsWith('b'.repeat(10_000))).toBe(true);
  });

  it('le plafond du jour, tenu par la console, revient en clair', async () => {
    simulerConsole({ refus: { statut: 429, corps: { error: 'Plafond du jour atteint : 100 appels sur les dernières 24 heures (MCP_IA_APPELS_MAX_JOUR = 100). Rien n’est parti.' } } });
    const { corps } = await appelerOutil(envRapide(), 'ia_demander', { modele: 'm1', prompt: 'Relis.' }, IA);
    expect(corps.result.isError).toBe(true);
    expect(texteDe(corps)).toMatch(/La console refuse : Plafond du jour atteint : 100 appels/);
  });
});

describe('NORMATIF — le journal et les pièces', () => {
  it('ia_journal : une ligne par demande, sans contenu, avec l’erreur d’un appel échoué', async () => {
    const { versConsole } = simulerConsole();
    const t = texteDe((await appelerOutil(envRapide(), 'ia_journal', { heures: 48 })).corps);
    expect(new URL(versConsole()[0].url).searchParams.get('depuis')).toMatch(/^\d+$/);
    expect(t).toMatch(/^2 demandes sur les 48 dernières heures/);
    expect(t).toContain('- n° 7 — 02/12 à 20 h 00 — google/gemini-4-neon (openrouter) — finie — 45 000 jetons en entrée, 9 000 en sortie dont 8 200 de raisonnement, 0,042 $, 100 s · génération gen-1');
    expect(t).toContain('- n° 6 — 02/12 à 20 h 00 — google/gemini-4-neon (openrouter) — échouée — 1,2 s · erreur : GPT Essai (openrouter) : Insufficient credits');
    expect(t).not.toContain('Trois remarques');
  });

  it('déposer, lister, supprimer : la liste ne rend jamais le texte', async () => {
    const { versConsole } = simulerConsole();
    const env = envRapide();
    expect(texteDe((await appelerOutil(env, 'ia_piece_deposer', { titre: 'Plan directeur', texte: 'x'.repeat(60_000) }, IA)).corps))
      .toBe('Pièce déposée : p-1a2b3c4d — « Plan directeur », 60 000 caractères, jusqu’au 03/12 à 20 h 00.');
    expect(texteDe((await appelerOutil(env, 'ia_pieces_lister', {})).corps)).toBe('- p-1a2b3c4d — « Plan directeur », 60 000 caractères, jusqu’au 03/12 à 20 h 00');
    expect(texteDe((await appelerOutil(env, 'ia_piece_supprimer', { id: 'p-1a2b3c4d' }, IA)).corps)).toBe('Pièce p-1a2b3c4d supprimée.');
    expect(versConsole().map((a) => `${a.methode} ${new URL(a.url).pathname}`)).toEqual([
      'POST /api/ai/mcp/pieces', 'GET /api/ai/mcp/pieces', 'DELETE /api/ai/mcp/pieces/p-1a2b3c4d',
    ]);
  });
});
