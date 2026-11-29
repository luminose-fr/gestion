/**
 * La notification de Florent à chaque réservation du site (ordre
 * `notification.florent`, clients/notifications.ts). `fetch` est simulé :
 * aucun appel réseau. Identités fictives seulement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, LUNDI_9H30, HEURE, MINUTE } from './helpers/clients';
import { envPortes, executer, seanceEssai, nouvelleCle } from './helpers/portes';
import { reserver } from '../src/clients/portes/reservation';
import { releverLesNotifications, inscrireNotificationReservation, PEREMPTION_MS } from '../src/clients/notifications';
import { EN_TETE_SECRET_MAKE } from '../src/clients/ordres';
import { passer } from '../src/clients/passage';

const WEBHOOK = 'https://hook.example.org/essai-notification';
const LUNDI_ISO = '2027-01-11T09:30:00+01:00';

let env: any;
let base: TestD1;
let appels: { url: string; init: RequestInit; corps: any }[];

beforeEach(() => {
  ({ env, base } = envPortes({ ENVIRONNEMENT: 'recette', MAKE_WEBHOOK_NOTIFICATION_FLORENT: WEBHOOK, MAKE_SECRET: 'secret-make-de-test' }));
  appels = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    appels.push({ url: String(url), init, corps: JSON.parse(String(init.body)) });
    return new Response('Accepted', { status: 200 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const reservation = (champs: Record<string, unknown> = {}) => ({
  cle: nouvelleCle(), type: 'seance', debut: LUNDI_ISO,
  identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '+33 6 39 98 00 01' },
  conditions: { acceptees: true, version: 1 },
  ...champs,
});
const notifications = () => base.query("SELECT * FROM ordres WHERE sorte = 'notification.florent'") as any[];

describe('une réservation du site prévient Florent', () => {
  it('la notification part tout de suite, dans la suite : titre, texte court, secret en en-tête', async () => {
    const { reponse, suite } = await reserver(env, reservation(), MAINTENANT);
    expect(reponse).toMatchObject({ ok: true });
    await suite();
    const [o] = notifications();
    expect(o).toMatchObject({ etat: 'confie_a_make', tentatives: 1, objet_type: 'seance' });
    const notif = appels.filter((a) => a.url === WEBHOOK);
    expect(notif).toHaveLength(1);
    expect((notif[0].init.headers as Record<string, string>)[EN_TETE_SECRET_MAKE]).toBe('secret-make-de-test');
    expect(notif[0].corps).toEqual({
      ordre: o.id, type: 'notification.florent',
      titre: '[Recette] Nouvelle réservation',
      texte: 'Émilie Martin a réservé : Séance, lundi 11 janvier à 9 h 30.',
    });
  });

  it('en production, le titre ne porte pas la marque de la recette', async () => {
    env.ENVIRONNEMENT = 'production';
    const { suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    expect(appels.find((a) => a.url === WEBHOOK)?.corps.titre).toBe('Nouvelle réservation');
  });

  it('sans webhook : l’ordre est inscrit, rien n’est appelé, la réservation passe', async () => {
    env.MAKE_WEBHOOK_NOTIFICATION_FLORENT = undefined;
    const { reponse, suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    expect(reponse).toMatchObject({ ok: true });
    expect(appels.filter((a) => a.url === WEBHOOK)).toEqual([]);
    expect(notifications()[0]).toMatchObject({ etat: 'prevu', tentatives: 0 });
  });

  it('Make injoignable : la réservation n’en souffre pas, le passage représentera', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('réseau'); }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { reponse, suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    expect(reponse).toMatchObject({ ok: true });
    expect(notifications()[0]).toMatchObject({ etat: 'confie_a_make', tentatives: 1 });
  });
});

describe('le passage : filet, relance, péremption', () => {
  it('une notification prévue part au passage ; rejouée, l’inscription ne double rien', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    await passer(env, MAINTENANT + MINUTE);
    expect(notifications()).toHaveLength(1);
    expect(appels.filter((a) => a.url === WEBHOOK)).toHaveLength(1);
    // Une seconde passe, avant le délai de relance : rien de plus.
    await passer(env, MAINTENANT + 2 * MINUTE);
    expect(appels.filter((a) => a.url === WEBHOOK)).toHaveLength(1);
  });

  it('confiée sans confirmation : représentée après le délai, dans la limite des tentatives', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    executer(base, "UPDATE reglages SET valeur = 2 WHERE cle = 'ordre_tentatives_max'");
    await releverLesNotifications(env, MAINTENANT);
    await releverLesNotifications(env, MAINTENANT + 16 * MINUTE);
    await releverLesNotifications(env, MAINTENANT + 32 * MINUTE);
    expect(appels).toHaveLength(2);
    expect(notifications()[0]).toMatchObject({ etat: 'confie_a_make', tentatives: 2 });
  });

  it('périmée : annulée, jamais remise — le webhook posé plus tard ne déverse pas l’arriéré', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    expect(await releverLesNotifications(env, MAINTENANT + PEREMPTION_MS + MINUTE)).toMatchObject({ remises: 0, annulees: 1 });
    expect(appels).toEqual([]);
    expect(notifications()[0]).toMatchObject({ etat: 'annule', motif: 'perimee' });
  });

  it('la séance annulée entre-temps : la notification tombe', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    executer(base, "UPDATE seances SET statut = 'annulee' WHERE id = 's1'");
    await releverLesNotifications(env, MAINTENANT + HEURE);
    expect(appels).toEqual([]);
    expect(notifications()[0]).toMatchObject({ etat: 'annule', motif: 'seance_changee' });
  });
});
