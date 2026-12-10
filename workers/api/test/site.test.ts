/**
 * Les stages écrits sur le site par la console (SPEC §14.6.9, clients/site.ts) :
 * le format d'avant, n'écrire que ce qui change, rien hors production ni sans
 * branche. GitHub est simulé : aucun appel réseau, aucun dépôt touché.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, HEURE } from './helpers/clients';
import { envPortes, executer } from './helpers/portes';
import { simulerServices } from './helpers/services';
import { composerFichierDuStage, cheminDuStage, ecrireLesStages, etatDuSite } from '../src/clients/site';

let env: any;
let base: TestD1;
let services: ReturnType<typeof simulerServices>;

const DEBUT = Date.parse('2027-01-30T08:30:00Z');
const stage = (id: string, champs: Record<string, unknown> = {}) => {
  const e = {
    id, nom: 'Journée de respiration holotropique', type: 'respiration-holotropique', debut: DEBUT, fin: DEBUT + 9 * HEURE,
    ville: 'Montesquieu-Lauragais', places_totales: 6, prix_centimes: 16000, publie: 1,
    meta_description: 'Une journée « pour respirer ».', html_permalink: 'journee-essai-2027-01-30',
    html_programme: '<h2>Présentation</h2>\n<p>Le programme.</p>', html_prix: '<p>160€</p>',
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
      html_lieu_adresse: null, html_lieu_instructions: null,
    });
    expect(f).toBe([
      '---', 'layout: colonne', 'title: Journée de respiration holotropique', 'section: evenements',
      'category: respiration-holotropique', 'description: "Une journée « pour respirer » et \\"citée\\"."',
      'date: 2027-01-30T09:30:00.000+01:00', 'date_fin: 2027-01-30T18:30:00.000+01:00',
      'nombre_places_total: 6', 'nombre_places_libres: 4', 'ville: Montesquieu-Lauragais', 'url_inscription: ',
      'html_lieu_adresse: |', '    ', 'html_lieu_instructions: |', '    ',
      'html_programme: |', '    <h2>Présentation</h2>', '    <p>Le programme.</p>',
      'html_prix: |', '    <p><span class="valeur is-styled-tag">160€</span></p>',
      'notion_page_id: stage-1', '---', '{% include contenu-evenement.html %}', '',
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
