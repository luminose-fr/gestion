/**
 * L'agenda suit la console (SPEC §14.12) : poser, déplacer, annuler, remettre à
 * « prévue », changer de mode — et un évènement supprimé à la main se réécrit.
 * Google est simulé ; la synchronisation part après la réponse.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv, type TestD1 } from './helpers/d1';
import { ajouterClient, TYPES, HEURE } from './helpers/clients';
import { releverLesEffacementsAgenda, reprendreLesAgendas, retirerLesEffaces } from '../src/clients/agenda-seances';
import { composerAgenda, composerAgendaEfface } from '../src/clients/notifications';

let env: ReturnType<typeof makeEnv>;
let base: TestD1;
type Appel = { methode: string; url: string; corps: any };
let appels: Appel[];
let evenements: Map<string, any>;
/** Retient l'écriture d'un évènement tant qu'elle n'est pas résolue : la course du lot 6. */
let porte: Promise<void> | null;
let retraitEnPanne: boolean;
/** Ce que Google dit avoir changé : la relecture du passage. */
let changesGoogle: { id: string; status: string; updated: string }[];

const LUNDI = '2027-01-11T09:30:00+01:00';
const appeler = async (methode: string, chemin: string, corps?: unknown) =>
  app.fetch(new Request(`https://gestion-recette.luminose.fr${chemin}`, {
    method: methode,
    headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(env, true) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  }), env as any);
const seance = (id: string) => base.query('SELECT statut, agenda_etat, agenda_evenement_id, visio_url FROM seances WHERE id = ?', id)[0];
const attendre = (verif: () => void) => vi.waitFor(verif, { timeout: 2000, interval: 10 });

beforeEach(async () => {
  env = makeEnv({ clients: true });
  (env as any).ENVIRONNEMENT = 'recette';
  base = env.CLIENTS as unknown as TestD1;
  for (const [k, v] of [
    ['provider_key:google_agenda_client_id', 'client-essai.apps.googleusercontent.com'],
    ['provider_key:google_agenda_client_secret', 'secret-essai-0123456789'],
    ['provider_key:google_agenda_renouvellement', 'renouvellement-essai'],
  ]) await env.DB.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, 0)').bind(k, v).run();
  await ajouterClient(base, 'c1', 'Émilie', 'Martin');
  appels = [];
  evenements = new Map();
  porte = null;
  retraitEnPanne = false;
  changesGoogle = [];
  let n = 0;
  vi.stubGlobal('fetch', async (entree: string, init: RequestInit = {}) => {
    const url = String(entree);
    const methode = init.method ?? 'GET';
    const corps = typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : null;
    appels.push({ methode, url, corps });
    if (url.startsWith('https://oauth2.googleapis.com/token')) return Response.json({ access_token: 'acces-essai' });
    if (methode === 'GET' && url.includes('/events?')) return Response.json({ items: changesGoogle });
    const m = /\/events\/([^?]+)/.exec(url);
    if (methode === 'POST' && url.includes('/events?')) {
      const id = `ev-${++n}`;
      if (porte) await porte;
      evenements.set(id, corps);
      return Response.json({ id, hangoutLink: corps.conferenceData ? `https://meet.google.com/${id}` : undefined });
    }
    if (methode === 'PATCH' && m) {
      if (!evenements.has(m[1])) return new Response('', { status: 404 });
      evenements.set(m[1], { ...evenements.get(m[1]), ...corps });
      return Response.json({ id: m[1], hangoutLink: corps.conferenceData ? `https://meet.google.com/${m[1]}-2` : undefined });
    }
    if (methode === 'DELETE' && m) {
      if (retraitEnPanne) return new Response('', { status: 503 });
      evenements.delete(m[1]); return new Response(null, { status: 204 });
    }
    return new Response('', { status: 404 });
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('l’agenda suit la console', () => {
  it('poser, déplacer, annuler, remettre à « prévue »', async () => {
    const r = await appeler('POST', '/api/seances', { clientId: 'c1', typeSeanceId: TYPES.seance, debut: LUNDI });
    const { id } = await r.json() as { id: string };
    await attendre(() => expect(seance(id).agenda_etat).toBe('ecrit'));
    const ev = String(seance(id).agenda_evenement_id);
    expect(evenements.get(ev).summary).toBe('[Recette] Séance — Émilie Martin');
    expect(evenements.get(ev).description).toContain('Posée dans gestion');

    const { revision } = base.query('SELECT revision FROM seances WHERE id = ?', id)[0] as { revision: number };
    await appeler('POST', `/api/seances/${id}/deplacer`, { debut: '2027-01-11T13:00:00+01:00', revision });
    await attendre(() => expect(evenements.get(ev).start.dateTime).toBe('2027-01-11T12:00:00.000Z'));
    expect(seance(id).agenda_evenement_id).toBe(ev);

    await appeler('POST', `/api/seances/${id}/annuler`);
    await attendre(() => expect(evenements.has(ev)).toBe(false));
    await attendre(() => expect(seance(id).agenda_evenement_id).toBeNull());

    await appeler('POST', `/api/seances/${id}/prevoir`);
    await attendre(() => expect(seance(id).agenda_evenement_id).not.toBeNull());
    expect(evenements.size).toBe(1);
  });

  it('passer en visio : un lien Meet est créé et noté', async () => {
    const { id } = await (await appeler('POST', '/api/seances', { clientId: 'c1', typeSeanceId: TYPES.seance, debut: LUNDI })).json() as { id: string };
    await attendre(() => expect(seance(id).agenda_etat).toBe('ecrit'));
    expect(seance(id).visio_url).toBeNull();
    await appeler('PATCH', `/api/seances/${id}`, { mode: 'visio' });
    await attendre(() => expect(String(seance(id).visio_url)).toContain('meet.google.com'));
  });

  it('un évènement supprimé à la main : la synchronisation suivante le réécrit', async () => {
    const { id } = await (await appeler('POST', '/api/seances', { clientId: 'c1', typeSeanceId: TYPES.seance, debut: LUNDI })).json() as { id: string };
    await attendre(() => expect(seance(id).agenda_etat).toBe('ecrit'));
    evenements.clear();
    await appeler('PATCH', `/api/seances/${id}`, { dureeMin: 60 });
    await attendre(() => expect(evenements.size).toBe(1));
    expect(seance(id).agenda_evenement_id).not.toBe('ev-1');
  });

  it('Google en panne : la console répond quand même, et la séance attend en « echec »', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    const r = await appeler('POST', '/api/seances', { clientId: 'c1', typeSeanceId: TYPES.seance, debut: LUNDI });
    expect(r.status).toBe(201);
    const { id } = await r.json() as { id: string };
    await attendre(() => expect(seance(id).agenda_etat).toBe('echec'));
    expect(HEURE).toBeGreaterThan(0);
  });
});

/**
 * Lot 6 du 13/12/2026 : « une séance annulée garde son évènement Google ». Le
 * chemin ordinaire le retire (premier test plus haut) ; ce qui le gardait, c'est
 * la course vue en recette — posée puis annulée en 115 ms — et un retrait manqué
 * sans alerte ni reprise.
 */
describe('l’agenda à l’annulation (lot 6)', () => {
  it('le constat, reproduit : posée puis annulée pendant l’écriture — l’évènement écrit après coup est retiré', async () => {
    let ouvrir!: () => void;
    porte = new Promise((r) => { ouvrir = r; });
    const { id } = await (await appeler('POST', '/api/seances', { clientId: 'c1', typeSeanceId: TYPES.seance, debut: LUNDI })).json() as { id: string };
    // L'écriture de la pose est en vol ; l'annulation se synchronise d'abord, sans rien à retirer.
    await appeler('POST', `/api/seances/${id}/annuler`);
    await attendre(() => expect(seance(id).statut).toBe('annulee'));
    ouvrir();
    await attendre(() => expect(appels.some((a) => a.methode === 'DELETE')).toBe(true));
    await attendre(() => expect(evenements.size).toBe(0));
    expect(seance(id)).toMatchObject({ statut: 'annulee', agenda_etat: 'ecrit', agenda_evenement_id: null });
  });

  it('un retrait qui échoue : la séance en « echec », l’alerte « resté dans l’agenda », puis le passage la reprend', async () => {
    const { id } = await (await appeler('POST', '/api/seances', { clientId: 'c1', typeSeanceId: TYPES.seance, debut: LUNDI })).json() as { id: string };
    await attendre(() => expect(seance(id).agenda_etat).toBe('ecrit'));
    retraitEnPanne = true;
    await appeler('POST', `/api/seances/${id}/annuler`);
    await attendre(() => expect(seance(id).agenda_etat).toBe('echec'));
    expect(evenements.size).toBe(1);
    expect(base.query("SELECT cle_unicite, etat FROM ordres WHERE sorte = 'notification.florent' AND cle_unicite LIKE 'agenda:%'"))
      .toEqual([{ cle_unicite: `agenda:${id}:1-annulee`, etat: 'prevu' }]);
    const alerte = await composerAgenda(base as unknown as D1Database, id, { recette: true, origine: 'https://gestion.test' });
    expect(alerte!.titre).toContain('Un rendez-vous annulé est resté dans l’agenda');
    expect(alerte!.texteComplet).toContain('le retirer de l’agenda à la main');
    // Google revient : le passage retire l'évènement, et l'alerte n'a plus lieu d'être.
    retraitEnPanne = false;
    expect(await reprendreLesAgendas(env as any)).toBe(1);
    expect(evenements.size).toBe(0);
    expect(seance(id)).toMatchObject({ agenda_etat: 'ecrit', agenda_evenement_id: null });
    expect(await composerAgenda(base as unknown as D1Database, id, { recette: true, origine: 'https://gestion.test' })).toBeNull();
  });

  it('une synchronisation perdue (« à écrire » depuis plus de dix minutes) : le passage la reprend', async () => {
    const { id } = await (await appeler('POST', '/api/seances', { clientId: 'c1', typeSeanceId: TYPES.seance, debut: LUNDI })).json() as { id: string };
    await attendre(() => expect(seance(id).agenda_etat).toBe('ecrit'));
    // L'annulation est notée, mais sa synchronisation n'a jamais eu lieu (le Worker arrêté).
    base.query("UPDATE seances SET statut = 'annulee', agenda_etat = 'a_ecrire', updated_at = ? WHERE id = ?", Date.now() - 20 * 60_000, id);
    expect(await reprendreLesAgendas(env as any)).toBe(1);
    expect(evenements.size).toBe(0);
    expect(seance(id)).toMatchObject({ agenda_etat: 'ecrit', agenda_evenement_id: null });
  });
});

/** Florent, 24/12/2026 : effacer une personne laissait ses rendez-vous, à son nom, dans l'agenda. */
describe('l’agenda à l’effacement d’une personne', () => {
  const poser = async () => {
    const { id } = await (await appeler('POST', '/api/seances', { clientId: 'c1', typeSeanceId: TYPES.seance, debut: LUNDI })).json() as { id: string };
    await attendre(() => expect(seance(id).agenda_etat).toBe('ecrit'));
  };
  const effacer = () => appeler('POST', '/api/clients/c1/effacement', { confirmation: 'Émilie Martin' });
  const trace = () => JSON.parse(String(base.query('SELECT retires FROM effacements')[0].retires));

  it('ses rendez-vous sont retirés, ceux des autres restent, et la trace n’attend plus rien', async () => {
    await poser();
    evenements.set('ev-autre', {});
    expect((await effacer()).status).toBe(200);
    await attendre(() => expect([...evenements.keys()]).toEqual(['ev-autre']));
    await attendre(() => expect(trace().agenda).toBeUndefined());
    expect(trace().seances).toHaveLength(1);
  });

  it('Google en panne : la personne est effacée quand même, le passage suivant retire le rendez-vous', async () => {
    await poser();
    retraitEnPanne = true;
    expect((await effacer()).status).toBe(200);
    await attendre(() => expect(appels.some((a) => a.methode === 'DELETE')).toBe(true));
    expect(base.query("SELECT id FROM clients WHERE id = 'c1'")).toEqual([]);
    expect(trace().agenda).toEqual(['ev-1']);
    retraitEnPanne = false;
    expect(await retirerLesEffaces(env as any)).toBe(1);
    expect(evenements.size).toBe(0);
    expect(trace().agenda).toBeUndefined();
    expect(await retirerLesEffaces(env as any)).toBe(0);
  });
});

describe('une séance effacée à la main dans Google Agenda (Florent, 25/12/2026)', () => {
  const T0 = Date.parse('2027-01-04T10:00:00Z');
  const MIN = 60_000;
  const LIEU = { recette: true, origine: 'https://gestion-recette.luminose.fr' };
  const poser = async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0 - HEURE);
    const { id } = await (await appeler('POST', '/api/seances', { clientId: 'c1', typeSeanceId: TYPES.seance, debut: LUNDI })).json() as { id: string };
    await attendre(() => expect(seance(id).agenda_etat).toBe('ecrit'));
    vi.setSystemTime(T0);
    return id;
  };
  const effacer = (id: string, le = T0) => {
    const ev = String(seance(id).agenda_evenement_id);
    evenements.delete(ev);
    changesGoogle = [{ id: ev, status: 'cancelled', updated: new Date(le).toISOString() }];
  };
  const alertes = () => base.query("SELECT objet_id, resolue_le FROM alertes WHERE sorte = 'a_revoir' ORDER BY created_at");
  const avis = () => base.query("SELECT cle_unicite FROM ordres WHERE sorte = 'notification.florent' AND cle_unicite LIKE '%:efface-%'");
  const effacee = async (id: string) => (await (await appeler('GET', `/api/seances/${id}`)).json() as any).effaceeDeLAgenda;
  afterEach(() => vi.useRealTimers());

  it('une alerte, un avis, rien de remis ; le passage suivant ne la redouble pas', async () => {
    const id = await poser();
    effacer(id);
    expect(await releverLesEffacementsAgenda(env as any, T0 + MIN)).toBe(1);
    expect(await releverLesEffacementsAgenda(env as any, T0 + 6 * MIN)).toBe(0);
    expect(alertes()).toEqual([{ objet_id: id, resolue_le: null }]);
    expect(avis()).toHaveLength(1);
    expect(evenements.size).toBe(0);
    expect(seance(id).statut).toBe('prevue');
    expect(await effacee(id)).toBe(true);
    expect((await composerAgendaEfface(env.CLIENTS as any, id, LIEU))!.titre).toContain('effacé de votre agenda');
    const a = await (await appeler('GET', '/api/seances/aujourdhui')).json() as any;
    expect(a.aTraiter.filter((t: any) => t.sorte === 'agenda').map((t: any) => t.seance.id)).toEqual([id]);
  });

  it('« Remettre dans l’agenda » la réécrit et referme l’alerte ; effacée de nouveau, elle se signale de nouveau', async () => {
    const id = await poser();
    effacer(id);
    await releverLesEffacementsAgenda(env as any, T0 + MIN);
    vi.setSystemTime(T0 + 2 * MIN);
    expect((await appeler('POST', `/api/seances/${id}/agenda`)).status).toBe(200);
    expect(evenements.size).toBe(1);
    expect(await effacee(id)).toBe(false);
    // L'ancien effacement est encore dans la relecture : il ne rouvre rien.
    expect(await releverLesEffacementsAgenda(env as any, T0 + 6 * MIN)).toBe(0);
    effacer(id, T0 + 10 * MIN);
    expect(await releverLesEffacementsAgenda(env as any, T0 + 11 * MIN)).toBe(1);
    expect(avis()).toHaveLength(2);
  });

  it('annulée : elle sort, et l’avis n’a plus lieu d’être ; rétablie dans Google : l’alerte se referme', async () => {
    const id = await poser();
    effacer(id);
    await releverLesEffacementsAgenda(env as any, T0 + MIN);
    changesGoogle = [{ ...changesGoogle[0], status: 'confirmed' }];
    expect(await releverLesEffacementsAgenda(env as any, T0 + 2 * MIN)).toBe(1);
    expect(await effacee(id)).toBe(false);
    effacer(id, T0 + 5 * MIN);
    await releverLesEffacementsAgenda(env as any, T0 + 6 * MIN);
    await appeler('POST', `/api/seances/${id}/annuler`, { prevenir: false });
    expect(await effacee(id)).toBe(false);
    expect(await composerAgendaEfface(env.CLIENTS as any, id, LIEU)).toBeNull();
  });

  it('une séance annulée ici, un évènement qui n’est pas à nous : rien', async () => {
    const id = await poser();
    changesGoogle = [{ id: 'perso', status: 'cancelled', updated: new Date(T0).toISOString() }];
    expect(await releverLesEffacementsAgenda(env as any, T0 + MIN)).toBe(0);
    effacer(id);
    base.query("UPDATE seances SET statut = 'annulee' WHERE id = ?", id);
    expect(await releverLesEffacementsAgenda(env as any, T0 + MIN)).toBe(0);
    expect(alertes()).toEqual([]);
  });
});
