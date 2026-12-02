/**
 * Le paiement en ligne (SPEC §14.6.6 ; contrat §3.3, §3.4) : s'inscrire à un
 * stage et le payer par Stripe ; payer une séance par Stancer, via Make. À
 * travers la porte de workers/porte et les entrées nommées de gestion. Stripe
 * et Make sont simulés ; identités fictives seulement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, LUNDI_9H30, MINUTE, HEURE, compter, ajouterEvenement } from './helpers/clients';
import { envPortes, ficheEssai, seanceEssai, nouvelleCle, jetonDe, SECRET } from './helpers/portes';
import { PortePublique, PorteService } from '../src/index';
import porte from '../../porte/src/index';
import { signerJeton } from '../src/clients/jetons';
import { signerCommeStripe, signatureStripeValide, modeDeLaCle, connexionStripe } from '../src/stripe';
import { lienDePaiement } from '../src/clients/paiements';
import { rendreLesPlaces } from '../src/clients/portes/inscription';
import { relancerLesVerifications, facturerLesSeancesPassees } from '../src/clients/stancer';
import { messageDeSeance } from '../src/clients/messages-seances';

const SITE = 'https://recette.luminose.fr';
const PAGE = 'https://essai-recette.luminose.fr/';
const WEBHOOK_SECRET = 'whsec_essai';
const JETON_MAKE = 'jeton-de-make-essai';
const WEBHOOK_CREER = 'https://hook.eu1.make.com/creer-essai';
const WEBHOOK_VERIFIER = 'https://hook.eu1.make.com/verifier-essai';

let env: any;
let base: TestD1;
let attentes: Promise<unknown>[];
/** Ce que gestion a envoyé dehors : Stripe et Make. */
let appels: { url: string; methode: string; corps: string; entetes: Record<string, string> }[];
/** L'état des paiements chez le faux Stripe. */
let stripe: Map<string, { id: string; status: string; amount: number; amount_received: number; currency: string; livemode: boolean; client_secret: string; metadata: Record<string, string> }>;

const ctx = () => ({ waitUntil: (p: Promise<unknown>) => { attentes.push(p); }, passThroughOnException: () => {} }) as unknown as ExecutionContext;
const libre = { limit: async () => ({ success: true }) };
const envPorte = () => ({
  ENVIRONNEMENT: 'recette', ORIGINE_SITE: SITE,
  GESTION_PUBLIQUE: new PortePublique(ctx(), env), GESTION_SERVICE: new PorteService(ctx(), env),
  LIMITE_INSCRIPTIONS: libre, LIMITE_PAIEMENTS: libre,
});
const empreinte = async (t: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))]
  .map((o) => o.toString(16).padStart(2, '0')).join('');

const envoyer = async (chemin: string, envoi: unknown, entetes: Record<string, string> = {}) => {
  const r = await porte.fetch(new Request(`https://api-recette.luminose.fr${chemin}`, {
    method: 'POST', body: typeof envoi === 'string' ? envoi : JSON.stringify(envoi),
    headers: { Origin: SITE, 'Content-Type': 'application/json', ...entetes },
  }), envPorte());
  const corps = r.status === 200 ? await r.json() as any : null;
  await Promise.all(attentes);
  attentes = [];
  return { statut: r.status, corps };
};

/** Une annonce de Stripe, signée comme Stripe la signe. */
const annoncer = async (type: string, pi: Record<string, unknown>, secret = WEBHOOK_SECRET) => {
  const corps = JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, livemode: false, data: { object: { object: 'payment_intent', ...pi } } });
  return envoyer('/service/v1/stripe', corps, { 'Stripe-Signature': await signerCommeStripe(secret, corps, Math.floor(Date.now() / 1000)) });
};

const confirmer = (envoi: unknown) => envoyer('/service/v1/confirmations', envoi, { Authorization: `Bearer ${JETON_MAKE}` });

const fauxFetch = async (entree: RequestInfo | URL, init?: RequestInit) => {
  const url = String(entree);
  const corps = typeof init?.body === 'string' ? init.body : '';
  appels.push({ url, methode: init?.method ?? 'GET', corps, entetes: (init?.headers ?? {}) as Record<string, string> });
  if (url === 'https://api.stripe.com/v1/payment_intents' && init?.method === 'POST') {
    const p = new URLSearchParams(corps);
    const id = `pi_${stripe.size + 1}Essai`;
    const pi = {
      id, status: 'requires_payment_method', amount: Number(p.get('amount')), amount_received: 0, currency: p.get('currency') ?? '',
      livemode: false, client_secret: `${id}_secret_Abc${stripe.size + 1}`, metadata: { inscription: p.get('metadata[inscription]') ?? '' },
    };
    stripe.set(id, pi);
    return Response.json(pi);
  }
  const m = /^https:\/\/api\.stripe\.com\/v1\/payment_intents\/([^/]+)(\/cancel)?$/.exec(url);
  if (m) {
    const pi = stripe.get(m[1]);
    if (!pi) return Response.json({ error: {} }, { status: 404 });
    if (m[2]) {
      if (pi.status === 'succeeded' || pi.status === 'canceled') return Response.json({ error: {} }, { status: 400 });
      pi.status = 'canceled';
    }
    return Response.json(pi);
  }
  if (url.startsWith('https://hook.eu1.make.com/')) return new Response('Accepted');
  return new Response('inattendu', { status: 500 });
};

beforeEach(async () => {
  ({ env, base } = envPortes({
    ENVIRONNEMENT: 'recette', STRIPE_CLE: 'sk_test_Essai123', STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET, PAGE_PAIEMENT: PAGE,
    MAKE_SECRET: 'secret-make', MAKE_WEBHOOK_PAIEMENT_STANCER_CREER: WEBHOOK_CREER, MAKE_WEBHOOK_PAIEMENT_STANCER_VERIFIER: WEBHOOK_VERIFIER,
    SERVICE_JETON_EMPREINTE: await empreinte(JETON_MAKE), DETOURNEMENT_EMAIL: 'florent@example.org',
    // La base éditoriale : aucune clé n'y est posée, les variables servent de repli.
    DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) },
  }));
  attentes = [];
  appels = [];
  stripe = new Map();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fauxFetch as typeof fetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MAINTENANT);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const inscription = (champs: Record<string, unknown> = {}) => ({
  cle: nouvelleCle(), evenement: 'ev1',
  identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org' },
  paiement: 'carte', ...champs,
});

// ─── Stripe ─────────────────────────────────────────────────────────────────

describe('les clés de Stripe', () => {
  it('une clé dit son mode ; hors production, une clé de test et elle seule', () => {
    expect(modeDeLaCle('sk_test_Abc')).toBe('test');
    expect(modeDeLaCle('rk_live_Abc')).toBe('live');
    expect(modeDeLaCle('pk_test_Abc')).toBeNull();
    expect(() => connexionStripe({ ENVIRONNEMENT: 'recette' }, 'sk_live_Abc')).toThrow(/bon mode/);
    expect(() => connexionStripe({ ENVIRONNEMENT: 'production' }, 'sk_test_Abc')).toThrow(/bon mode/);
    expect(connexionStripe({ ENVIRONNEMENT: 'production' }, 'sk_live_Abc').test).toBe(false);
  });

  it('une signature : fraîche, du bon secret, sur les octets reçus', async () => {
    const t = Math.floor(MAINTENANT / 1000);
    const s = await signerCommeStripe('whsec_x', '{"a":1}', t);
    expect(await signatureStripeValide('whsec_x', s, '{"a":1}', MAINTENANT)).toBe(true);
    expect(await signatureStripeValide('whsec_x', s, '{"a": 1}', MAINTENANT)).toBe(false);
    expect(await signatureStripeValide('whsec_y', s, '{"a":1}', MAINTENANT)).toBe(false);
    expect(await signatureStripeValide('whsec_x', s, '{"a":1}', MAINTENANT + 10 * MINUTE)).toBe(false);
    expect(await signatureStripeValide('whsec_x', null, '{"a":1}', MAINTENANT)).toBe(false);
  });
});

describe('s’inscrire à un stage — POST /v1/inscriptions', () => {
  beforeEach(async () => { await ajouterEvenement(base, 'ev1', 2, 16000); });

  it('le montant est celui de l’évènement ; la place est gardée ; la réponse porte le secret de Stripe', async () => {
    const r = await envoyer('/v1/inscriptions', inscription());
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ ok: true, montant_centimes: 16000, paiement: { mode: 'carte', secret_stripe: 'pi_1Essai_secret_Abc1' } });
    expect(r.corps.retenue_jusqua).toBe('2026-12-01T12:00:00+01:00');
    const creation = appels.find((a) => a.url === 'https://api.stripe.com/v1/payment_intents')!;
    expect(new URLSearchParams(creation.corps).get('amount')).toBe('16000');
    expect(creation.entetes.Authorization).toBe('Bearer sk_test_Essai123');
    const i = base.query('SELECT * FROM inscriptions')[0];
    expect(i).toMatchObject({ statut: 'retenue', mode_paiement: 'carte', montant_centimes: 16000, origine: 'site', retenue_jusqua: MAINTENANT + HEURE });
    expect(i.client_id).not.toBeNull();
    expect(base.query('SELECT prestataire, reference, statut, test, montant_centimes FROM paiements')).toEqual([
      { prestataire: 'stripe', reference: 'pi_1Essai', statut: 'cree', test: 1, montant_centimes: 16000 },
    ]);
  });

  it('un montant envoyé par le navigateur est refusé par la porte, sans appeler Stripe', async () => {
    const r = await envoyer('/v1/inscriptions', inscription({ montant_centimes: 100 }));
    expect(r.corps).toMatchObject({ ok: false, motif: 'invalide' });
    expect(appels).toEqual([]);
  });

  it('rejouée, la même clé rend le même reçu, et le secret relu chez Stripe : rien en double', async () => {
    const envoi = inscription();
    const a = await envoyer('/v1/inscriptions', envoi);
    const b = await envoyer('/v1/inscriptions', envoi);
    expect(b.corps).toEqual(a.corps);
    expect(compter(base, 'inscriptions')).toBe(1);
    expect(appels.filter((x) => x.url === 'https://api.stripe.com/v1/payment_intents')).toHaveLength(1);
  });

  it('un stage complet : `journee_complete`, rien chez Stripe, rien d’écrit', async () => {
    await envoyer('/v1/inscriptions', inscription({ identite: { prenom: 'Lou', nom: 'Essai', email: 'lou@example.org' } }));
    await envoyer('/v1/inscriptions', inscription({ identite: { prenom: 'Noé', nom: 'Essai', email: 'noe@example.org' } }));
    appels = [];
    const r = await envoyer('/v1/inscriptions', inscription());
    expect(r.corps).toEqual({ ok: false, motif: 'journee_complete' });
    expect(appels).toEqual([]);
    expect(compter(base, 'inscriptions')).toBe(2);
  });

  it('une seconde inscription vivante de la même personne : la même réponse, mais « à rapprocher »', async () => {
    await envoyer('/v1/inscriptions', inscription());
    const r = await envoyer('/v1/inscriptions', inscription());
    expect(r.corps.ok).toBe(true);
    expect(compter(base, 'inscriptions', 'client_id IS NULL')).toBe(1);
    expect(compter(base, 'alertes', "sorte = 'a_rapprocher' AND objet_type = 'inscription'")).toBe(1);
  });

  it('un stage gratuit : confirmé d’emblée, sans Stripe', async () => {
    await ajouterEvenement(base, 'ev0', 5, 0);
    const r = await envoyer('/v1/inscriptions', inscription({ evenement: 'ev0' }));
    expect(r.corps).toMatchObject({ ok: true, montant_centimes: 0, paiement: { mode: 'aucun' } });
    expect(base.query("SELECT statut FROM inscriptions WHERE evenement_id = 'ev0'")[0].statut).toBe('confirmee');
    expect(appels).toEqual([]);
  });

  it('un évènement inconnu, ou qui s’inscrit ailleurs : `invalide`', async () => {
    expect((await envoyer('/v1/inscriptions', inscription({ evenement: 'inconnu' }))).corps).toEqual({ ok: false, motif: 'invalide', champs: ['evenement'] });
    base.query("UPDATE evenements SET url_inscription = 'https://ailleurs.example.org' WHERE id = 'ev1'");
    expect((await envoyer('/v1/inscriptions', inscription())).corps.motif).toBe('invalide');
  });
});

describe('le paiement abouti d’un stage — l’annonce de Stripe, et son filet', () => {
  let reference: string;
  beforeEach(async () => {
    await ajouterEvenement(base, 'ev1', 2, 16000);
    reference = (await envoyer('/v1/inscriptions', inscription())).corps.inscription;
  });

  it('une annonce mal signée : 401, rien d’écrit', async () => {
    const r = await annoncer('payment_intent.succeeded', { id: 'pi_1Essai', amount_received: 16000, currency: 'eur' }, 'whsec_faux');
    expect(r.statut).toBe(401);
    expect(compter(base, 'paiements', "statut = 'reussi'")).toBe(0);
  });

  it('abouti : payé, l’inscription payée, la confirmation, la facture et l’alerte — une fois', async () => {
    const r = await annoncer('payment_intent.succeeded', { id: 'pi_1Essai', amount_received: 16000, currency: 'eur' });
    expect(r).toEqual({ statut: 200, corps: { ok: true } });
    expect(base.query('SELECT statut, reussi_le FROM paiements')[0]).toEqual({ statut: 'reussi', reussi_le: MAINTENANT });
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('payee');
    const ordres = base.query('SELECT sorte, cle_unicite FROM ordres ORDER BY sorte').map((o) => `${o.sorte} ${String(o.cle_unicite).split(':')[0]}`);
    expect(ordres).toEqual(['facture.qonto.creer facture', 'message.email inscription_confirmation', 'notification.florent paiement']);
    vi.setSystemTime(MAINTENANT + MINUTE);
    await annoncer('payment_intent.succeeded', { id: 'pi_1Essai', amount_received: 16000, currency: 'eur' });
    expect(compter(base, 'ordres')).toBe(3);
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps).toEqual({ ok: true, paiement: 'recu' });
  });

  it('un autre montant : rien n’est payé, un écart pour Florent', async () => {
    await annoncer('payment_intent.succeeded', { id: 'pi_1Essai', amount_received: 100, currency: 'eur' });
    expect(base.query('SELECT statut FROM paiements')[0].statut).toBe('cree');
    expect(compter(base, 'alertes', "sorte = 'paiement_ecart'")).toBe(1);
  });

  it('une annonce réelle en recette : reçue, ignorée', async () => {
    const corps = JSON.stringify({ type: 'payment_intent.succeeded', livemode: true, data: { object: { object: 'payment_intent', id: 'pi_1Essai', amount_received: 16000, currency: 'eur' } } });
    const r = await envoyer('/service/v1/stripe', corps, { 'Stripe-Signature': await signerCommeStripe(WEBHOOK_SECRET, corps, Math.floor(MAINTENANT / 1000)) });
    expect(r.corps).toEqual({ ok: true });
    expect(base.query('SELECT statut FROM paiements')[0].statut).toBe('cree');
  });

  it('le filet : la page demande l’état, Stripe l’a vu passer — payé sans attendre l’annonce', async () => {
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps).toEqual({ ok: true, paiement: 'en_cours' });
    Object.assign(stripe.get('pi_1Essai')!, { status: 'succeeded', amount_received: 16000 });
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps).toEqual({ ok: true, paiement: 'recu' });
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('payee');
  });

  it('une référence inconnue : `lien_invalide`', async () => {
    expect((await envoyer('/v1/inscriptions/etat', { inscription: 'inconnue-0000000000' })).corps).toEqual({ ok: false, motif: 'lien_invalide' });
  });

  it('la place rendue : retenue échue, paiement annulé chez Stripe ; un paiement plus tardif ne la reprend pas', async () => {
    vi.setSystemTime(MAINTENANT + HEURE + 5 * MINUTE);
    expect(await rendreLesPlaces(env, Date.now())).toBe(0);
    vi.setSystemTime(MAINTENANT + HEURE + 11 * MINUTE);
    expect(await rendreLesPlaces(env, Date.now())).toBe(1);
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('expiree');
    expect(stripe.get('pi_1Essai')!.status).toBe('canceled');
    expect(base.query('SELECT statut FROM paiements')[0].statut).toBe('echoue');
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps).toEqual({ ok: true, paiement: 'echoue' });
  });

  it('payé juste avant que la place soit rendue, annoncé après : enregistré, signalé, sans la place', async () => {
    Object.assign(stripe.get('pi_1Essai')!, { status: 'succeeded', amount_received: 16000 });
    vi.setSystemTime(MAINTENANT + HEURE + 11 * MINUTE);
    await rendreLesPlaces(env, Date.now());
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('expiree');
    expect(base.query('SELECT statut FROM paiements')[0].statut).toBe('reussi');
    expect(compter(base, 'alertes', "sorte = 'paiement_tardif'")).toBe(1);
    expect(compter(base, 'ordres', "modele_cle = 'inscription_confirmation'")).toBe(0);
  });
});

// ─── Stancer, par Make ──────────────────────────────────────────────────────

const lienPaiement = (seanceId: string, version = 1) =>
  signerJeton({ PORTES_SECRET: SECRET }, { usage: 'paiement', objet: seanceId, echeance: MAINTENANT + 30 * 24 * HEURE, version });

const remisA = (url: string) => appels.filter((a) => a.url === url).map((a) => JSON.parse(a.corps));

describe('payer une séance — POST /v1/paiement-seance', () => {
  let jeton: string;
  beforeEach(async () => {
    ficheEssai(base, 'c1', { adresse: '1 rue des Lilas', code_postal: '31290', ville: 'Villefranche-de-Lauragais' });
    seanceEssai(base, 's1', 'c1');
    base.query("UPDATE seances SET montant_centimes = 8000 WHERE id = 's1'");
    jeton = await lienPaiement('s1');
  });

  it('en préparation : un seul ordre de création, remis à Make tout de suite, l’adresse détournée', async () => {
    const r = await envoyer('/v1/paiement-seance', { jeton });
    expect(r.corps).toEqual({ ok: true, libelle: 'Séance du 11 janvier 2027', montant_centimes: 8000, adresse_requise: false, paiement: 'en_preparation' });
    await envoyer('/v1/paiement-seance', { jeton });
    expect(compter(base, 'ordres', "sorte = 'paiement.stancer.creer'")).toBe(1);
    const [remis] = remisA(WEBHOOK_CREER);
    expect(remis).toMatchObject({
      type: 'paiement.stancer.creer', montant_centimes: 8000, devise: 'eur',
      client: { stancer_id: null, nom: 'Émilie Martin', email: 'florent@example.org', reference: 'c1' },
    });
    expect(remis.retour_url).toMatch(/^https:\/\/essai-recette\.luminose\.fr\/\?retour=stancer#paiement=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(appels.find((a) => a.url === WEBHOOK_CREER)!.entetes['x-make-apikey']).toBe('secret-make');
  });

  it('un guillemet dans le nom ne part pas chez Make : le scénario l’insère tel quel dans du JSON', async () => {
    base.query(`UPDATE clients SET nom = 'Martin "Mimi"' WHERE id = 'c1'`);
    await envoyer('/v1/paiement-seance', { jeton });
    const [remis] = remisA(WEBHOOK_CREER);
    expect(remis.client.nom).toBe('Émilie Martin Mimi');
    expect(remis.description).not.toContain('"');
  });

  it('Make rend le paiement créé : la tentative est rangée, la page reçoit l’adresse de Stancer', async () => {
    await envoyer('/v1/paiement-seance', { jeton });
    const ordre = remisA(WEBHOOK_CREER)[0].ordre;
    const c = await confirmer({ ordre, issue: 'fait', resultat: {
      identifiant_externe: 'pi_stancer1', url_paiement: 'https://payment.stancer.com/test_pk/pi_stancer1', client_externe: 'cust_1', montant_centimes: 8000,
    } });
    expect(c.corps).toEqual({ ok: true });
    expect(base.query('SELECT prestataire, reference, statut, test, url_paiement FROM paiements')).toEqual([
      { prestataire: 'stancer', reference: 'pi_stancer1', statut: 'cree', test: 1, url_paiement: 'https://payment.stancer.com/test_pk/pi_stancer1' },
    ]);
    // En recette, le client de test ne se range pas sur la fiche.
    expect(base.query("SELECT stancer_customer_id FROM clients WHERE id = 'c1'")[0].stancer_customer_id).toBeNull();
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps).toMatchObject({ paiement: 'pret', url_paiement: 'https://payment.stancer.com/test_pk/pi_stancer1' });
  });

  it('un montant créé qui n’est pas celui de la séance : rien de rangé, un écart', async () => {
    await envoyer('/v1/paiement-seance', { jeton });
    const ordre = remisA(WEBHOOK_CREER)[0].ordre;
    await confirmer({ ordre, issue: 'fait', resultat: { identifiant_externe: 'pi_x', url_paiement: 'https://payment.stancer.com/x', montant_centimes: 1 } });
    expect(compter(base, 'paiements')).toBe(0);
    expect(compter(base, 'alertes', "sorte = 'paiement_ecart'")).toBe(1);
  });

  it('un lien de questionnaire, un lien révoqué, une séance annulée : `lien_invalide`', async () => {
    expect((await envoyer('/v1/paiement-seance', { jeton: await jetonDe('s1') })).corps).toEqual({ ok: false, motif: 'lien_invalide' });
    base.query("UPDATE seances SET liens_version = 2 WHERE id = 's1'");
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps.motif).toBe('lien_invalide');
    base.query("UPDATE seances SET liens_version = 1, statut = 'annulee' WHERE id = 's1'");
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps.motif).toBe('lien_invalide');
    expect(compter(base, 'ordres')).toBe(0);
  });

  it('une séance déjà payée : `recu`, sans ordre', async () => {
    base.query("UPDATE seances SET etat_paiement = 'payee' WHERE id = 's1'");
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps.paiement).toBe('recu');
    expect(compter(base, 'ordres')).toBe(0);
  });
});

describe('l’adresse de facturation — POST /v1/paiement-seance/adresse (option a)', () => {
  let jeton: string;
  beforeEach(async () => {
    ficheEssai(base, 'c1');
    seanceEssai(base, 's1', 'c1');
    base.query("UPDATE seances SET montant_centimes = 8000 WHERE id = 's1'");
    jeton = await lienPaiement('s1');
  });
  const adresse = (champs: Record<string, unknown> = {}) => ({
    cle: nouvelleCle(), jeton, adresse: '1 rue des Lilas', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR', ...champs,
  });

  it('une fiche sans adresse : la page la demande, et rien ne part chez Stancer avant', async () => {
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps).toMatchObject({ adresse_requise: true, paiement: 'en_preparation' });
    expect(compter(base, 'ordres')).toBe(0);
  });

  it('l’adresse remplit la fiche, puis le paiement se prépare', async () => {
    expect((await envoyer('/v1/paiement-seance/adresse', adresse())).corps).toEqual({ ok: true, paiement: 'en_preparation' });
    expect(base.query("SELECT adresse, code_postal, ville, pays FROM clients WHERE id = 'c1'")[0])
      .toEqual({ adresse: '1 rue des Lilas', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' });
    expect(remisA(WEBHOOK_CREER)).toHaveLength(1);
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps).toMatchObject({ adresse_requise: false });
  });

  it('une fiche qui a déjà une adresse ne change pas (§14.4) ; la réponse est la même', async () => {
    base.query("UPDATE clients SET ville = 'Toulouse' WHERE id = 'c1'");
    expect((await envoyer('/v1/paiement-seance/adresse', adresse())).corps).toEqual({ ok: true, paiement: 'en_preparation' });
    expect(base.query("SELECT adresse, ville FROM clients WHERE id = 'c1'")[0]).toEqual({ adresse: null, ville: 'Toulouse' });
  });

  it('un lien faux ; un champ piège rempli ; un pays mal écrit : refusés, rien d’écrit', async () => {
    expect((await envoyer('/v1/paiement-seance/adresse', adresse({ jeton: 'abc.def' }))).corps).toEqual({ ok: false, motif: 'lien_invalide' });
    expect((await envoyer('/v1/paiement-seance/adresse', adresse({ site_web: 'x' }))).corps.motif).toBe('invalide');
    expect((await envoyer('/v1/paiement-seance/adresse', adresse({ pays: 'France' }))).corps.motif).toBe('invalide');
    expect(base.query("SELECT adresse FROM clients WHERE id = 'c1'")[0].adresse).toBeNull();
  });
});

describe('au retour de Stancer — POST /v1/paiement-seance/etat', () => {
  let jeton: string;
  beforeEach(async () => {
    ficheEssai(base, 'c1');
    seanceEssai(base, 's1', 'c1');
    base.query("UPDATE seances SET montant_centimes = 8000 WHERE id = 's1'");
    base.query(`INSERT INTO paiements (id, seance_id, prestataire, reference, montant_centimes, statut, test, url_paiement, created_at, updated_at)
      VALUES ('p1', 's1', 'stancer', 'pi_stancer1', 8000, 'cree', 1, 'https://payment.stancer.com/x', ${MAINTENANT}, ${MAINTENANT})`);
    jeton = await lienPaiement('s1');
  });

  it('en cours : une vérification part chez Make — une seule par intervalle', async () => {
    expect((await envoyer('/v1/paiement-seance/etat', { jeton })).corps).toEqual({ ok: true, paiement: 'en_cours', montant_centimes: 8000 });
    await envoyer('/v1/paiement-seance/etat', { jeton });
    expect(remisA(WEBHOOK_VERIFIER)).toEqual([{ ordre: expect.any(String), type: 'paiement.stancer.verifier', paiement: 'pi_stancer1' }]);
  });

  it('Make rend « captured » et le montant : la séance est payée — vérifiée chez Stancer, pas sur la foi de la page', async () => {
    await envoyer('/v1/paiement-seance/etat', { jeton });
    const ordre = remisA(WEBHOOK_VERIFIER)[0].ordre;
    await confirmer({ ordre, issue: 'fait', resultat: { identifiant_externe: 'pi_stancer1', statut_externe: 'captured', montant_centimes: 8000 } });
    expect(base.query("SELECT etat_paiement FROM seances WHERE id = 's1'")[0].etat_paiement).toBe('payee');
    expect(base.query('SELECT statut, verifie_le FROM paiements')[0]).toEqual({ statut: 'reussi', verifie_le: MAINTENANT });
    expect(compter(base, 'ordres', "sorte = 'notification.florent'")).toBe(1);
    expect((await envoyer('/v1/paiement-seance/etat', { jeton })).corps).toEqual({ ok: true, paiement: 'recu', montant_centimes: 8000 });
  });

  it('une séance payée à l’avance se facture une fois passée : l’ordre attend la fin de la séance', async () => {
    await envoyer('/v1/paiement-seance/etat', { jeton });
    await confirmer({ ordre: remisA(WEBHOOK_VERIFIER)[0].ordre, issue: 'fait', resultat: { statut_externe: 'captured', montant_centimes: 8000 } });
    const [ordre] = base.query("SELECT etat, prevu_le, cle_unicite FROM ordres WHERE sorte = 'facture.qonto.creer'");
    expect(ordre).toEqual({ etat: 'prevu', prevu_le: LUNDI_9H30 + 90 * MINUTE, cle_unicite: 'facture:seance:s1' });
    // Pas encore : rien n'est tenté.
    expect(await facturerLesSeancesPassees(env, MAINTENANT)).toBe(0);
    expect(base.query("SELECT tentatives FROM ordres WHERE sorte = 'facture.qonto.creer'")[0].tentatives).toBe(0);
    // Passée, sans clé Qonto : un refus, qui ne se représente pas — Florent la fait à la main.
    await facturerLesSeancesPassees(env, LUNDI_9H30 + 2 * HEURE);
    expect(base.query("SELECT etat, motif FROM ordres WHERE sorte = 'facture.qonto.creer'")[0]).toEqual({ etat: 'echec', motif: 'refus_6' });
    expect(compter(base, 'alertes', "sorte = 'message_echec'")).toBe(1);
  });

  it('déjà facturée par le bouton de Florent : l’ordre est fait, sans appeler Qonto', async () => {
    base.query(`INSERT INTO ordres (id, sorte, objet_type, objet_id, prevu_le, etat, cle_unicite, tentatives, created_at, updated_at)
      VALUES ('f1', 'facture.qonto.creer', 'seance', 's1', ${LUNDI_9H30}, 'prevu', 'facture:seance:s1', 0, 0, 0)`);
    base.query("UPDATE seances SET facture_qonto_id = 'qonto-1', etat_paiement = 'payee' WHERE id = 's1'");
    await facturerLesSeancesPassees(env, LUNDI_9H30 + 2 * HEURE);
    expect(base.query("SELECT etat, motif FROM ordres WHERE id = 'f1'")[0]).toEqual({ etat: 'fait', motif: 'deja_facturee' });
  });

  it('un statut d’attente ne tranche rien ; un refus marque la tentative échouée', async () => {
    await envoyer('/v1/paiement-seance/etat', { jeton });
    await confirmer({ ordre: remisA(WEBHOOK_VERIFIER)[0].ordre, issue: 'fait', resultat: { statut_externe: 'require_payment_method', montant_centimes: 8000 } });
    expect(base.query('SELECT statut FROM paiements')[0].statut).toBe('cree');
    vi.setSystemTime(MAINTENANT + MINUTE);
    await envoyer('/v1/paiement-seance/etat', { jeton });
    await confirmer({ ordre: remisA(WEBHOOK_VERIFIER)[1].ordre, issue: 'fait', resultat: { statut_externe: 'refused', montant_centimes: 8000 } });
    expect(base.query('SELECT statut FROM paiements')[0].statut).toBe('echoue');
    expect((await envoyer('/v1/paiement-seance/etat', { jeton })).corps.paiement).toBe('echoue');
  });

  it('le filet du passage : une tentative restée en attente est relue', async () => {
    vi.setSystemTime(MAINTENANT + 15 * MINUTE);
    expect(await relancerLesVerifications(env, Date.now())).toBe(1);
    expect(await relancerLesVerifications(env, Date.now())).toBe(0);
  });
});

describe('le lien de paiement dans les messages', () => {
  it('fabriqué seulement avec une page de paiement ; `{{lien_paiement}}` d’un rappel le porte', async () => {
    expect(await lienDePaiement({ PORTES_SECRET: SECRET }, 's1', 1, MAINTENANT)).toBeNull();
    const lien = await lienDePaiement({ PORTES_SECRET: SECRET, PAGE_PAIEMENT: PAGE }, 's1', 1, MAINTENANT);
    expect(lien).toMatch(/^https:\/\/essai-recette\.luminose\.fr\/#paiement=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

    ficheEssai(base, 'c1');
    seanceEssai(base, 's1', 'c1');
    base.query("UPDATE seances SET montant_centimes = 8000 WHERE id = 's1'");
    const rev = base.query("SELECT revision FROM seances WHERE id = 's1'")[0].revision;
    const m = await messageDeSeance(env, env.CLIENTS, `seance_paiement_rappel:s1:${rev}`, MAINTENANT) as any;
    expect(m.valeurs.lien_paiement).toMatch(/^https:\/\/essai-recette\.luminose\.fr\/#paiement=/);
    base.query("UPDATE seances SET etat_paiement = 'offerte' WHERE id = 's1'");
    const offerte = await messageDeSeance(env, env.CLIENTS, `seance_confirmation:s1:${rev}`, MAINTENANT) as any;
    expect(offerte.valeurs.lien_paiement).toBe('');
  });
});
