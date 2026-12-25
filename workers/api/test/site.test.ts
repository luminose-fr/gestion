/**
 * Les stages écrits sur le site par la console (SPEC §14.6.9, clients/site.ts) :
 * le format d'avant, n'écrire que ce qui change, rien hors production ni sans
 * branche. GitHub est simulé : aucun appel réseau, aucun dépôt touché.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, HEURE } from './helpers/clients';
import { envPortes, executer } from './helpers/portes';
import { makeEnv } from './helpers/d1';
import { simulerServices } from './helpers/services';
import { composerFichierDuStage, cheminDuStage, ecrireLesStages, etatDuSite } from '../src/clients/site';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import app from '../src/index';
import { createSessionToken } from '../src/auth';

let env: any;
let base: TestD1;
let services: ReturnType<typeof simulerServices>;

const DEBUT = Date.parse('2027-01-30T08:30:00Z');
const stage = (id: string, champs: Record<string, unknown> = {}) => {
  const e = {
    id, nom: 'Journée de respiration holotropique', type: 'respiration-holotropique', debut: DEBUT, fin: DEBUT + 9 * HEURE,
    ville: 'Montesquieu-Lauragais', places_totales: 6, prix_centimes: 16000, publie: 1,
    meta_description: 'Une journée « pour respirer ».', html_permalink: 'journee-essai-2027-01-30',
    html_programme: '<h2>Présentation</h2>\n<p>Le programme.</p>', html_prix: '<p>160€</p>', html_conditions: '<p>Les conditions de ce stage.</p>',
    html_lieu_adresse: null, html_lieu_instructions: null, created_at: 0, updated_at: 0, ...champs,
  };
  const cols = Object.keys(e);
  base.query(`INSERT INTO evenements (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...Object.values(e));
};

beforeEach(() => {
  ({ env, base } = envPortes({ ENVIRONNEMENT: 'production', SITE_BRANCHE: 'luminose-version-2027', GITHUB_TOKEN: 'jeton-essai' }));
  services = simulerServices({
    'api.github.com': (a) => (a.init.method === 'PUT' ? Response.json({ content: { sha: 'neuf' } }, { status: 201 }) : new Response('{}', { status: 404 })),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('le fichier d’un stage, au format d’avant', () => {
  it('l’en-tête que lit le site, puis l’inclusion', () => {
    const f = composerFichierDuStage({
      id: 'stage-1', nom: 'Journée de respiration holotropique', type: 'respiration-holotropique', debut: DEBUT, fin: DEBUT + 9 * HEURE,
      ville: 'Montesquieu-Lauragais', places_totales: 6, places_occupees: 2, url_inscription: null,
      meta_description: 'Une journée « pour respirer » et "citée".', html_permalink: 'journee-essai-2027-01-30',
      html_programme: '<h2>Présentation</h2>\n<p>Le programme.</p>', html_prix: '<p><span class="valeur is-styled-tag">160€</span></p>',
      html_lieu_adresse: null, html_lieu_instructions: null, questionnaire_requis: 1, html_conditions: null, jours: null,
    });
    expect(f).toBe([
      '---', 'layout: colonne', 'title: Journée de respiration holotropique', 'section: evenements',
      'category: respiration-holotropique', 'description: "Une journée « pour respirer » et \\"citée\\"."',
      'date: 2027-01-30T09:30:00.000+01:00', 'date_fin: 2027-01-30T18:30:00.000+01:00',
      'nombre_places_total: 6', 'nombre_places_libres: 4', 'ville: Montesquieu-Lauragais', 'url_inscription: ',
      'html_lieu_adresse: |', '    ', 'html_lieu_instructions: |', '    ',
      'html_programme: |', '    <h2>Présentation</h2>', '    <p>Le programme.</p>',
      'html_prix: |', '    <p><span class="valeur is-styled-tag">160€</span></p>',
      'questionnaire_sante: true', 'notion_page_id: stage-1', '---', '{% include contenu-evenement.html %}', '',
    ].join('\n'));
  });

  it('le chemin : l’adresse de la page, ou le nom et la date', () => {
    expect(cheminDuStage({ html_permalink: '/evenements/journee-essai.html', nom: 'x', debut: DEBUT })).toBe('_evenements/journee-essai.html');
    expect(cheminDuStage({ html_permalink: null, nom: 'Méditation : l’Ombre', debut: DEBUT })).toBe('_evenements/meditation-l-ombre-2027-01-30.html');
  });
});

describe('écrire les stages sur le site', () => {
  it('un stage publié à venir : écrit sur la branche du site, puis plus rien tant qu’il ne change pas', async () => {
    stage('s1');
    expect(await ecrireLesStages(env, MAINTENANT)).toEqual({ ecrits: 1, echecs: 0 });
    const [lecture, ecriture] = services.vers('api.github.com');
    expect(lecture.url).toBe('https://api.github.com/repos/luminose-fr/luminose-fr.github.io/contents/_evenements/journee-essai-2027-01-30.html?ref=luminose-version-2027');
    expect(ecriture.init.method).toBe('PUT');
    expect(ecriture.corps).toMatchObject({ branch: 'luminose-version-2027', message: 'Stage : Journée de respiration holotropique (console)' });
    expect(ecriture.corps.sha).toBeUndefined();
    expect(Buffer.from(ecriture.corps.content, 'base64').toString('utf8')).toContain('notion_page_id: s1');
    await ecrireLesStages(env, MAINTENANT + HEURE);
    expect(services.vers('api.github.com')).toHaveLength(2);
  });

  it('les places changent : le fichier se réécrit, avec le sha lu', async () => {
    stage('s1');
    await ecrireLesStages(env, MAINTENANT);
    executer(base, "INSERT INTO inscriptions (id, evenement_id, statut, reference, origine, created_at, updated_at) VALUES ('i1', 's1', 'confirmee', 'ref-1', 'console', 0, 0)");
    services = simulerServices({
      'api.github.com': (a) => (a.init.method === 'PUT' ? Response.json({}) : Response.json({ sha: 'ancien', content: Buffer.from('autre').toString('base64') })),
    });
    expect(await ecrireLesStages(env, MAINTENANT + HEURE)).toEqual({ ecrits: 1, echecs: 0 });
    const ecriture = services.vers('api.github.com')[1];
    expect(ecriture.corps.sha).toBe('ancien');
    expect(Buffer.from(ecriture.corps.content, 'base64').toString('utf8')).toContain('nombre_places_libres: 5');
  });

  it('deux stages par passage au plus ; ni brouillon, ni stage passé, ni stage supprimé', async () => {
    stage('s1'); stage('s2', { html_permalink: 'b' }); stage('s3', { html_permalink: 'c' });
    stage('brouillon', { publie: 0, html_permalink: 'd' });
    stage('passe', { debut: MAINTENANT - 48 * HEURE, fin: MAINTENANT - 40 * HEURE, html_permalink: 'e' });
    stage('supprime', { deleted_at: 1, html_permalink: 'f' });
    // D'abord le brouillon et le supprimé, à venir : leur fichier, absent, est noté retiré — une fois.
    expect(await ecrireLesStages(env, MAINTENANT)).toEqual({ ecrits: 0, echecs: 0, retires: 2 });
    expect(services.vers('api.github.com').map((a) => a.init.method ?? 'GET')).toEqual(['GET', 'GET']);
    expect(await ecrireLesStages(env, MAINTENANT)).toEqual({ ecrits: 2, echecs: 0 });
    expect(await ecrireLesStages(env, MAINTENANT)).toEqual({ ecrits: 1, echecs: 0 });
    expect(await ecrireLesStages(env, MAINTENANT)).toEqual({ ecrits: 0, echecs: 0 });
  });

  it('dépublié ou supprimé dans la console : le fichier est retiré du site, avec le sha lu', async () => {
    stage('s1');
    await ecrireLesStages(env, MAINTENANT);
    expect(base.query("SELECT site_chemin FROM evenements WHERE id = 's1'")[0].site_chemin).toBe('_evenements/journee-essai-2027-01-30.html');
    executer(base, "UPDATE evenements SET publie = 0 WHERE id = 's1'");
    services = simulerServices({
      'api.github.com': (a) => (a.init.method === 'DELETE' ? Response.json({}) : Response.json({ sha: 'present', content: '' })),
    });
    expect(await ecrireLesStages(env, MAINTENANT + HEURE)).toEqual({ ecrits: 0, echecs: 0, retires: 1 });
    const [, retrait] = services.vers('api.github.com');
    expect(retrait.init.method).toBe('DELETE');
    expect(retrait.url).toBe('https://api.github.com/repos/luminose-fr/luminose-fr.github.io/contents/_evenements/journee-essai-2027-01-30.html');
    expect(retrait.corps).toEqual({ message: 'Stage retiré : Journée de respiration holotropique (console)', sha: 'present', branch: 'luminose-version-2027' });
    expect(base.query("SELECT site_empreinte, site_chemin, site_retire_le FROM evenements WHERE id = 's1'")[0])
      .toEqual({ site_empreinte: null, site_chemin: null, site_retire_le: MAINTENANT + HEURE });
    // Retiré une fois : le passage suivant n'appelle plus GitHub.
    expect(await ecrireLesStages(env, MAINTENANT + 2 * HEURE)).toEqual({ ecrits: 0, echecs: 0 });
    expect(services.vers('api.github.com')).toHaveLength(2);
    // Republié : il revient sur le site.
    executer(base, "UPDATE evenements SET publie = 1 WHERE id = 's1'");
    expect(await ecrireLesStages(env, MAINTENANT + 3 * HEURE)).toEqual({ ecrits: 1, echecs: 0 });
    expect(base.query("SELECT site_retire_le FROM evenements WHERE id = 's1'")[0].site_retire_le).toBeNull();
  });

  it('l’adresse change : le nouveau fichier s’écrit, l’ancien part', async () => {
    stage('s1');
    await ecrireLesStages(env, MAINTENANT);
    executer(base, "UPDATE evenements SET html_permalink = 'journee-renommee' WHERE id = 's1'");
    services = simulerServices({
      'api.github.com': (a) => (a.init.method === 'PUT' || a.init.method === 'DELETE' ? Response.json({})
        : a.url.includes('renommee') ? new Response('{}', { status: 404 }) : Response.json({ sha: 'vieux', content: '' })),
    });
    expect(await ecrireLesStages(env, MAINTENANT + HEURE)).toEqual({ ecrits: 1, echecs: 0 });
    const gestes = services.vers('api.github.com').map((a) => `${a.init.method ?? 'GET'} ${a.url.split('/contents/')[1]}`);
    expect(gestes).toEqual([
      'GET _evenements/journee-renommee.html?ref=luminose-version-2027', 'PUT _evenements/journee-renommee.html',
      'GET _evenements/journee-essai-2027-01-30.html?ref=luminose-version-2027', 'DELETE _evenements/journee-essai-2027-01-30.html',
    ]);
    expect(base.query("SELECT site_chemin FROM evenements WHERE id = 's1'")[0].site_chemin).toBe('_evenements/journee-renommee.html');
  });

  // Florent, 25/12/2026 : la personne accepte ces conditions ; le site ne montre plus celles d'un autre stage.
  it('un stage payant sans ses conditions ne va pas sur le site ; gratuit, ou inscrit ailleurs, si', async () => {
    stage('sans', { html_conditions: ' \n ' });
    expect((await ecrireLesStages(env, MAINTENANT)).ecrits).toBe(0);
    base.query("UPDATE evenements SET prix_centimes = 0 WHERE id = 'sans'");
    expect((await ecrireLesStages(env, MAINTENANT)).ecrits).toBe(1);
    stage('ailleurs', { html_conditions: null, url_inscription: 'https://organisateur.example/inscription', html_permalink: 'ailleurs' });
    expect((await ecrireLesStages(env, MAINTENANT)).ecrits).toBe(1);
  });

  it('« Publié sur le site » : cochée, décochée ; refusée sans conditions pour un stage payant', async () => {
    ({ env, base } = envPortes({ ...makeEnv(), ENVIRONNEMENT: 'production', SITE_BRANCHE: 'luminose-version-2027', GITHUB_TOKEN: 'jeton-essai' }));
    stage('ecrit');
    await ecrireLesStages(env, MAINTENANT);
    const modifier = async (champs: unknown) => (await app.fetch(new Request('https://api.test/api/evenements/ecrit', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(env, true) }, body: JSON.stringify(champs),
    }), env)).status;
    expect(await modifier({ htmlConditions: null })).toBe(409);
    expect(await modifier({ htmlConditions: null, publie: false })).toBe(200);
    expect((await ecrireLesStages(env, MAINTENANT)).retires).toBe(1);
    expect(await modifier({ publie: true })).toBe(409);
    expect(await modifier({ publie: true, htmlConditions: '<p>Les siennes.</p>' })).toBe(200);
    expect((await ecrireLesStages(env, MAINTENANT)).ecrits).toBe(1);
    expect(await modifier({ htmlConditions: null, prixCentimes: 0 })).toBe(200);
  });

  it('GitHub refuse (403) : `site_echec` sur le stage, et l’empreinte n’avance pas', async () => {
    services = simulerServices({ 'api.github.com': 403 });
    stage('s1');
    expect(await ecrireLesStages(env, MAINTENANT)).toEqual({ ecrits: 0, echecs: 1 });
    expect(base.query("SELECT objet_type, objet_id FROM alertes WHERE sorte = 'site_echec'")).toEqual([{ objet_type: 'evenement', objet_id: 's1' }]);
    expect(base.query("SELECT site_empreinte FROM evenements WHERE id = 's1'")[0].site_empreinte).toBeNull();
  });

  it('sans branche, sans jeton, hors production : rien n’est appelé, et l’écran sait pourquoi', async () => {
    stage('s1');
    for (const [changement, attente] of [
      [{ SITE_BRANCHE: undefined }, 'sans_branche'], [{ GITHUB_TOKEN: undefined }, 'sans_jeton'], [{ ENVIRONNEMENT: 'recette' }, 'hors_production'],
    ] as const) {
      const e = { ...env, ...changement };
      expect(etatDuSite(e)).toBe(attente);
      expect(await ecrireLesStages(e, MAINTENANT)).toEqual({ ecrits: 0, echecs: 0, attente });
    }
    expect(services.appels).toEqual([]);
  });
});

/**
 * Lot 3 du 13/12/2026 : le fichier composé par Gestion, face aux six stages
 * d'essai du site (`_evenements/essai-*.html`, branche luminose-version-2027,
 * copiés dans `test/fixtures/site-evenements/`). Octet pour octet, à une
 * différence près, écrite ici : deux fichiers d'essai n'ont pas la ligne
 * `questionnaire_sante`, que Gestion écrit toujours — le site devinait alors par
 * la catégorie, et la valeur écrite est la même que celle qu'il devinait.
 */
describe('le fichier d’un stage, face aux six stages d’essai du site (lot 3)', () => {
  const dossier = join(import.meta.dirname, 'fixtures', 'site-evenements');
  const lire = (texte: string) => {
    const champs: Record<string, string> = {};
    const lignes = texte.split('\n');
    for (let i = 1; lignes[i] !== '---'; i++) {
      const m = /^([a-z_]+): ?(.*)$/.exec(lignes[i])!;
      if (m[2] === '|') {
        const bloc: string[] = [];
        while (lignes[i + 1]?.startsWith('    ')) bloc.push(lignes[++i].slice(4));
        champs[m[1]] = bloc.join('\n');
      } else champs[m[1]] = m[2];
    }
    return champs;
  };
  const fichiers = readdirSync(dossier).filter((f) => f.endsWith('.html')).sort();

  it('les six fichiers sont là', () => expect(fichiers).toHaveLength(6));

  it.each(fichiers)('%s', (nom) => {
    const attendu = readFileSync(join(dossier, nom), 'utf8').replace(/\n?$/, '\n');
    const c = lire(attendu);
    const deviné = c.category === 'respiration-holotropique';
    const total = Number(c.nombre_places_total);
    const compose = composerFichierDuStage({
      id: c.notion_page_id, nom: c.title, type: c.category,
      debut: Date.parse(c.date), fin: c.date_fin ? Date.parse(c.date_fin) : null,
      ville: c.ville, places_totales: total, places_occupees: total - Number(c.nombre_places_libres),
      url_inscription: c.url_inscription || null,
      meta_description: JSON.parse(c.description), html_permalink: nom.replace(/\.html$/, ''),
      html_programme: c.html_programme, html_prix: c.html_prix,
      html_lieu_adresse: c.html_lieu_adresse, html_lieu_instructions: c.html_lieu_instructions,
      questionnaire_requis: (c.questionnaire_sante === undefined ? deviné : c.questionnaire_sante === 'true') ? 1 : 0,
      html_conditions: c.html_conditions ?? null, jours: null,
    });
    expect(cheminDuStage({ html_permalink: nom, nom: c.title, debut: Date.parse(c.date) })).toBe(`_evenements/${nom}`);
    if (c.questionnaire_sante !== undefined) {
      expect(compose).toBe(attendu);
    } else {
      // La seule différence admise : la ligne que le fichier d'essai n'a pas.
      expect(compose).toBe(attendu.replace('notion_page_id:', `questionnaire_sante: ${deviné}\nnotion_page_id:`));
    }
  });
});

describe('le fichier d’un stage : questionnaire, conditions et jours (lot 3)', () => {
  const base1 = {
    id: 'stage-2j', nom: 'Deux jours', type: 'respiration-holotropique', debut: Date.parse('2027-02-13T08:30:00Z'), fin: Date.parse('2027-02-14T16:00:00Z'),
    ville: 'Montesquieu-Lauragais', places_totales: 8, places_occupees: 0, url_inscription: null, meta_description: 'x',
    html_permalink: 'deux-jours', html_programme: null, html_prix: null, html_lieu_adresse: null, html_lieu_instructions: null,
  };
  it('un stage de deux jours porte ses jours ; ses conditions, en bloc ; le questionnaire, en clair', () => {
    const f = composerFichierDuStage({
      ...base1, questionnaire_requis: 1, html_conditions: '<h3>Annulation</h3>\n<ul><li>15 jours</li></ul>',
      jours: JSON.stringify([
        { debut: Date.parse('2027-02-14T08:30:00Z'), fin: Date.parse('2027-02-14T16:00:00Z') },
        { debut: Date.parse('2027-02-13T08:30:00Z'), fin: Date.parse('2027-02-13T17:00:00Z') },
      ]),
    });
    expect(f).toContain([
      'date_fin: 2027-02-14T17:00:00.000+01:00',
      'jours:',
      '  - debut: 2027-02-13T09:30:00.000+01:00',
      '    fin: 2027-02-13T18:00:00.000+01:00',
      '  - debut: 2027-02-14T09:30:00.000+01:00',
      '    fin: 2027-02-14T17:00:00.000+01:00',
      'nombre_places_total: 8',
    ].join('\n'));
    expect(f).toContain([
      'html_conditions: |', '    <h3>Annulation</h3>', '    <ul><li>15 jours</li></ul>',
      'questionnaire_sante: true', 'notion_page_id: stage-2j',
    ].join('\n'));
  });
  it('un jour, sans conditions : ni `jours` ni `html_conditions` ; le questionnaire non demandé s’écrit `false`', () => {
    const f = composerFichierDuStage({ ...base1, questionnaire_requis: 0, html_conditions: '  ', jours: '[{"debut":1,"fin":2}]' });
    expect(f).not.toMatch(/^jours:|^html_conditions:/m);
    expect(f).toContain('questionnaire_sante: false\nnotion_page_id: stage-2j');
  });
});

describe('l’essai à blanc d’un stage (lot 3, C4)', () => {
  it('rend le fichier et son chemin, hors production, sans appeler GitHub ni rien écrire', async () => {
    ({ env, base } = envPortes({ ...makeEnv(), ENVIRONNEMENT: 'recette' }));
    stage('s1', { questionnaire_requis: 1, html_conditions: '<p>Conditions</p>' });
    const res = await app.fetch(new Request('https://api.test/api/evenements/s1/fichier-du-site', {
      headers: { 'X-Session-Token': await createSessionToken(env, true) },
    }), env);
    expect(res.status).toBe(200);
    const corps: any = await res.json();
    expect(corps).toMatchObject({ chemin: '_evenements/journee-essai-2027-01-30.html', publie: true, dejaEcrit: false, site: 'hors_production' });
    expect(corps.fichier).toContain('questionnaire_sante: true');
    expect(corps.fichier).toContain('html_conditions: |\n    <p>Conditions</p>');
    expect(services.vers('api.github.com')).toEqual([]);
    expect(base.query("SELECT site_empreinte FROM evenements WHERE id = 's1'")).toEqual([{ site_empreinte: null }]);
    // Sans session : refusé, comme toute la console.
    const anonyme = await app.fetch(new Request('https://api.test/api/evenements/s1/fichier-du-site'), env);
    expect(anonyme.status).toBe(401);
    const inconnu = await app.fetch(new Request('https://api.test/api/evenements/nulle-part/fichier-du-site', {
      headers: { 'X-Session-Token': await createSessionToken(env, true) },
    }), env);
    expect(inconnu.status).toBe(404);
  });
});
