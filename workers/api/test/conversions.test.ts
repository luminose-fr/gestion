/**
 * La conversion Google Ads d'un premier rendez-vous venu d'une annonce (SPEC
 * §14.6.9, clients/conversions.ts) : quand elle s'inscrit, ce qui part chez
 * Google, ce qui n'y part jamais hors production. `fetch` est simulé.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, MINUTE } from './helpers/clients';
import { envPortes, executer, nouvelleCle, ficheEssai, seanceEssai } from './helpers/portes';
import { relierGoogle, simulerServices } from './helpers/services';
import { reserver } from '../src/clients/portes/reservation';
import { annulerSeance } from '../src/clients/decisions';
import { releverLesConversions } from '../src/clients/conversions';
import { releverLesNotifications } from '../src/clients/notifications';
import { corpsImport, accesGoogleAds } from '../src/clients/google-ads';
import { identite } from '../src/clients/fiches';

let env: any;
let base: TestD1;
let services: ReturnType<typeof simulerServices>;

const ACCES = {
  GOOGLE_ADS_CLIENT_ID: 'client-ads.apps.googleusercontent.com', GOOGLE_ADS_CLIENT_SECRET: 'secret-ads-essai',
  GOOGLE_ADS_REFRESH_TOKEN: 'renouvellement-essai', GOOGLE_ADS_DEVELOPER_TOKEN: 'developpeur-essai',
  GOOGLE_ADS_CUSTOMER_ID: '123-456-7890', GOOGLE_ADS_CONVERSION_ACTION: '6849722050',
};

const LUNDI_ISO = '2027-01-11T09:30:00+01:00';
const reservation = (clic?: { type: string; id: string }) => ({
  cle: nouvelleCle(), type: 'seance', debut: LUNDI_ISO,
  identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '+33 6 39 98 00 01' },
  adresse: { adresse: '12 rue des Tilleuls', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' },
  conditions: { acceptees: true, version: 1 },
  ...(clic ? { provenance: { clic: { ...clic, date: '2026-12-01' } } } : {}),
});
const conversions = () => base.query("SELECT * FROM ordres WHERE sorte LIKE 'conversion.%' ORDER BY created_at, sorte") as any[];
const reserverEtLire = async (clic?: { type: string; id: string }) => {
  const { reponse } = await reserver(env, reservation(clic), MAINTENANT);
  expect(reponse).toMatchObject({ ok: true });
  return base.query('SELECT id FROM seances ORDER BY created_at DESC LIMIT 1')[0].id as string;
};

beforeEach(() => {
  ({ env, base } = envPortes({ ENVIRONNEMENT: 'production', ...ACCES }));
  services = simulerServices({
    'oauth2.googleapis.com': () => Response.json({ access_token: 'jeton-ads' }),
    'datamanager.googleapis.com': () => Response.json({ requestId: 'requete-1' }),
    'googleads.googleapis.com': () => Response.json({ results: [{}] }),
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('quand la conversion s’inscrit', () => {
  it('un premier rendez-vous venu d’une annonce : l’import, avec la séance pour numéro de commande', async () => {
    const id = await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    expect(conversions()).toMatchObject([{ sorte: 'conversion.importer', objet_id: id, etat: 'prevu', cle_unicite: `conversion:importer:${id}` }]);
  });

  it('sans clic d’annonce : rien', async () => {
    await reserverEtLire();
    expect(conversions()).toEqual([]);
  });

  it('une personne qui a déjà un rendez-vous : rien — seul le premier compte', async () => {
    ficheEssai(base, 'c1', { cle_client: identite('Émilie', 'Martin', 'emilie.martin@example.org').cleClient });
    seanceEssai(base, 'ancienne', 'c1', MAINTENANT - 30 * 24 * 60 * MINUTE);
    const id = await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    expect(base.query('SELECT client_id FROM seances WHERE id = ?', id)[0].client_id).toBe('c1');
    expect(conversions()).toEqual([]);
  });
});

describe('l’import, en production', () => {
  it('part chez Data Manager : le clic, l’instant, 130 €, l’euro, le numéro de commande ; la séance est datée', async () => {
    const id = await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    expect(await releverLesConversions(env, MAINTENANT + MINUTE)).toMatchObject({ remises: 1, enEchec: 0 });
    const [envoi] = services.vers('datamanager.googleapis.com');
    expect(envoi.url).toBe('https://datamanager.googleapis.com/v1/events:ingest');
    expect((envoi.init.headers as Record<string, string>).Authorization).toBe('Bearer jeton-ads');
    expect(envoi.corps).toEqual({
      destinations: [{ operatingAccount: { accountType: 'GOOGLE_ADS', accountId: '1234567890' }, productDestinationId: '6849722050' }],
      consent: { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_GRANTED' },
      events: [{
        adIdentifiers: { gclid: 'Cj0-clic-essai' }, transactionId: id, eventTimestamp: new Date(MAINTENANT).toISOString(),
        conversionValue: 130, currency: 'EUR', eventSource: 'WEB',
      }],
    });
    expect(conversions()[0]).toMatchObject({ etat: 'fait', motif: null });
    expect(base.query('SELECT conversion_importee_le FROM seances WHERE id = ?', id)[0].conversion_importee_le).toBe(MAINTENANT + MINUTE);
  });

  it('un clic gbraid garde son type ; un compte administrateur passe en compte de connexion', () => {
    const a = accesGoogleAds({ ...ACCES, GOOGLE_ADS_LOGIN_CUSTOMER_ID: '111-222-3333' } as any)!;
    const c = corpsImport(a, { clic: { type: 'gbraid', id: 'g1' }, instant: 0, valeurCentimes: 13000, numeroDeCommande: 's1' });
    expect(c.events[0].adIdentifiers).toEqual({ gbraid: 'g1' });
    expect(c.destinations[0]).toMatchObject({ loginAccount: { accountType: 'GOOGLE_ADS', accountId: '1112223333' } });
  });

  it('sans les accès : l’import attend, rien n’est appelé', async () => {
    delete env.GOOGLE_ADS_REFRESH_TOKEN;
    await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    expect(await releverLesConversions(env, MAINTENANT + MINUTE)).toMatchObject({ attente: 'acces_absents' });
    expect(services.appels).toEqual([]);
    expect(conversions()[0]).toMatchObject({ etat: 'prevu', tentatives: 0 });
  });

  it('Google refuse : l’échec, `conversion_non_importee` sur la séance, et l’alerte de Florent', async () => {
    services = simulerServices({
      'oauth2.googleapis.com': () => Response.json({ access_token: 'jeton-ads' }),
      'datamanager.googleapis.com': 400,
    });
    const id = await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    await releverLesConversions(env, MAINTENANT + MINUTE);
    expect(conversions()[0]).toMatchObject({ etat: 'echec', motif: 'refus_datamanager_400' });
    expect(base.query("SELECT objet_id FROM alertes WHERE sorte = 'conversion_non_importee'")).toEqual([{ objet_id: id }]);
    expect(base.query("SELECT cle_unicite FROM ordres WHERE sorte = 'notification.florent' AND cle_unicite LIKE 'echec:%'")).toHaveLength(1);
  });

  it('l’alerte d’échec dit quoi faire : importer à la main', async () => {
    services = simulerServices({ 'oauth2.googleapis.com': () => Response.json({ access_token: 'j' }), 'datamanager.googleapis.com': 400 });
    Object.assign(env, { DETOURNEMENT_EMAIL: 'florent@example.org' });
    relierGoogle(env);
    await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    executer(base, "UPDATE reglages SET valeur = 1 WHERE cle LIKE 'alerte\\_%' ESCAPE '\\'");
    await releverLesConversions(env, MAINTENANT + MINUTE);
    await releverLesNotifications(env, MAINTENANT + MINUTE);
    const objets = services.emails().map((e) => e.objet);
    expect(objets).toContain('Une conversion Google Ads n’est pas importée : Émilie Martin');
    expect(services.emails().find((e) => e.objet.startsWith('Une conversion'))!.html).toContain('l’importer à la main dans Google Ads');
  });

  it('un service passager : l’import se reprend au passage suivant', async () => {
    services = simulerServices({ 'oauth2.googleapis.com': () => Response.json({ access_token: 'j' }), 'datamanager.googleapis.com': 503 });
    await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    await releverLesConversions(env, MAINTENANT + MINUTE);
    expect(conversions()[0]).toMatchObject({ etat: 'prevu', tentatives: 1, motif: 'passagere_datamanager_503' });
  });

  it('l’autorisation retirée chez Google : l’import attend, sans user ses tentatives', async () => {
    services = simulerServices({ 'oauth2.googleapis.com': 400 });
    await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    expect(await releverLesConversions(env, MAINTENANT + MINUTE)).toMatchObject({ attente: 'acces_expire' });
    expect(conversions()[0]).toMatchObject({ etat: 'prevu', tentatives: 0, motif: 'acces_google_ads_expire' });
  });
});

describe('l’annulation', () => {
  it('avant l’import : l’import tombe, rien ne part', async () => {
    const id = await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    await annulerSeance(base as unknown as D1Database, id, 'florent', MAINTENANT + MINUTE);
    await releverLesConversions(env, MAINTENANT + 2 * MINUTE);
    expect(conversions()).toMatchObject([{ sorte: 'conversion.importer', etat: 'annule', motif: 'seance_annulee' }]);
    expect(services.appels).toEqual([]);
  });

  it('après l’import : le retrait, par l’API Google Ads, même numéro de commande', async () => {
    const id = await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    await releverLesConversions(env, MAINTENANT + MINUTE);
    await annulerSeance(base as unknown as D1Database, id, 'florent', MAINTENANT + 2 * MINUTE);
    await releverLesConversions(env, MAINTENANT + 3 * MINUTE);
    const [retrait] = services.vers('googleads.googleapis.com');
    expect(retrait.url).toMatch(/^https:\/\/googleads\.googleapis\.com\/v\d+\/customers\/1234567890:uploadConversionAdjustments$/);
    expect((retrait.init.headers as Record<string, string>)['developer-token']).toBe('developpeur-essai');
    expect(retrait.corps.conversionAdjustments).toEqual([{
      conversionAction: 'customers/1234567890/conversionActions/6849722050', adjustmentType: 'RETRACTION', orderId: id,
      adjustmentDateTime: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\+00:00$/),
    }]);
    expect(conversions().find((o) => o.sorte === 'conversion.retirer')).toMatchObject({ etat: 'fait' });
    expect(base.query('SELECT conversion_retiree_le FROM seances WHERE id = ?', id)[0].conversion_retiree_le).toBe(MAINTENANT + 3 * MINUTE);
  });

  it('un refus partiel du retrait (réponse 200) : l’échec, et l’alerte', async () => {
    services = simulerServices({
      'oauth2.googleapis.com': () => Response.json({ access_token: 'j' }),
      'datamanager.googleapis.com': () => Response.json({}),
      'googleads.googleapis.com': () => Response.json({ partialFailureError: { code: 3 } }),
    });
    const id = await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    await releverLesConversions(env, MAINTENANT + MINUTE);
    await annulerSeance(base as unknown as D1Database, id, 'florent', MAINTENANT + 2 * MINUTE);
    await releverLesConversions(env, MAINTENANT + 3 * MINUTE);
    expect(conversions().find((o) => o.sorte === 'conversion.retirer')).toMatchObject({ etat: 'echec', motif: 'refus_google_ads_partiel' });
  });
});

describe('hors production, rien ne part chez Google', () => {
  it('l’ordre est fait, motif `hors_production`, la séance datée — même sans accès', async () => {
    env.ENVIRONNEMENT = 'recette';
    for (const k of Object.keys(ACCES)) delete env[k];
    const id = await reserverEtLire({ type: 'gclid', id: 'Cj0-clic-essai' });
    expect(await releverLesConversions(env, MAINTENANT + MINUTE)).toMatchObject({ remises: 1 });
    expect(services.appels).toEqual([]);
    expect(conversions()[0]).toMatchObject({ etat: 'fait', motif: 'hors_production' });
    expect(base.query('SELECT conversion_importee_le FROM seances WHERE id = ?', id)[0].conversion_importee_le).toBe(MAINTENANT + MINUTE);
  });
});
