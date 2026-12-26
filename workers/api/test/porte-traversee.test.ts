/**
 * La porte et gestion ensemble (SPEC §14.3, §14.5) : la porte de
 * workers/porte, et les entrées nommées de gestion à la place des liaisons de
 * service — le seul morceau qui ne se voit qu'en recette.
 *
 * Ce que ces tests protègent : la règle 4 de bout en bout (à parcours égal, le
 * même statut, le même corps, les mêmes en-têtes, que la personne soit connue
 * ou non, attendue ou non) et la règle 7 des deux côtés de la liaison.
 *
 * Le sens de l'import est permis : c'est la PORTE qui n'importe rien de
 * workers/api, pas l'inverse — et ceci est un test.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT } from './helpers/clients';
import { envPortes, executer, ficheEssai, seanceEssai, jetonDe, envoiComplet, envoiSuivi, espionner } from './helpers/portes';
import { PortePublique } from '../src/index';
import porte from '../../porte/src/index';

const SITE = 'https://essai-recette.luminose.fr';
const IP = '203.0.113.42';
const REPERES = [IP, 'emilie.martin@example.org', 'Émilie', '+33 6 39 98 00 01', 'Question d’essai 2', 'repere-jeton'];

let env: any;
let base: TestD1;
let attentes: Promise<unknown>[];
let journal: string[];

const ctx = () => ({ waitUntil: (p: Promise<unknown>) => { attentes.push(p); }, passThroughOnException: () => {} }) as unknown as ExecutionContext;
const envPorte = () => ({
  ENVIRONNEMENT: 'recette',
  ORIGINE_SITE: SITE,
  GESTION_PUBLIQUE: new PortePublique(ctx(), env),
  LIMITE_QUESTIONNAIRES: { limit: async () => ({ success: true }) },
  LIMITE_LIENS: { limit: async () => ({ success: true }) },
});
const envoyer = (chemin: string, envoi: unknown, entetes: Record<string, string> = {}) =>
  porte.fetch(new Request(`https://api-recette.luminose.fr${chemin}`, {
    method: 'POST', body: JSON.stringify(envoi),
    headers: { Origin: SITE, 'Content-Type': 'application/json', 'CF-Connecting-IP': IP, ...entetes },
  }), envPorte());
const vu = async (r: Response) => ({ statut: r.status, corps: await r.text(), entetes: [...r.headers.entries()].sort() });

beforeEach(() => {
  ({ env, base } = envPortes());
  attentes = [];
  journal = [];
  for (const niveau of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, niveau).mockImplementation((...a: unknown[]) => { journal.push(a.map(String).join(' ')); });
  }
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MAINTENANT);
});
afterEach(() => { vi.useRealTimers(); });

describe('NORMATIF — règle 4, à travers la porte : POST /v1/questionnaires', () => {
  const chemins: [string, (b: TestD1) => Promise<Record<string, unknown>>][] = [
    ['référence valable', async (b) => { ficheEssai(b, 'c1'); seanceEssai(b, 's1', 'c1'); return envoiComplet({ reference: await jetonDe('s1') }); }],
    ['sans référence', async () => envoiComplet()],
    ['référence fausse', async () => envoiComplet({ reference: 'abc.def' })],
    ['référence échue', async (b) => { seanceEssai(b, 's1', null); return envoiComplet({ reference: await jetonDe('s1', { echeance: 1 }) }); }],
    ['référence révoquée', async (b) => { seanceEssai(b, 's1', null); return envoiComplet({ reference: await jetonDe('s1', { version: 9 }) }); }],
    ['séance qui a déjà un questionnaire', async (b) => {
      seanceEssai(b, 's1', null);
      executer(b, `INSERT INTO questionnaires (id, contexte, created_at, updated_at) VALUES ('q0', 'seance', 0, 0);
                   UPDATE seances SET questionnaire_id = 'q0';`);
      return envoiComplet({ reference: await jetonDe('s1') });
    }],
    ['suivi avec un complet', async (b) => {
      ficheEssai(b, 'c1'); seanceEssai(b, 's1', 'c1');
      executer(b, `INSERT INTO questionnaires (id, contexte, version, client_id, created_at, updated_at) VALUES ('q0', 'seance', 'complet', 'c1', 0, 0)`);
      return envoiSuivi({ reference: await jetonDe('s1') });
    }],
    ['suivi sans complet', async (b) => { ficheEssai(b, 'c1'); seanceEssai(b, 's1', 'c1'); return envoiSuivi({ reference: await jetonDe('s1') }); }],
    ['personne connue, sans lien', async (b) => { ficheEssai(b, 'c1', { cle_client: 'emilie.martin@example.org emilie martin' }); return envoiComplet(); }],
    ['personne inconnue', async () => envoiComplet({ identite: { prenom: 'Ève', nom: 'Dupont', email: 'eve.dupont@example.org' } })],
  ];

  it('chaque chemin : le même statut, le même corps, les mêmes en-têtes', async () => {
    const vus = new Set<string>();
    for (const [, preparer] of chemins) {
      ({ env, base } = envPortes());
      const envoi = await preparer(base);
      vus.add(JSON.stringify(await vu(await envoyer('/v1/questionnaires', envoi))));
    }
    expect(vus.size).toBe(1);
    expect(JSON.parse([...vus][0])).toMatchObject({ statut: 200, corps: '{"ok":true}' });
  });
});

describe('NORMATIF — règle 4, à travers la porte : POST /v1/questionnaires/lien', () => {
  const cas: [string, () => Promise<unknown>][] = [
    ['faux', async () => ({ reference: 'abc.def' })],
    ['échu', async () => ({ reference: await jetonDe('s1', { echeance: MAINTENANT - 1 }) })],
    ['révoqué', async () => ({ reference: await jetonDe('s1', { version: 3 }) })],
    ['séance annulée', async () => { executer(base, "UPDATE seances SET statut = 'annulee'"); return { reference: await jetonDe('s1') }; }],
  ];

  it('faux, échu, révoqué, séance annulée : la même réponse, les mêmes en-têtes, les mêmes instructions', async () => {
    const vus = new Set<string>();
    const instructions = new Set<number>();
    for (const [, preparer] of cas) {
      ({ env, base } = envPortes());
      seanceEssai(base, 's1', null);
      const envoi = await preparer();
      const preparees = espionner(env.CLIENTS);
      vus.add(JSON.stringify(await vu(await envoyer('/v1/questionnaires/lien', envoi))));
      instructions.add(preparees.length);
    }
    expect(vus.size).toBe(1);
    expect(JSON.parse([...vus][0])).toMatchObject({ statut: 200, corps: '{"ok":false,"motif":"lien_invalide"}' });
    expect([...instructions]).toEqual([2]);
  });

  it('valable : { ok: true }, avec les mêmes en-têtes', async () => {
    seanceEssai(base, 's1', null);
    const valable = await vu(await envoyer('/v1/questionnaires/lien', { reference: await jetonDe('s1') }));
    const faux = await vu(await envoyer('/v1/questionnaires/lien', { reference: 'abc.def' }));
    expect(valable.corps).toBe('{"ok":true}');
    expect(valable.entetes).toEqual(faux.entetes);
  });
});

describe('l’envoi de bout en bout', () => {
  it('envoyé deux fois : une ligne, un ordre, la même réponse ; la fiche complétée par waitUntil', async () => {
    ficheEssai(base, 'c1');
    seanceEssai(base, 's1', 'c1');
    const envoi = envoiComplet({ reference: await jetonDe('s1') });
    const premier = await vu(await envoyer('/v1/questionnaires', envoi));
    const second = await vu(await envoyer('/v1/questionnaires', envoi));
    expect(second).toEqual(premier);
    expect(base.query('SELECT COUNT(*) AS n FROM questionnaires')[0].n).toBe(1);
    expect(base.query("SELECT COUNT(*) AS n FROM ordres WHERE sorte = 'message.email'")[0].n).toBe(1);
    await Promise.all(attentes);
    expect(base.query("SELECT telephone FROM clients WHERE id = 'c1'")[0].telephone).toBe('+33 6 39 98 00 01');
  });

  it('porte coupée : ferme, à l’ouverture comme à l’envoi', async () => {
    seanceEssai(base, 's1', null);
    executer(base, "UPDATE reglages SET valeur = 0 WHERE cle = 'porte_publique_ouverte'");
    const reference = await jetonDe('s1');
    expect((await vu(await envoyer('/v1/questionnaires/lien', { reference }))).corps).toBe('{"ok":false,"motif":"ferme"}');
    expect((await vu(await envoyer('/v1/questionnaires', envoiComplet({ reference })))).corps).toBe('{"ok":false,"motif":"ferme"}');
  });

  it('la porte de service a fermé (v3.19) : 404 à travers la porte, corps vide', async () => {
    const r = await porte.fetch(new Request('https://api-recette.luminose.fr/service/v1/confirmations', {
      method: 'POST', body: JSON.stringify({ ordre: 'o1', issue: 'fait' }),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer repere-jeton' },
    }), envPorte());
    expect(r.status).toBe(404);
    expect(await r.text()).toBe('');
  });
});

describe('NORMATIF — règle 7, des deux côtés de la liaison', () => {
  it('réussite, refus et panne : aucun repère dans les journaux de la porte ni de gestion, ni dans une réponse', async () => {
    ficheEssai(base, 'c1');
    seanceEssai(base, 's1', 'c1');
    const reponses: string[] = [];
    const garder = async (r: Promise<Response>) => { reponses.push(JSON.stringify(await vu(await r))); };
    const reference = await jetonDe('s1');
    await garder(envoyer('/v1/questionnaires', envoiComplet({ reference })));
    await garder(envoyer('/v1/questionnaires', { ...envoiComplet(), accord: { accepte: true, version: 99 } }));
    await garder(envoyer('/v1/questionnaires/lien', { reference }));
    // La panne : la base lève un message qui cite tout.
    env.CLIENTS.batch = async () => { throw new Error(`SQLITE_ERROR ${REPERES.join(' ')}`); };
    await garder(envoyer('/v1/questionnaires', envoiComplet({ reference })));
    await garder(envoyer('/v1/questionnaires/lien', { reference }));
    await Promise.all(attentes).catch(() => {});

    const sortie = [...journal, ...reponses].join('\n');
    for (const repere of [...REPERES, reference]) expect(sortie, repere).not.toContain(repere);
    for (const ligne of journal) expect(ligne).toMatch(/^porte\.[a-z_]+$/);
  });
});

/**
 * Lot 8 du 13/12/2026 : l'état d'un lien de questionnaire, que la page du site
 * demande à l'ouverture. La référence seule ; l'état seul.
 */
describe('POST /v1/questionnaires/lien/etat (lot 8)', () => {
  const etat = async (envoi: unknown) => vu(await envoyer('/v1/questionnaires/lien/etat', envoi));

  it('valable, déjà rempli, révoqué (annulée ou version changée), expiré : l’état, et rien d’autre', async () => {
    ficheEssai(base, 'c1');
    seanceEssai(base, 's1', 'c1');
    expect((await etat({ reference: await jetonDe('s1') })).corps).toBe('{"ok":true,"etat":"valable","connu":{"identite":false,"adresse":false,"deja_pratique":false,"profil":false,"confiance":false}}');
    expect((await etat({ reference: await jetonDe('s1', { echeance: MAINTENANT - 1 }) })).corps).toBe('{"ok":true,"etat":"expire"}');
    expect((await etat({ reference: await jetonDe('s1', { version: 9 }) })).corps).toBe('{"ok":true,"etat":"revoque"}');
    expect((await etat({ reference: await jetonDe('inconnue') })).corps).toBe('{"ok":true,"etat":"revoque"}');
    executer(base, `INSERT INTO questionnaires (id, contexte, created_at, updated_at) VALUES ('q0', 'seance', 0, 0);
                    UPDATE seances SET questionnaire_id = 'q0';`);
    const rempli = await etat({ reference: await jetonDe('s1') });
    expect(rempli.corps).toBe('{"ok":true,"etat":"deja_rempli"}');
    executer(base, "UPDATE seances SET statut = 'annulee'");
    expect((await etat({ reference: await jetonDe('s1') })).corps).toBe('{"ok":true,"etat":"revoque"}');
    // Les en-têtes ne changent pas avec l'état, ni avec un lien faux.
    expect(rempli.entetes).toEqual((await etat({ reference: 'abc.def' })).entetes);
  });

  it('ce que la fiche porte déjà se dit en oui ou non, et le questionnaire part sans identité (26/12/2026)', async () => {
    ficheEssai(base, 'c1', { email: 'emilie.martin@example.org', telephone: '0639980001', adresse: '1 rue de l’Exemple', code_postal: '33000', ville: 'Bordeaux', date_naissance: '1985-03-14', profession: 'Menuisière' });
    executer(base, "INSERT INTO clients_confiance (id, client_id, prenom, telephone, created_at, updated_at) VALUES ('cc1', 'c1', 'Paul', '0639980002', 0, 0)");
    seanceEssai(base, 's1', 'c1');
    const reference = await jetonDe('s1');
    const r = await etat({ reference });
    expect(JSON.parse(r.corps).connu).toEqual({ identite: true, adresse: true, deja_pratique: false, profil: true, confiance: true });
    for (const repere of ['Exemple', 'Menuisière', 'Paul', '1985', '0639980001']) expect(r.corps).not.toContain(repere);
    const { identite: _sans, ...envoi } = envoiComplet() as Record<string, unknown>;
    // Sans référence, l'identité reste exigée ; avec un lien faux aussi.
    expect(JSON.parse((await vu(await envoyer('/v1/questionnaires', envoi))).corps)).toEqual({ ok: false, motif: 'invalide', champs: ['identite'] });
    expect(JSON.parse((await vu(await envoyer('/v1/questionnaires', { ...envoi, reference: 'abc.def' }))).corps)).toEqual({ ok: false, motif: 'invalide', champs: ['identite'] });
    expect((await vu(await envoyer('/v1/questionnaires', { ...envoi, reference }))).corps).toBe('{"ok":true}');
    const { results: [q] } = await base.prepare('SELECT identite, rattachement, client_id FROM questionnaires').all() as { results: Record<string, string>[] };
    expect(q).toMatchObject({ rattachement: 'fait', client_id: 'c1' });
    expect(JSON.parse(q.identite)).toMatchObject({ email: 'emilie.martin@example.org', telephone: '0639980001' });
  });

  it('un lien que gestion n’a pas signé : lien_invalide, quoi qu’il prétende porter', async () => {
    seanceEssai(base, 's1', null);
    const charge = btoa(JSON.stringify({ u: 'questionnaire', o: 's1', e: MAINTENANT + 1e9, v: 1 })).replace(/=+$/, '');
    expect((await etat({ reference: `${charge}.${'A'.repeat(43)}` })).corps).toBe('{"ok":false,"motif":"lien_invalide"}');
    expect((await etat({ reference: 'abc.def' })).corps).toBe('{"ok":false,"motif":"lien_invalide"}');
  });

  it('NORMATIF — avec un e-mail et un nom, rien : ni état, ni fiche — l’identité est refusée, dans le corps comme dans l’adresse', async () => {
    ficheEssai(base, 'c1', { cle_client: 'emilie.martin@example.org emilie martin' });
    seanceEssai(base, 's1', 'c1');
    executer(base, `INSERT INTO questionnaires (id, contexte, client_id, created_at, updated_at) VALUES ('q0', 'seance', 'c1', 0, 0);
                    UPDATE seances SET questionnaire_id = 'q0';`);
    const identite = { email: 'emilie.martin@example.org', prenom: 'Émilie', nom: 'Martin' };
    for (const envoi of [identite, { ...identite, reference: 'abc.def' }, { identite }]) {
      const r = await etat(envoi);
      expect(JSON.parse(r.corps)).toMatchObject({ ok: false, motif: 'invalide' });
      for (const repere of ['Émilie', 'Martin', 'emilie', 'q0', 's1']) expect(r.corps).not.toContain(repere);
    }
    // Par l'adresse : la porte n'a pas de lecture GET pour un lien ; les paramètres ne sont lus nulle part.
    const parAdresse = await porte.fetch(new Request('https://api-recette.luminose.fr/v1/questionnaires/lien/etat?email=emilie.martin%40example.org&nom=Martin', {
      method: 'GET', headers: { Origin: SITE, 'CF-Connecting-IP': IP },
    }), envPorte());
    expect(parAdresse.status).toBe(404);
    expect(await parAdresse.text()).toBe('');
    // Même avec le vrai lien, la réponse ne porte que l'état.
    const vrai = JSON.parse((await etat({ reference: await jetonDe('s1') })).corps);
    expect(Object.keys(vrai).sort()).toEqual(['etat', 'ok']);
    expect(journal.join('\n')).not.toMatch(/emilie|Martin/i);
  });

  it('la même lecture, deux instructions, pour un lien faux comme pour un vrai (règle 4) ; rien n’est écrit', async () => {
    seanceEssai(base, 's1', null);
    for (const reference of ['abc.def', await jetonDe('s1')]) {
      const preparees = espionner(env.CLIENTS);
      await etat({ reference });
      expect(preparees.length).toBe(2);
      expect(preparees.every((sql: string) => /^\s*SELECT/i.test(sql))).toBe(true);
    }
  });
});
