/**
 * Le paiement en ligne (SPEC §14.6.6, v3.11) : payer une séance par le lien
 * reçu, s'inscrire à un stage et le payer — les deux chez Stancer, que gestion
 * appelle lui-même. À travers la porte de workers/porte et les entrées nommées
 * de gestion. Stancer est simulé ; identités fictives seulement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, LUNDI_9H30, MINUTE, HEURE, compter, ajouterEvenement } from './helpers/clients';
import { envPortes, ficheEssai, seanceEssai, nouvelleCle, jetonDe, SECRET } from './helpers/portes';
import { PortePublique } from '../src/index';
import porte from '../../porte/src/index';
import { signerJeton } from '../src/clients/jetons';
import { connexionStancer, modeDeLaCleStancer, etatDuStatut } from '../src/stancer-api';
import { lienDePaiement, lienDePaiementInscription } from '../src/clients/paiements';
import { suivreLesInscriptions } from '../src/clients/portes/inscription';
import { relancerLesVerifications, facturerLesSeancesPassees } from '../src/clients/stancer';
import { changerStatutInscription } from '../src/clients/evenements';
import { messageDeSeance } from '../src/clients/messages-seances';
import { messageDInscription } from '../src/clients/messages-inscriptions';

const SITE = 'https://recette.luminose.fr';
const PAGE = 'https://essai-recette.luminose.fr/';
const CLE = 'stest_Essai123';

let env: any;
let base: TestD1;
let attentes: Promise<unknown>[];
/** Ce que gestion a envoyé à Stancer. */
let appels: { url: string; methode: string; corps: any; entetes: Record<string, string> }[];
/** L'état des paiements chez le faux Stancer. */
let stancer: Map<string, { id: string; status: string; amount: number; currency: string; url: string; return_url: string }>;
let echecStancer = false;
/** Le faux Stancer refuse une donnée (422), comme le vrai au-delà de 64 caractères de libellé. */
let refusStancer = false;

const ctx = () => ({ waitUntil: (p: Promise<unknown>) => { attentes.push(p); }, passThroughOnException: () => {} }) as unknown as ExecutionContext;
const libre = { limit: async () => ({ success: true }) };
const envPorte = () => ({
  ENVIRONNEMENT: 'recette', ORIGINE_SITE: SITE,
  GESTION_PUBLIQUE: new PortePublique(ctx(), env),
  LIMITE_INSCRIPTIONS: libre, LIMITE_PAIEMENTS: libre, LIMITE_QUESTIONNAIRES: libre,
});

const envoyer = async (chemin: string, envoi: unknown) => {
  const r = await porte.fetch(new Request(`https://api-recette.luminose.fr${chemin}`, {
    method: 'POST', body: JSON.stringify(envoi), headers: { Origin: SITE, 'Content-Type': 'application/json' },
  }), envPorte());
  const corps = r.status === 200 ? await r.json() as any : null;
  await Promise.all(attentes);
  attentes = [];
  return { statut: r.status, corps };
};

const fauxFetch = async (entree: RequestInfo | URL, init?: RequestInit) => {
  const url = String(entree);
  const corps = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
  appels.push({ url, methode: init?.method ?? 'GET', corps, entetes: (init?.headers ?? {}) as Record<string, string> });
  if (echecStancer) return new Response('', { status: 500 });
  if (url === 'https://api.stancer.com/v2/payment_intents/' && (refusStancer || String(corps?.description ?? '').length > 64)) {
    return Response.json({ error: { message: 'description: too long' } }, { status: 422 });
  }
  if (url === 'https://api.stancer.com/v2/customers/') return Response.json({ id: `cust_${appels.length}` });
  if (url === 'https://api.stancer.com/v2/payment_intents/' && init?.method === 'POST') {
    // L'idempotence de Stancer : la même clé rend le même paiement.
    const cle = (init.headers as Record<string, string>)['Idempotency-Key'];
    const id = `pi_${cle.replace(/[^A-Za-z0-9]/g, '').slice(-12)}`;
    if (!stancer.has(id)) {
      stancer.set(id, { id, status: 'require_payment_method', amount: corps.amount, currency: corps.currency, url: `https://payment.stancer.com/payment_intents/${id}`, return_url: corps.return_url });
    }
    return Response.json(stancer.get(id));
  }
  const m = /^https:\/\/api\.stancer\.com\/v2\/payment_intents\/([^/]+)$/.exec(url);
  if (m) return stancer.has(m[1]) ? Response.json(stancer.get(m[1])) : new Response('', { status: 404 });
  return new Response('inattendu', { status: 500 });
};

beforeEach(async () => {
  ({ env, base } = envPortes({
    ENVIRONNEMENT: 'recette', STANCER_CLE: CLE, PAGE_PAIEMENT: PAGE, PAGE_INSCRIPTION: PAGE, DETOURNEMENT_EMAIL: 'florent@example.org',
    // La base éditoriale : aucune clé n'y est posée, les variables servent de repli.
    DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) },
  }));
  attentes = [];
  appels = [];
  stancer = new Map();
  echecStancer = false;
  refusStancer = false;
  vi.spyOn(globalThis, 'fetch').mockImplementation(fauxFetch as typeof fetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MAINTENANT);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const creations = () => appels.filter((a) => a.url === 'https://api.stancer.com/v2/payment_intents/');
const payer = (id: string, amount?: number) => Object.assign(stancer.get(id)!, { status: 'captured', ...(amount ? { amount } : {}) });

describe('les clés de Stancer', () => {
  it('une clé secrète dit son mode ; hors production, une clé de test et elle seule', () => {
    expect(modeDeLaCleStancer('stest_Abc')).toBe('test');
    expect(modeDeLaCleStancer('sprod_Abc')).toBe('prod');
    expect(modeDeLaCleStancer('ptest_Abc')).toBeNull();
    expect(() => connexionStancer({ ENVIRONNEMENT: 'recette' }, 'sprod_Abc')).toThrow('En recette, Gestion n’accepte qu’une clé d’essai, qui commence par stest_.');
    expect(() => connexionStancer({ ENVIRONNEMENT: 'production' }, 'stest_Abc')).toThrow(/qui commence par sprod_/);
    expect(() => connexionStancer({ ENVIRONNEMENT: 'recette' }, null)).toThrow(/pas posée/);
    expect(connexionStancer({ ENVIRONNEMENT: 'recette' }, CLE).autorisation).toBe(`Basic ${btoa(`${CLE}:`)}`);
  });

  it('le statut brut, lu par gestion', () => {
    expect(etatDuStatut('captured')).toBe('reussi');
    expect(etatDuStatut('authorized')).toBe('reussi');
    expect(etatDuStatut('refused')).toBe('echoue');
    expect(etatDuStatut('require_payment_method')).toBe('en_cours');
  });
});

// ─── Une séance ─────────────────────────────────────────────────────────────

const lienPaiement = (seanceId: string, version = 1) =>
  signerJeton({ PORTES_SECRET: SECRET }, { usage: 'paiement', objet: seanceId, echeance: MAINTENANT + 30 * 24 * HEURE, version });

const AVEC_ADRESSE = { adresse: '1 rue des Lilas', code_postal: '31290', ville: 'Villefranche-de-Lauragais' };

describe('payer une séance — POST /v1/paiement-seance', () => {
  let jeton: string;
  beforeEach(async () => {
    ficheEssai(base, 'c1', AVEC_ADRESSE);
    seanceEssai(base, 's1', 'c1');
    base.query("UPDATE seances SET montant_centimes = 8000 WHERE id = 's1'");
    jeton = await lienPaiement('s1');
  });

  it('le paiement se crée chez Stancer à l’instant : la page reçoit son adresse ; l’adresse e-mail est détournée', async () => {
    const r = await envoyer('/v1/paiement-seance', { jeton });
    expect(r.corps).toMatchObject({ ok: true, libelle: 'Séance du 11 janvier 2027', montant_centimes: 8000, adresse_requise: false, paiement: 'pret' });
    expect(r.corps.url_paiement).toMatch(/^https:\/\/payment\.stancer\.com\/payment_intents\/pi_/);
    expect(appels.find((a) => a.url.endsWith('/v2/customers/'))!.corps).toMatchObject({ name: 'Émilie Martin', email: 'florent@example.org' });
    const [creation] = creations();
    expect(creation.entetes.Authorization).toBe(`Basic ${btoa(`${CLE}:`)}`);
    expect(creation.corps).toMatchObject({ amount: 8000, currency: 'eur', methods_allowed: ['card'], description: 'Séance du 11 janvier 2027 — Émilie Martin' });
    expect(creation.corps.return_url).toMatch(/^https:\/\/essai-recette\.luminose\.fr\/\?retour=stancer#paiement=/);
    expect(base.query('SELECT prestataire, statut, test, montant_centimes FROM paiements')).toEqual([
      { prestataire: 'stancer', statut: 'cree', test: 1, montant_centimes: 8000 },
    ]);
    // En recette, le client de test ne se range pas sur la fiche.
    expect(base.query("SELECT stancer_customer_id FROM clients WHERE id = 'c1'")[0].stancer_customer_id).toBeNull();
  });

  it('rouverte, la page reçoit le même paiement : rien de créé en double', async () => {
    const a = await envoyer('/v1/paiement-seance', { jeton });
    const b = await envoyer('/v1/paiement-seance', { jeton });
    expect(b.corps.url_paiement).toBe(a.corps.url_paiement);
    expect(creations()).toHaveLength(1);
  });

  it('un guillemet dans le nom ne part pas chez Stancer', async () => {
    base.query(`UPDATE clients SET nom = 'Martin "Mimi"' WHERE id = 'c1'`);
    await envoyer('/v1/paiement-seance', { jeton });
    expect(creations()[0].corps.description).not.toContain('"');
  });

  it('un lien de questionnaire, un lien révoqué, une séance annulée : `lien_invalide`, rien chez Stancer', async () => {
    expect((await envoyer('/v1/paiement-seance', { jeton: await jetonDe('s1') })).corps).toEqual({ ok: false, motif: 'lien_invalide' });
    base.query("UPDATE seances SET liens_version = 2 WHERE id = 's1'");
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps.motif).toBe('lien_invalide');
    base.query("UPDATE seances SET liens_version = 1, statut = 'annulee' WHERE id = 's1'");
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps.motif).toBe('lien_invalide');
    expect(appels).toEqual([]);
  });

  it('une séance déjà payée : `recu` ; Stancer en panne : une panne pour la page, rien de rangé', async () => {
    echecStancer = true;
    expect((await envoyer('/v1/paiement-seance', { jeton })).statut).toBeGreaterThanOrEqual(500);
    expect(compter(base, 'paiements')).toBe(0);
    base.query("UPDATE seances SET etat_paiement = 'payee' WHERE id = 's1'");
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps.paiement).toBe('recu');
  });
});

describe('passer aux espèces quand la carte vient d’être débitée — POST /v1/paiement-seance/reglement (25/12/2026)', () => {
  let jeton: string;
  beforeEach(async () => {
    ficheEssai(base, 'c1');
    base.query("UPDATE clients SET adresse = '1 rue des Lilas', code_postal = '31290', ville = 'Villefranche-de-Lauragais' WHERE id = 'c1'");
    seanceEssai(base, 's1', 'c1');
    base.query("UPDATE seances SET montant_centimes = 8000, mode_paiement = 'carte' WHERE id = 's1'");
    jeton = await lienPaiement('s1');
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps.paiement).toBe('pret');
  });
  const especes = async () => (await envoyer('/v1/paiement-seance/reglement', { jeton, paiement: 'especes' })).corps;
  const seance = () => base.query("SELECT mode_paiement, etat_paiement FROM seances WHERE id = 's1'")[0];

  it('Stancer relu : le paiement est confirmé, les espèces refusées', async () => {
    payer(base.query('SELECT reference FROM paiements')[0].reference as string);
    expect(await especes()).toEqual({ ok: true, paiement: 'recu' });
    expect(seance()).toEqual({ mode_paiement: 'carte', etat_paiement: 'payee' });
    expect(compter(base, 'ordres', "sorte = 'facture.qonto.creer'")).toBe(1);
    expect(await especes()).toEqual({ ok: true, paiement: 'recu' });
  });

  it('rien de débité, ou Stancer muet : le changement se fait', async () => {
    echecStancer = true;
    expect(await especes()).toEqual({ ok: true, paiement: 'especes' });
    expect(seance()).toEqual({ mode_paiement: 'especes', etat_paiement: 'attente_especes' });
    echecStancer = false;
    base.query("UPDATE seances SET mode_paiement = 'carte', etat_paiement = 'a_payer' WHERE id = 's1'");
    expect(await especes()).toEqual({ ok: true, paiement: 'especes' });
  });
});

describe('l’adresse de facturation — POST /v1/paiement-seance/adresse', () => {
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
    expect(appels).toEqual([]);
  });

  it('la séance dit si elle a lieu en présence : son mode, sinon le lieu de son type', async () => {
    const lieuDuType = base.query("SELECT t.lieu FROM seances s JOIN types_seance t ON t.id = s.type_seance_id WHERE s.id = 's1'")[0].lieu;
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps).toMatchObject({ sur_place: lieuDuType === 'sur_place' });
    base.query("UPDATE seances SET mode = 'visio' WHERE id = 's1'");
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps).toMatchObject({ sur_place: false });
    base.query("UPDATE seances SET mode = 'sur_place' WHERE id = 's1'");
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps).toMatchObject({ sur_place: true });
  });

  it('l’adresse remplit la fiche ; rouverte, la page reçoit le paiement', async () => {
    expect((await envoyer('/v1/paiement-seance/adresse', adresse())).corps).toEqual({ ok: true, paiement: 'en_preparation' });
    expect(base.query("SELECT adresse, code_postal, ville, pays FROM clients WHERE id = 'c1'")[0])
      .toEqual({ adresse: '1 rue des Lilas', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' });
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps).toMatchObject({ adresse_requise: false, paiement: 'pret' });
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
  let pi: string;
  beforeEach(async () => {
    ficheEssai(base, 'c1', AVEC_ADRESSE);
    seanceEssai(base, 's1', 'c1');
    base.query("UPDATE seances SET montant_centimes = 8000 WHERE id = 's1'");
    jeton = await lienPaiement('s1');
    pi = String((await envoyer('/v1/paiement-seance', { jeton })).corps.url_paiement).split('/').pop()!;
  });

  it('pas encore payé : `en_cours` ; payé : la séance payée — vérifiée chez Stancer, pas sur la foi de la page', async () => {
    expect((await envoyer('/v1/paiement-seance/etat', { jeton })).corps).toEqual({ ok: true, paiement: 'en_cours', montant_centimes: 8000 });
    payer(pi);
    expect((await envoyer('/v1/paiement-seance/etat', { jeton })).corps).toEqual({ ok: true, paiement: 'recu', montant_centimes: 8000 });
    expect(base.query("SELECT etat_paiement FROM seances WHERE id = 's1'")[0].etat_paiement).toBe('payee');
    expect(base.query('SELECT statut, verifie_le FROM paiements')[0]).toEqual({ statut: 'reussi', verifie_le: MAINTENANT });
    expect(compter(base, 'ordres', "sorte = 'notification.florent'")).toBe(1);
  });

  it('un autre montant chez Stancer : rien n’est payé, un écart pour Florent', async () => {
    payer(pi, 100);
    expect((await envoyer('/v1/paiement-seance/etat', { jeton })).corps.paiement).toBe('en_cours');
    expect(base.query("SELECT etat_paiement FROM seances WHERE id = 's1'")[0].etat_paiement).toBe('a_payer');
    expect(compter(base, 'alertes', "sorte = 'paiement_ecart'")).toBe(1);
  });

  it('un refus marque la tentative échouée ; la page le dit', async () => {
    stancer.get(pi)!.status = 'refused';
    expect((await envoyer('/v1/paiement-seance/etat', { jeton })).corps.paiement).toBe('echoue');
    expect(base.query('SELECT statut FROM paiements')[0].statut).toBe('echoue');
  });

  it('revue du 19/12 — refusée puis payée sur la même page Stancer : la page relit, la séance passe payée', async () => {
    stancer.get(pi)!.status = 'refused';
    expect((await envoyer('/v1/paiement-seance/etat', { jeton })).corps.paiement).toBe('echoue');
    payer(pi);
    expect((await envoyer('/v1/paiement-seance/etat', { jeton })).corps.paiement).toBe('recu');
    expect(base.query('SELECT statut FROM paiements')[0].statut).toBe('reussi');
    expect(base.query("SELECT etat_paiement FROM seances WHERE id = 's1'")[0].etat_paiement).toBe('payee');
    expect(compter(base, 'alertes', "sorte = 'paiement_ecart'")).toBe(0);
  });

  it('revue du 19/12 — refusée puis payée, page fermée : le passage relit la tentative manquée, 24 heures au plus', async () => {
    stancer.get(pi)!.status = 'refused';
    await envoyer('/v1/paiement-seance/etat', { jeton });
    payer(pi);
    vi.setSystemTime(MAINTENANT + 31 * MINUTE);
    expect(await relancerLesVerifications(env, Date.now())).toEqual({ relues: 1, payees: ['s1'] });
    expect(base.query("SELECT etat_paiement FROM seances WHERE id = 's1'")[0].etat_paiement).toBe('payee');
    // Au-delà de 24 heures, une tentative manquée ne se relit plus.
    base.query("UPDATE paiements SET statut = 'echoue', verifie_le = NULL");
    vi.setSystemTime(MAINTENANT + 25 * HEURE);
    expect((await relancerLesVerifications(env, Date.now())).relues).toBe(0);
  });

  it('revue du 19/12 — le prix a changé après la création du paiement : reçu, mais la séance reste à payer, et un écart', async () => {
    base.query("UPDATE seances SET montant_centimes = 9000 WHERE id = 's1'");
    payer(pi);
    expect((await envoyer('/v1/paiement-seance/etat', { jeton })).corps.paiement).toBe('recu');
    expect(base.query('SELECT statut FROM paiements')[0].statut).toBe('reussi');
    expect(base.query("SELECT etat_paiement FROM seances WHERE id = 's1'")[0].etat_paiement).toBe('a_payer');
    expect(compter(base, 'alertes', "sorte = 'paiement_ecart'")).toBe(1);
    // Pas de facture automatique d'une séance qui n'est pas soldée.
    expect(compter(base, 'ordres', "sorte = 'facture.qonto.creer'")).toBe(0);
  });

  it('revue du 19/12 — deux paiements de la même séance : le second est enregistré et signalé', async () => {
    payer(pi);
    await envoyer('/v1/paiement-seance/etat', { jeton });
    expect(compter(base, 'alertes', "sorte = 'paiement_ecart'")).toBe(0);
    base.query(`INSERT INTO paiements (id, seance_id, prestataire, reference, montant_centimes, devise, statut, test, created_at, updated_at)
      VALUES ('p2', 's1', 'stancer', 'pi_second', 8000, 'EUR', 'cree', 1, ${MAINTENANT}, ${MAINTENANT})`);
    stancer.set('pi_second', { id: 'pi_second', status: 'captured', amount: 8000, currency: 'eur', url: 'https://payment.stancer.com/x', return_url: PAGE });
    vi.setSystemTime(MAINTENANT + 3 * MINUTE);
    await relancerLesVerifications(env, Date.now());
    expect(base.query("SELECT statut FROM paiements WHERE id = 'p2'")[0].statut).toBe('reussi');
    expect(compter(base, 'alertes', "sorte = 'paiement_ecart'")).toBe(1);
  });

  it('une séance payée à l’avance se facture une fois passée : l’ordre attend la fin de la séance', async () => {
    payer(pi);
    await envoyer('/v1/paiement-seance/etat', { jeton });
    const [ordre] = base.query("SELECT etat, prevu_le, cle_unicite FROM ordres WHERE sorte = 'facture.qonto.creer'");
    expect(ordre).toEqual({ etat: 'prevu', prevu_le: LUNDI_9H30 + 90 * MINUTE, cle_unicite: 'facture:seance:s1' });
    expect(await facturerLesSeancesPassees(env, MAINTENANT)).toBe(0);
    // Passée, sans clé Qonto : un refus, qui ne se représente pas — Florent la fait à la main.
    await facturerLesSeancesPassees(env, LUNDI_9H30 + 2 * HEURE);
    expect(base.query("SELECT etat, motif FROM ordres WHERE sorte = 'facture.qonto.creer'")[0]).toEqual({ etat: 'echec', motif: 'refus_6' });
  });

  it('le filet du passage : une tentative restée en attente est relue', async () => {
    payer(pi);
    vi.setSystemTime(MAINTENANT + MINUTE);
    expect((await relancerLesVerifications(env, Date.now())).relues).toBe(0);
    vi.setSystemTime(MAINTENANT + 3 * MINUTE);
    expect(await relancerLesVerifications(env, Date.now())).toEqual({ relues: 1, payees: ['s1'] });
    expect(base.query("SELECT etat_paiement FROM seances WHERE id = 's1'")[0].etat_paiement).toBe('payee');
  });
});

// ─── Un stage ───────────────────────────────────────────────────────────────

const inscription = (champs: Record<string, unknown> = {}) => ({
  cle: nouvelleCle(), evenement: 'ev1',
  identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org' },
  adresse: { adresse: '12 rue des Tilleuls', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' },
  paiement: 'carte', ...champs,
});

describe('s’inscrire à un stage — POST /v1/inscriptions', () => {
  beforeEach(async () => { await ajouterEvenement(base, 'ev1', 2, 16000); });

  it('la place gardée, puis le paiement chez Stancer, du prix de l’évènement ; le retour porte la référence', async () => {
    const r = await envoyer('/v1/inscriptions', inscription());
    expect(r.corps).toMatchObject({ ok: true, montant_centimes: 16000, paiement: { mode: 'carte' } });
    expect(r.corps.retenue_jusqua).toBeUndefined();
    expect(r.corps.paiement.url_paiement).toMatch(/^https:\/\/payment\.stancer\.com\//);
    const [creation] = creations();
    expect(creation.corps.amount).toBe(16000);
    expect(creation.corps.return_url).toBe(`https://essai-recette.luminose.fr/?retour=stancer#inscription=${r.corps.inscription}`);
    expect(base.query('SELECT statut, mode_paiement, montant_centimes FROM inscriptions')[0]).toEqual({ statut: 'retenue', mode_paiement: 'carte', montant_centimes: 16000 });
    expect(base.query('SELECT prestataire, statut, test FROM paiements')).toEqual([{ prestataire: 'stancer', statut: 'cree', test: 1 }]);
  });

  it('la civilité reçue va sur la fiche (Florent, 07/12/2026)', async () => {
    expect((await envoyer('/v1/inscriptions', inscription({ paiement: 'virement', identite: { civilite: 'Mme', prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org' } }))).corps)
      .toMatchObject({ ok: true });
    expect(base.query('SELECT civilite FROM clients')).toEqual([{ civilite: 'Mme' }]);
  });

  it('un montant envoyé par le navigateur est refusé par la porte, sans appeler Stancer', async () => {
    expect((await envoyer('/v1/inscriptions', inscription({ montant_centimes: 100 }))).corps).toMatchObject({ ok: false, motif: 'invalide' });
    expect(appels).toEqual([]);
  });

  it('rejouée, la même clé rend le même reçu et la même adresse de paiement : rien en double', async () => {
    const envoi = inscription();
    const a = await envoyer('/v1/inscriptions', envoi);
    const b = await envoyer('/v1/inscriptions', envoi);
    expect(b.corps).toEqual(a.corps);
    expect(compter(base, 'inscriptions')).toBe(1);
    expect(creations()).toHaveLength(1);
  });

  it('un stage complet : `journee_complete`, rien chez Stancer', async () => {
    await envoyer('/v1/inscriptions', inscription({ identite: { prenom: 'Lou', nom: 'Essai', email: 'lou@example.org' } }));
    await envoyer('/v1/inscriptions', inscription({ identite: { prenom: 'Noé', nom: 'Essai', email: 'noe@example.org' } }));
    appels = [];
    expect((await envoyer('/v1/inscriptions', inscription())).corps).toEqual({ ok: false, motif: 'journee_complete' });
    expect(appels).toEqual([]);
  });

  it('une seconde inscription vivante de la même personne : la même réponse, mais « à rapprocher »', async () => {
    await envoyer('/v1/inscriptions', inscription());
    expect((await envoyer('/v1/inscriptions', inscription())).corps.ok).toBe(true);
    expect(compter(base, 'inscriptions', 'client_id IS NULL')).toBe(1);
    expect(compter(base, 'alertes', "sorte = 'a_rapprocher' AND objet_type = 'inscription'")).toBe(1);
    // Sans fiche, le client Stancer porte l'identifiant de l'inscription — nu : Stancer refuse au-delà de 36 caractères.
    for (const a of appels.filter((x) => x.url.endsWith('/v2/customers/'))) expect(a.corps.external_id.length).toBeLessThanOrEqual(36);
  });

  it('un stage gratuit : confirmé d’emblée, sans Stancer ; un évènement inconnu : `invalide`', async () => {
    await ajouterEvenement(base, 'ev0', 5, 0);
    expect((await envoyer('/v1/inscriptions', inscription({ evenement: 'ev0' }))).corps).toMatchObject({ ok: true, montant_centimes: 0, paiement: { mode: 'aucun' } });
    expect((await envoyer('/v1/inscriptions', inscription({ evenement: 'inconnu' }))).corps).toEqual({ ok: false, motif: 'invalide', champs: ['evenement'] });
    expect(appels).toEqual([]);
  });
});

describe('le paiement d’un stage — POST /v1/inscriptions/etat, et les places rendues', () => {
  let reference: string;
  let pi: string;
  beforeEach(async () => {
    await ajouterEvenement(base, 'ev1', 2, 16000);
    const r = await envoyer('/v1/inscriptions', inscription());
    reference = r.corps.inscription;
    pi = String(r.corps.paiement.url_paiement).split('/').pop()!;
  });

  it('payé chez Stancer : l’inscription payée, sa confirmation, sa facture, une seule alerte — une fois', async () => {
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps).toEqual({ ok: true, paiement: 'en_cours' });
    payer(pi);
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps).toEqual({ ok: true, paiement: 'recu' });
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('payee');
    const ordres = base.query('SELECT sorte, cle_unicite FROM ordres ORDER BY sorte').map((o) => `${o.sorte} ${String(o.cle_unicite).split(':')[0]}`);
    // Un geste, une alerte (16/12/2026) : celle de l'inscription dit le paiement, et n'attend plus.
    expect(ordres).toEqual(['contact.brevo contact', 'facture.qonto.creer facture', 'message.email inscription_confirmation', 'notification.florent inscription']);
    const alerte = base.query("SELECT prevu_le, created_at FROM ordres WHERE sorte = 'notification.florent'")[0];
    expect(Number(alerte.prevu_le)).toBeLessThan(Number(alerte.created_at) + 15 * 60_000);
    await envoyer('/v1/inscriptions/etat', { inscription: reference });
    expect(compter(base, 'ordres')).toBe(4);
  });

  it('lot 9 — payé puis l’onglet fermé, sans retour : le passage relit Stancer, l’inscription passe payée et confirmée', async () => {
    payer(pi);
    // Personne ne revient sur la page : seul le passage planifié relit.
    vi.setSystemTime(MAINTENANT + 3 * MINUTE);
    expect((await relancerLesVerifications(env, Date.now())).relues).toBe(1);
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('payee');
    expect(base.query("SELECT COUNT(*) AS n FROM ordres WHERE modele_cle = 'inscription_confirmation'")[0].n).toBe(1);
  });

  it('une référence inconnue : `lien_invalide`', async () => {
    expect((await envoyer('/v1/inscriptions/etat', { inscription: 'inconnue-0000000000' })).corps).toEqual({ ok: false, motif: 'lien_invalide' });
  });

  it('la place ne s’échoit plus : payée des jours après, l’inscription passe payée et reçoit sa confirmation', async () => {
    vi.setSystemTime(MAINTENANT + 5 * 24 * HEURE);
    await suivreLesInscriptions(env, Date.now());
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('retenue');
    payer(pi);
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps.paiement).toBe('recu');
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('payee');
    expect(compter(base, 'alertes', "sorte = 'paiement_tardif'")).toBe(0);
    expect(compter(base, 'ordres', "modele_cle = 'inscription_confirmation'")).toBe(1);
  });

  it('revue du 19/12 — carte refusée puis acceptée sur la même page : l’inscription passe payée', async () => {
    stancer.get(pi)!.status = 'refused';
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps.paiement).toBe('echoue');
    payer(pi);
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps.paiement).toBe('recu');
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('payee');
  });

  it('revue du 19/12 — le prix de l’inscription a changé : reçu, l’inscription reste retenue, un écart et pas de « tardif »', async () => {
    base.query('UPDATE inscriptions SET montant_centimes = 12000');
    payer(pi);
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps.paiement).toBe('en_cours');
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('retenue');
    expect(compter(base, 'alertes', "sorte = 'paiement_ecart'")).toBe(1);
    expect(compter(base, 'alertes', "sorte = 'paiement_tardif'")).toBe(0);
  });

  it('une inscription désinscrite par Florent puis payée : enregistré et signalé, sans la place', async () => {
    base.query("UPDATE inscriptions SET statut = 'annulee'");
    payer(pi);
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps.paiement).toBe('en_cours');
    expect(base.query('SELECT statut FROM paiements')[0].statut).toBe('reussi');
    expect(compter(base, 'alertes', "sorte = 'paiement_tardif'")).toBe(1);
  });
});

// ─── Une inscription vaut sans paiement (03/12/2026) ─────────────────────────

const JOUR_MS = 24 * HEURE;
const ordresDe = (modele: string) => compter(base, 'ordres', 'modele_cle = ?', modele);

describe('s’inscrire en payant par virement', () => {
  beforeEach(async () => { await ajouterEvenement(base, 'ev1', 20, 16000); });

  it('la place gardée, rien chez Stancer, le RIB et le lien de paiement par e-mail', async () => {
    const r = await envoyer('/v1/inscriptions', inscription({ paiement: 'virement' }));
    expect(r.corps).toEqual({ ok: true, inscription: expect.any(String), montant_centimes: 16000, paiement: { mode: 'virement' } });
    expect(appels).toEqual([]);
    expect(base.query('SELECT statut, mode_paiement FROM inscriptions')[0]).toEqual({ statut: 'retenue', mode_paiement: 'virement' });
    const cle = base.query("SELECT cle_unicite FROM ordres WHERE modele_cle = 'inscription_paiement_attente'")[0].cle_unicite;
    const m = await messageDInscription(env, env.CLIENTS, String(cle), Date.now()) as any;
    expect(m.valeurs.reste_a_payer).toBe('160 €');
    expect(m.valeurs.lien_paiement).toMatch(/^https:\/\/essai-recette\.luminose\.fr\/#paiement=/);
  });

  it('au-delà de la borne des inscriptions non payées du site : `trop_de_demandes`, une alerte', async () => {
    base.query("UPDATE reglages SET valeur = 2 WHERE cle = 'retenues_site_max_evenement'");
    for (const prenom of ['Lou', 'Noa']) {
      expect((await envoyer('/v1/inscriptions', inscription({ paiement: 'virement', identite: { prenom, nom: 'Essai', email: `${prenom.toLowerCase()}@example.org` } }))).corps).toMatchObject({ ok: true });
    }
    expect((await envoyer('/v1/inscriptions', inscription({ paiement: 'virement' }))).corps).toEqual({ ok: false, motif: 'trop_de_demandes' });
    expect(compter(base, 'alertes', "sorte = 'borne_atteinte' AND objet_id = 'retenues_site_max_evenement'")).toBe(1);
    // Une inscription payée ne compte plus : la place se libère pour la borne.
    base.query("UPDATE inscriptions SET statut = 'payee' WHERE rowid = (SELECT MIN(rowid) FROM inscriptions)");
    expect((await envoyer('/v1/inscriptions', inscription({ paiement: 'virement' }))).corps).toMatchObject({ ok: true });
  });
});

describe('passer au virement après l’inscription par carte — POST /v1/inscriptions/reglement (21/12/2026)', () => {
  beforeEach(async () => { await ajouterEvenement(base, 'ev1', 20, 16000); });

  it('l’inscription par carte, non payée, passe au virement : le RIB part, l’alerte de Florent aussi', async () => {
    const r = await envoyer('/v1/inscriptions', inscription());
    expect(r.corps.paiement.mode).toBe('carte');
    const id = base.query('SELECT id FROM inscriptions')[0].id;
    expect((await envoyer('/v1/inscriptions/reglement', { inscription: r.corps.inscription, paiement: 'virement' })).corps)
      .toEqual({ ok: true, paiement: 'virement' });
    expect(base.query('SELECT statut, mode_paiement FROM inscriptions')[0]).toEqual({ statut: 'retenue', mode_paiement: 'virement' });
    expect(ordresDe('inscription_paiement_attente')).toBe(1);
    expect(base.query('SELECT prevu_le FROM ordres WHERE cle_unicite = ?', `inscription:${id}`)[0].prevu_le).toBeLessThanOrEqual(Date.now());
    // Redemandé : la même réponse, un seul e-mail.
    expect((await envoyer('/v1/inscriptions/reglement', { inscription: r.corps.inscription, paiement: 'virement' })).corps)
      .toEqual({ ok: true, paiement: 'virement' });
    expect(ordresDe('inscription_paiement_attente')).toBe(1);
  });

  it('débitée à l’instant, gestion ne le sait pas encore : Stancer relu, « reçu », jamais de virement (25/12/2026)', async () => {
    const r = await envoyer('/v1/inscriptions', inscription());
    payer(base.query('SELECT reference FROM paiements')[0].reference as string);
    expect((await envoyer('/v1/inscriptions/reglement', { inscription: r.corps.inscription, paiement: 'virement' })).corps)
      .toEqual({ ok: true, paiement: 'recu' });
    expect(base.query('SELECT statut, mode_paiement FROM inscriptions')[0]).toEqual({ statut: 'payee', mode_paiement: 'carte' });
    expect(ordresDe('inscription_paiement_attente')).toBe(0);
  });

  it('payée : « reçu », rien ne change ; une référence inconnue : refusé', async () => {
    const r = await envoyer('/v1/inscriptions', inscription());
    base.query("UPDATE inscriptions SET statut = 'payee'");
    expect((await envoyer('/v1/inscriptions/reglement', { inscription: r.corps.inscription, paiement: 'virement' })).corps)
      .toEqual({ ok: true, paiement: 'recu' });
    expect((await envoyer('/v1/inscriptions/reglement', { inscription: 'inconnueinconnue00', paiement: 'virement' })).corps)
      .toEqual({ ok: false, motif: 'lien_invalide' });
  });
});

describe('payer par le lien — POST /v1/inscriptions/paiement', () => {
  let id: string;
  let reference: string;
  const lien = async () => (await lienDePaiementInscription(env, id, 1, LUNDI_9H30, Date.now()))!.split('#paiement=')[1];
  beforeEach(async () => {
    await ajouterEvenement(base, 'ev1', 1, 16000);
    reference = (await envoyer('/v1/inscriptions', inscription({ paiement: 'virement' }))).corps.inscription;
    id = String(base.query('SELECT id FROM inscriptions')[0].id);
  });

  it('le lien ouvre le paiement, sans coordonnées ; Stancer ramène à la page d’inscription', async () => {
    const r = await envoyer('/v1/inscriptions/paiement', { jeton: await lien() });
    expect(r.corps).toMatchObject({ ok: true, inscription: reference, montant_centimes: 16000, paiement: 'pret' });
    expect(r.corps.libelle).toBe('Journée d\'essai — lundi 11 janvier');
    expect(creations()[0].corps.return_url).toBe(`https://essai-recette.luminose.fr/?retour=stancer#inscription=${reference}`);
    // Rouvert : le même paiement.
    expect((await envoyer('/v1/inscriptions/paiement', { inscription: reference })).corps.url_paiement).toBe(r.corps.url_paiement);
    expect(creations()).toHaveLength(1);
    payer(String(r.corps.url_paiement).split('/').pop()!);
    expect((await envoyer('/v1/inscriptions/etat', { inscription: reference })).corps.paiement).toBe('recu');
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('payee');
    expect((await envoyer('/v1/inscriptions/paiement', { jeton: await lien() })).corps.paiement).toBe('recu');
  });

  it('un jeton faux, d’une séance ou révoqué : `lien_invalide`', async () => {
    expect((await envoyer('/v1/inscriptions/paiement', { jeton: 'faux.jeton' })).corps).toEqual({ ok: false, motif: 'lien_invalide' });
    const seance = await signerJeton(env, { usage: 'paiement', objet: id, echeance: LUNDI_9H30, version: 1 });
    expect((await envoyer('/v1/inscriptions/paiement', { jeton: seance })).corps).toEqual({ ok: false, motif: 'lien_invalide' });
    const jeton = await lien();
    base.query('UPDATE inscriptions SET liens_version = 2');
    expect((await envoyer('/v1/inscriptions/paiement', { jeton })).corps).toEqual({ ok: false, motif: 'lien_invalide' });
    expect(appels).toEqual([]);
  });

  it('annulée : le lien reprend la place s’il en reste ; sinon `journee_complete`', async () => {
    base.query("UPDATE inscriptions SET statut = 'annulee'");
    // Quelqu'un d'autre prend la dernière place.
    await envoyer('/v1/inscriptions', inscription({ paiement: 'virement', identite: { prenom: 'Lou', nom: 'Essai', email: 'lou@example.org' } }));
    expect((await envoyer('/v1/inscriptions/paiement', { jeton: await lien() })).corps).toEqual({ ok: false, motif: 'journee_complete' });
    base.query("UPDATE inscriptions SET statut = 'annulee' WHERE id <> ?", id);
    expect((await envoyer('/v1/inscriptions/paiement', { jeton: await lien() })).corps.paiement).toBe('pret');
    expect(base.query('SELECT statut, mode_paiement FROM inscriptions WHERE id = ?', id)[0]).toEqual({ statut: 'retenue', mode_paiement: 'carte' });
  });
});

describe('suivre les inscriptions non payées', () => {
  const suivre = (instant: number) => { vi.setSystemTime(instant); return suivreLesInscriptions(env, instant); };
  beforeEach(async () => { await ajouterEvenement(base, 'ev1', 20, 16000); });

  it('carte non aboutie : l’e-mail une heure après, avec le lien ; puis le rappel à J+3, « À contacter » à J+7 — une fois chacun', async () => {
    await envoyer('/v1/inscriptions', inscription());
    await suivre(MAINTENANT + 30 * MINUTE);
    expect(ordresDe('inscription_paiement_carte')).toBe(0);
    await suivre(MAINTENANT + HEURE + 11 * MINUTE);
    expect(ordresDe('inscription_paiement_carte')).toBe(1);
    await suivre(MAINTENANT + 3 * JOUR_MS - HEURE);
    expect(ordresDe('inscription_relance')).toBe(0);
    await suivre(MAINTENANT + 3 * JOUR_MS);
    expect(ordresDe('inscription_relance')).toBe(1);
    expect(compter(base, 'alertes', "sorte = 'a_contacter'")).toBe(0);
    await suivre(MAINTENANT + 7 * JOUR_MS);
    await suivre(MAINTENANT + 7 * JOUR_MS + HEURE);
    expect(ordresDe('inscription_paiement_carte')).toBe(1);
    expect(ordresDe('inscription_relance')).toBe(1);
    expect(compter(base, 'alertes', "sorte = 'a_contacter' AND resolue_le IS NULL")).toBe(1);
    // Contactée : l'alerte ne se rouvre pas.
    base.query("UPDATE alertes SET resolue_le = 1 WHERE sorte = 'a_contacter'");
    await suivre(MAINTENANT + 8 * JOUR_MS);
    expect(compter(base, 'alertes', "sorte = 'a_contacter'")).toBe(1);
    expect(base.query('SELECT statut FROM inscriptions')[0].statut).toBe('retenue');
  });

  it('un stage proche : J-7 et J-5 du stage, jamais moins d’un jour après l’inscription ; le rappel pas la nuit', async () => {
    const debut = MAINTENANT + 7 * JOUR_MS + 12 * HEURE;
    base.query("UPDATE evenements SET debut = ? WHERE id = 'ev1'", debut);
    await envoyer('/v1/inscriptions', inscription({ paiement: 'virement' }));
    await suivre(MAINTENANT + 20 * HEURE);
    expect(ordresDe('inscription_relance')).toBe(0);
    // J-7 du stage tombe douze heures après l'inscription : le rappel attend le lendemain, 11 h à Paris.
    await suivre(MAINTENANT + JOUR_MS + HEURE);
    expect(ordresDe('inscription_relance')).toBe(1);
    await suivre(debut - 5 * JOUR_MS - HEURE);
    expect(compter(base, 'alertes', "sorte = 'a_contacter'")).toBe(0);
    await suivre(debut - 5 * JOUR_MS);
    expect(compter(base, 'alertes', "sorte = 'a_contacter'")).toBe(1);
  });

  it('la nuit, pas de rappel ; un délai à 0 le coupe ; payée, l’alerte se résout et le rappel s’annule', async () => {
    await envoyer('/v1/inscriptions', inscription({ paiement: 'virement' }));
    // 3 h du matin à Paris (2 h UTC), J+4.
    await suivre(Date.UTC(2026, 11, 5, 2, 0));
    expect(ordresDe('inscription_relance')).toBe(0);
    base.query("UPDATE reglages SET valeur = 0 WHERE cle IN ('relance_inscription_h', 'relance_avant_stage_h')");
    await suivre(Date.UTC(2026, 11, 5, 10, 0));
    expect(ordresDe('inscription_relance')).toBe(0);
    await suivre(MAINTENANT + 8 * JOUR_MS);
    expect(compter(base, 'alertes', "sorte = 'a_contacter' AND resolue_le IS NULL")).toBe(1);
    base.query("UPDATE inscriptions SET statut = 'payee'");
    await suivre(MAINTENANT + 8 * JOUR_MS + HEURE);
    expect(compter(base, 'alertes', "sorte = 'a_contacter' AND resolue_le IS NULL")).toBe(0);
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

// ─── Avant la bascule (02/12/2026) : codes promo, questionnaire, facture ─────

const code = (id: string, champs: Record<string, unknown>) => {
  const k = { code: 'AMIS', reduction_pourcent: null, reduction_centimes: null, evenement_id: null, fin_le: null, utilisations_max: null, actif: 1, ...champs };
  base.query(`INSERT INTO codes_promo (id, code, reduction_pourcent, reduction_centimes, evenement_id, fin_le, utilisations_max, actif, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`, id, k.code, k.reduction_pourcent, k.reduction_centimes, k.evenement_id, k.fin_le, k.utilisations_max, k.actif);
};

describe('les codes promo d’un stage', () => {
  beforeEach(async () => { await ajouterEvenement(base, 'ev1', 5, 16000); });

  it('vérifier un code : le montant de gestion, rien d’écrit ; tapé en minuscules, il vaut', async () => {
    code('k1', { code: 'AMIS15', reduction_pourcent: 15 });
    expect((await envoyer('/v1/inscriptions/code-promo', { evenement: 'ev1', code: 'amis15' })).corps)
      .toEqual({ ok: true, code: 'AMIS15', montant_centimes: 13600, reduction_centimes: 2400 });
    expect((await envoyer('/v1/inscriptions/code-promo', { evenement: 'ev1', code: 'FAUX' })).corps).toEqual({ ok: false, motif: 'code_invalide' });
    expect(compter(base, 'inscriptions') + compter(base, 'commandes')).toBe(0);
  });

  it('un code d’un autre stage, échu, désactivé ou épuisé : `code_invalide`', async () => {
    await ajouterEvenement(base, 'ev2', 5, 16000);
    code('k1', { code: 'AUTRE', reduction_centimes: 1000, evenement_id: 'ev2' });
    code('k2', { code: 'ECHU', reduction_centimes: 1000, fin_le: MAINTENANT - 1 });
    code('k3', { code: 'ETEINT', reduction_centimes: 1000, actif: 0 });
    code('k4', { code: 'UNSEUL', reduction_centimes: 1000, utilisations_max: 1 });
    for (const c of ['AUTRE', 'ECHU', 'ETEINT']) {
      expect((await envoyer('/v1/inscriptions/code-promo', { evenement: 'ev1', code: c })).corps.motif).toBe('code_invalide');
    }
    expect((await envoyer('/v1/inscriptions', inscription({ code_promo: 'UNSEUL' }))).corps.montant_centimes).toBe(15000);
    const second = await envoyer('/v1/inscriptions', inscription({ code_promo: 'UNSEUL', identite: { prenom: 'Lou', nom: 'Essai', email: 'lou@example.org' } }));
    expect(second.corps).toEqual({ ok: false, motif: 'code_invalide' });
    expect(compter(base, 'inscriptions')).toBe(1);
  });

  it('s’inscrire avec un code en pourcentage : Stancer reçoit le montant réduit, l’inscription garde le code', async () => {
    code('k1', { code: 'AMIS15', reduction_pourcent: 15 });
    const r = await envoyer('/v1/inscriptions', inscription({ code_promo: 'Amis15' }));
    expect(r.corps).toMatchObject({ ok: true, montant_centimes: 13600, paiement: { mode: 'carte' } });
    expect(creations()[0].corps.amount).toBe(13600);
    expect(base.query('SELECT montant_centimes, code_promo FROM inscriptions')[0]).toEqual({ montant_centimes: 13600, code_promo: 'AMIS15' });
  });

  it('pas de code à 100 % : un code qui ne laisserait rien à payer est refusé, rien d’écrit', async () => {
    code('k1', { code: 'OFFERT', reduction_pourcent: 100 });
    code('k2', { code: 'GROS', reduction_centimes: 15950 });
    for (const c of ['OFFERT', 'GROS']) {
      expect((await envoyer('/v1/inscriptions/code-promo', { evenement: 'ev1', code: c })).corps).toEqual({ ok: false, motif: 'code_invalide' });
      expect((await envoyer('/v1/inscriptions', inscription({ code_promo: c }))).corps).toEqual({ ok: false, motif: 'code_invalide' });
    }
    expect(appels).toEqual([]);
    expect(compter(base, 'inscriptions')).toBe(0);
  });

  it('un stage gratuit reçoit sa confirmation : rien à payer n’est pas « pas payé »', async () => {
    await ajouterEvenement(base, 'ev0', 5, 0);
    expect((await envoyer('/v1/inscriptions', inscription({ evenement: 'ev0' }))).corps).toMatchObject({ ok: true, paiement: { mode: 'aucun' } });
    const cle = base.query("SELECT cle_unicite FROM ordres WHERE modele_cle = 'inscription_confirmation'")[0].cle_unicite;
    expect(await messageDInscription(env, env.CLIENTS, String(cle), Date.now())).toMatchObject({ destinataire: { email: 'emilie.martin@example.org' } });
  });
});

describe('le questionnaire de l’étape 1 rejoint l’inscription', () => {
  const questionnaire = (cle: string, evenement = 'ev1') => ({
    cle, contexte: 'groupe', version: 'complet', version_formulaire: 'essai-1', evenement,
    identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org' },
    coordonnees: { adresse: '1 rue des Lilas', code_postal: '31290', ville: 'Villefranche-de-Lauragais' },
    reponses: [{ cle: 'essai.question', libelle: 'Question d’essai', reponse: 'Réponse.' }],
    declaration: true, accord: { accepte: true, version: 1 },
  });
  beforeEach(async () => { await ajouterEvenement(base, 'ev1', 5, 16000); });

  it('par la clé de son envoi : rattaché à l’inscription et à sa fiche, qui reçoit l’adresse', async () => {
    const cleQ = nouvelleCle();
    expect((await envoyer('/v1/questionnaires', questionnaire(cleQ))).corps).toEqual({ ok: true });
    expect(base.query('SELECT client_id, inscription_id FROM questionnaires')[0]).toEqual({ client_id: null, inscription_id: null });
    const r = await envoyer('/v1/inscriptions', inscription({ questionnaire_envoi: cleQ, adresse: { adresse: '1 rue des Lilas', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' } }));
    expect(r.corps.ok).toBe(true);
    const i = base.query('SELECT id, client_id, questionnaire_id FROM inscriptions')[0];
    const q = base.query('SELECT id, client_id, inscription_id, fiche_completee_le FROM questionnaires')[0];
    expect(i.questionnaire_id).toBe(q.id);
    expect(q).toMatchObject({ client_id: i.client_id, inscription_id: i.id });
    expect(q.fiche_completee_le).not.toBeNull();
    expect(base.query('SELECT adresse, ville FROM clients WHERE id = ?', i.client_id)[0]).toEqual({ adresse: '1 rue des Lilas', ville: 'Villefranche-de-Lauragais' });
  });

  it('une clé inconnue, ou le questionnaire d’un autre stage : rien n’est rattaché, l’inscription passe', async () => {
    await ajouterEvenement(base, 'ev2', 5, 16000);
    const cleQ = nouvelleCle();
    await envoyer('/v1/questionnaires', questionnaire(cleQ, 'ev2'));
    expect((await envoyer('/v1/inscriptions', inscription({ questionnaire_envoi: cleQ }))).corps.ok).toBe(true);
    expect((await envoyer('/v1/inscriptions', inscription({ questionnaire_envoi: nouvelleCle(), identite: { prenom: 'Lou', nom: 'Essai', email: 'lou@example.org' } }))).corps.ok).toBe(true);
    expect(compter(base, 'inscriptions', 'questionnaire_id IS NOT NULL')).toBe(0);
    expect(compter(base, 'questionnaires', 'inscription_id IS NOT NULL OR client_id IS NOT NULL')).toBe(0);
  });
});

describe('la facture d’un stage payé en ligne', () => {
  it('un ordre par inscription, traité une fois le stage passé (sans clé Qonto : en échec, Florent alerté)', async () => {
    await ajouterEvenement(base, 'ev1', 2, 16000);
    const r = await envoyer('/v1/inscriptions', inscription());
    payer(String(r.corps.paiement.url_paiement).split('/').pop()!);
    await envoyer('/v1/inscriptions/etat', { inscription: r.corps.inscription });
    expect(base.query("SELECT objet_type, cle_unicite FROM ordres WHERE sorte = 'facture.qonto.creer'"))
      .toEqual([{ objet_type: 'inscription', cle_unicite: `facture:inscription:${base.query('SELECT id FROM inscriptions')[0].id}` }]);
    // Le stage n'a pas eu lieu : rien.
    expect(await facturerLesSeancesPassees(env, Date.now())).toBe(0);
    expect(base.query("SELECT etat FROM ordres WHERE sorte = 'facture.qonto.creer'")[0].etat).toBe('prevu');
    // Passé : la facture se tente — ici sans clé Qonto, un refus, l'ordre en échec et l'alerte.
    vi.setSystemTime(LUNDI_9H30 + HEURE);
    expect(await facturerLesSeancesPassees(env, Date.now())).toBe(0);
    expect(base.query("SELECT etat FROM ordres WHERE sorte = 'facture.qonto.creer'")[0].etat).toBe('echec');
    expect(compter(base, 'alertes', "sorte = 'message_echec'")).toBe(1);
  });

  // Florent, 15/12/2026 : une inscription payée puis annulée, « rien ne bouge sur la facture ».
  const payeePuis = async () => {
    await ajouterEvenement(base, 'ev1', 2, 16000);
    const r = await envoyer('/v1/inscriptions', inscription());
    payer(String(r.corps.paiement.url_paiement).split('/').pop()!);
    await envoyer('/v1/inscriptions/etat', { inscription: r.corps.inscription });
    return String(base.query('SELECT id FROM inscriptions')[0].id);
  };

  it('annulée par Florent : sa facture ne se fait pas, sans échec ni alerte', async () => {
    const id = await payeePuis();
    expect(await changerStatutInscription(base as unknown as D1Database, id, 'annulee', Date.now())).toBe(true);
    expect(base.query("SELECT etat, motif FROM ordres WHERE sorte = 'facture.qonto.creer'")).toEqual([{ etat: 'annule', motif: 'inscription_annulee' }]);
    vi.setSystemTime(LUNDI_9H30 + HEURE);
    expect(await facturerLesSeancesPassees(env, Date.now())).toBe(0);
    expect(compter(base, 'alertes', "sorte = 'message_echec'")).toBe(0);
    expect(compter(base, 'ordres', "cle_unicite LIKE 'echec:%'")).toBe(0);
  });

  it('annulée sans que l’ordre l’ait su : à la fin du stage, il s’annule sans bruit', async () => {
    await payeePuis();
    base.query("UPDATE inscriptions SET statut = 'annulee'");
    vi.setSystemTime(LUNDI_9H30 + HEURE);
    expect(await facturerLesSeancesPassees(env, Date.now())).toBe(0);
    expect(base.query("SELECT etat, motif FROM ordres WHERE sorte = 'facture.qonto.creer'")).toEqual([{ etat: 'annule', motif: 'inscription_annulee' }]);
    expect(compter(base, 'alertes', "sorte = 'message_echec'")).toBe(0);
  });
});

describe('le libellé et les refus de Stancer (lot 1, 13/12/2026)', () => {
  /** Un stage de deux jours au nom long, comme celui de la recette le 12/12. */
  beforeEach(async () => {
    await ajouterEvenement(base, 'ev1', 5, 23000);
    base.query(`UPDATE evenements SET nom = 'Stage d''essai — deux jours de breathwork', fin = ?1 WHERE id = 'ev1'`, LUNDI_9H30 + 32 * HEURE);
  });

  it('le stage de deux jours payé par carte : le libellé tient en 64 caractères, le paiement se crée', async () => {
    const r = await envoyer('/v1/inscriptions', inscription({ identite: { prenom: 'Inès', nom: 'Essai-Lot-Un-Deux-Jours', email: 'ines@example.org' } }));
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ ok: true, paiement: { mode: 'carte' } });
    const description = creations()[0].corps.description as string;
    expect(description.length).toBeLessThanOrEqual(64);
    expect(description).toContain('11–12 janvier 2027');
  });

  it('Stancer refuse une donnée : la page reçoit `ferme` et non un 503 ; la place reste gardée ; Florent est alerté', async () => {
    refusStancer = true;
    const r = await envoyer('/v1/inscriptions', inscription());
    expect(r.statut).toBe(200);
    expect(r.corps).toEqual({ ok: false, motif: 'ferme' });
    expect(base.query('SELECT statut FROM inscriptions')).toEqual([{ statut: 'retenue' }]);
    expect(compter(base, 'ordres', "sorte = 'notification.florent' AND cle_unicite LIKE 'paiement_refuse:inscription:%'")).toBe(1);
    expect(compter(base, 'alertes', "sorte = 'a_contacter' AND objet_type = 'inscription'")).toBe(1);
    // Par le lien de paiement aussi : `ferme`, et l'alerte ne se double pas.
    const id = String(base.query('SELECT id FROM inscriptions')[0].id);
    const lien = (await lienDePaiementInscription(env, id, 1, LUNDI_9H30, Date.now()))!.split('#paiement=')[1];
    expect((await envoyer('/v1/inscriptions/paiement', { jeton: lien })).corps).toEqual({ ok: false, motif: 'ferme' });
    expect(compter(base, 'ordres', "cle_unicite LIKE 'paiement_refuse:%'")).toBe(1);
  });

  it('une séance : le libellé dit le type et « 1er » ; un refus de Stancer rend `ferme` et alerte Florent', async () => {
    ficheEssai(base, 'c1', AVEC_ADRESSE);
    seanceEssai(base, 's1', 'c1');
    base.query("UPDATE seances SET montant_centimes = 8000 WHERE id = 's1'");
    const jeton = await lienPaiement('s1');
    expect((await envoyer('/v1/paiement-seance', { jeton })).corps.libelle).toMatch(/ du 11 janvier 2027$/);
    // Un nouvel essai : le même jeton redemanderait la tentative prête.
    base.query('DELETE FROM paiements');
    refusStancer = true;
    const r = await envoyer('/v1/paiement-seance', { jeton });
    expect(r.statut).toBe(200);
    expect(r.corps).toEqual({ ok: false, motif: 'ferme' });
    expect(compter(base, 'ordres', "cle_unicite = 'paiement_refuse:seance:s1'")).toBe(1);
  });
});
