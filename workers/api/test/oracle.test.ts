/**
 * L'Oracle (SPEC §14.6.9, lot 7) : commandé sur le site, payé chez Stancer,
 * facturé dans Qonto, confirmé à la personne, annoncé à Florent — sans intermédiaire.
 * Stancer et Qonto sont simulés ; identités fictives seulement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { PortePublique } from '../src/index';
import porte from '../../porte/src/index';
import { makeEnv, type TestD1 } from './helpers/d1';
import { MAINTENANT, MINUTE } from './helpers/clients';
import { relancerLesCommandes, messageDeCommande, adresseDeLivraison, COMMANDES_MAX_JOUR, CREATIONS_MAX } from '../src/clients/oracle';
import { facturerLesSeancesPassees } from '../src/clients/stancer';
import { composerCommande } from '../src/clients/notifications';
import { executer } from './helpers/portes';
import { corpsFacture } from '../src/qonto';

const SITE = 'https://recette.luminose.fr';
const PAGE = 'https://recette.luminose.fr/outils/oracle/commande.html';
const CLE_STANCER = 'stest_Essai123';

let env: any;
let base: TestD1;
let attentes: Promise<unknown>[];
let appels: { url: string; methode: string; corps: any; entetes: Record<string, string> }[];
let stancer: Map<string, { id: string; status: string; amount: number; currency: string; url: string; return_url: string }>;

const ctx = () => ({ waitUntil: (p: Promise<unknown>) => { attentes.push(p); }, passThroughOnException: () => {} }) as unknown as ExecutionContext;
const libre = { limit: async () => ({ success: true }) };
const envPorte = () => ({
  ENVIRONNEMENT: 'recette', ORIGINE_SITE: SITE,
  GESTION_PUBLIQUE: new PortePublique(ctx(), env),
  LIMITE_INSCRIPTIONS: libre, LIMITE_PAIEMENTS: libre, LIMITE_QUESTIONNAIRES: libre, LIMITE_CRENEAUX: libre,
});

const envoyer = async (chemin: string, envoi: unknown) => {
  const r = await porte.fetch(new Request(`https://api-recette.luminose.fr${chemin}`, {
    method: 'POST', body: JSON.stringify(envoi), headers: { Origin: SITE, 'Content-Type': 'application/json' },
  }), envPorte() as any);
  const corps = r.status === 200 ? await r.json() as any : null;
  await Promise.all(attentes);
  attentes = [];
  return { statut: r.status, corps };
};

const console_ = async (methode: string, chemin: string, envoi?: unknown) =>
  app.fetch(new Request(`https://api.test${chemin}`, {
    method: methode, headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(env, true) },
    body: envoi === undefined ? undefined : JSON.stringify(envoi),
  }), env);
const liste = async (filtre: Record<string, unknown> = {}) => (await console_('POST', '/api/oracle/liste', filtre)).json() as Promise<any>;

const json = (corps: unknown, status = 200) => Response.json(corps, { status });

const fauxFetch = async (entree: RequestInfo | URL, init?: RequestInit) => {
  const url = String(entree);
  const corps = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
  appels.push({ url, methode: init?.method ?? 'GET', corps, entetes: (init?.headers ?? {}) as Record<string, string> });
  if (url === 'https://api.stancer.com/v2/customers/') return json({ id: `cust_${appels.length}` });
  if (url === 'https://api.stancer.com/v2/payment_intents/' && init?.method === 'POST') {
    const cle = (init.headers as Record<string, string>)['Idempotency-Key'];
    const id = `pi_${cle.replace(/[^A-Za-z0-9]/g, '').slice(-14)}`;
    if (!stancer.has(id)) {
      stancer.set(id, { id, status: 'require_payment_method', amount: corps.amount, currency: corps.currency, url: `https://payment.stancer.com/payment_intents/${id}`, return_url: corps.return_url });
    }
    return json(stancer.get(id));
  }
  const m = /^https:\/\/api\.stancer\.com\/v2\/payment_intents\/([^/]+)$/.exec(url);
  if (m) return stancer.has(m[1]) ? json(stancer.get(m[1])) : new Response('', { status: 404 });
  // Qonto, bac à sable.
  const u = new URL(url);
  if (u.pathname === '/v2/organization') return json({ organization: { bank_accounts: [{ iban: 'FR76 3000 6000 0112 3456 7890 189', main: true, status: 'active' }] } });
  if (u.pathname === '/v2/clients' && (init?.method ?? 'GET') === 'GET') return json({ clients: [] });
  if (u.pathname === '/v2/clients') return json({ client: { id: 'qc-oracle' } });
  if (u.pathname === '/v2/client_invoices') return json({ client_invoice: { id: 'qi-oracle', number: 'F-2027-010' } }, 201);
  if (url === 'https://api.brevo.com/v3/contacts') return json({}, 201);
  return new Response('inattendu', { status: 500 });
};

let n = 0;
const nouvelleCle = () => `cle-oracle-${String(++n).padStart(8, '0')}`;
const commande = (champs: Record<string, unknown> = {}) => ({
  cle: nouvelleCle(), prenom: 'Camille', nom: 'Exemple', email: 'camille@example.org', telephone: '06 00 00 00 00',
  adresse: '1 rue de l’Exemple', complement: 'Bâtiment B', code_postal: '33000', ville: 'Bordeaux', pays: 'FR', quantite: 1, ...champs,
});
const payer = (id: string, amount?: number) => Object.assign(stancer.get(id)!, { status: 'captured', ...(amount ? { amount } : {}) });
const lue = (): any => base.query('SELECT * FROM achats')[0];

beforeEach(() => {
  env = {
    ...makeEnv({ clients: true }), ENVIRONNEMENT: 'recette', STANCER_CLE: CLE_STANCER, PAGE_ORACLE: PAGE,
    DETOURNEMENT_EMAIL: 'florent@example.org', QONTO_CLE: 'luminose-1234:secret-de-test', QONTO_JETON_STAGING: 'jeton-staging',
  };
  base = env.CLIENTS as unknown as TestD1;
  attentes = [];
  appels = [];
  stancer = new Map();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fauxFetch as typeof fetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MAINTENANT);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('le prix affiché — GET /v1/oracle/prix', () => {
  const lirePrix = async () => (await porte.fetch(new Request('https://api-recette.luminose.fr/v1/oracle/prix', { headers: { Origin: SITE } }), envPorte() as any)).json() as Promise<any>;
  const regler = (cle: string, valeur: number) => base.query(`UPDATE reglages SET valeur = ${valeur} WHERE cle = '${cle}'`);

  it('celui des réglages, et le même que la commande débite', async () => {
    expect(await lirePrix()).toEqual({ ok: true, prix_centimes: 3500, port_centimes: 800 });
    regler('oracle_prix_centimes', 3950);
    regler('oracle_port_centimes', 910);
    expect(await lirePrix()).toEqual({ ok: true, prix_centimes: 3950, port_centimes: 910 });
    expect((await envoyer('/v1/oracle/commande', commande())).corps).toMatchObject({ montant_centimes: 3950, port_centimes: 910 });
  });

  it('le port ne dépasse jamais le prix', async () => {
    regler('oracle_prix_centimes', 500);
    expect(await lirePrix()).toEqual({ ok: true, prix_centimes: 500, port_centimes: 500 });
  });

  it('sans prix réglé, ou la porte coupée : ferme, jamais un prix de secours', async () => {
    regler('porte_publique_ouverte', 0);
    expect(await lirePrix()).toMatchObject({ ok: false, motif: 'ferme' });
    regler('porte_publique_ouverte', 1);
    expect(await lirePrix()).toMatchObject({ ok: true });
    base.query("DELETE FROM reglages WHERE cle = 'oracle_prix_centimes'");
    expect(await lirePrix()).toMatchObject({ ok: false, motif: 'ferme' });
  });
});

describe('commander — POST /v1/oracle/commande', () => {
  it('le montant vient des réglages ; le paiement se crée chez Stancer, l’adresse e-mail détournée', async () => {
    const r = await envoyer('/v1/oracle/commande', commande({ quantite: 2 }));
    expect(r.corps).toMatchObject({ ok: true, montant_centimes: 7000, port_centimes: 1600, paiement: 'pret' });
    expect(r.corps.url_paiement).toMatch(/^https:\/\/payment\.stancer\.com\/payment_intents\/pi_/);
    expect(appels.find((a) => a.url.endsWith('/v2/customers/'))!.corps).toMatchObject({ name: 'Camille Exemple', email: 'florent@example.org' });
    const creation = appels.find((a) => a.url.endsWith('/v2/payment_intents/'))!;
    expect(creation.corps).toMatchObject({ amount: 7000, currency: 'eur', methods_allowed: ['card'] });
    expect(creation.corps.return_url).toBe(`${PAGE}?retour=stancer#${r.corps.commande}`);
    expect(lue()).toMatchObject({ statut: 'en_attente', quantite: 2, prix_centimes: 3500, port_centimes: 800, montant_centimes: 7000, test: 1, essais: 1 });
  });

  it('le prix se change dans les réglages, jamais depuis la page', async () => {
    base.query("UPDATE reglages SET valeur = 3900 WHERE cle = 'oracle_prix_centimes'");
    expect((await envoyer('/v1/oracle/commande', commande())).corps.montant_centimes).toBe(3900);
    expect((await envoyer('/v1/oracle/commande', { ...commande(), montant_centimes: 1 })).corps).toMatchObject({ ok: false, motif: 'invalide' });
    // Le téléphone est obligatoire (Florent, 26/12/2026).
    expect((await envoyer('/v1/oracle/commande', { ...commande(), telephone: undefined })).corps).toMatchObject({ ok: false, motif: 'invalide' });
    expect((await envoyer('/v1/oracle/commande', { ...commande(), telephone: null })).corps).toMatchObject({ ok: false, motif: 'invalide' });
  });

  it('la même clé rend la même commande et le même paiement', async () => {
    const envoi = commande();
    const a = await envoyer('/v1/oracle/commande', envoi);
    const b = await envoyer('/v1/oracle/commande', envoi);
    expect(b.corps).toEqual(a.corps);
    // Le paiement manqué : la même clé en crée un nouveau, la commande reste la même.
    Object.assign(stancer.get(lue().stancer_paiement_id)!, { status: 'refused' });
    const c = await envoyer('/v1/oracle/commande', envoi);
    expect(c.corps.commande).toBe(a.corps.commande);
    expect(c.corps.url_paiement).not.toBe(a.corps.url_paiement);
    expect(lue().essais).toBe(2);
    expect(base.query('SELECT COUNT(*) AS n FROM achats')[0].n).toBe(1);
    expect(appels.filter((x) => x.url.endsWith('/v2/payment_intents/'))).toHaveLength(2);
  });

  it('en attente, sans page de retour ou sans clé Stancer : « ferme », la commande gardée, rien de cassé', async () => {
    delete env.PAGE_ORACLE;
    expect((await envoyer('/v1/oracle/commande', commande())).corps).toEqual({ ok: false, motif: 'ferme' });
    env.PAGE_ORACLE = PAGE;
    delete env.STANCER_CLE;
    expect((await envoyer('/v1/oracle/commande', commande())).corps).toEqual({ ok: false, motif: 'ferme' });
    expect(appels.filter((x) => x.url.includes('stancer'))).toHaveLength(0);
  });

  it('la porte fermée, le champ piège, la borne du jour', async () => {
    expect((await envoyer('/v1/oracle/commande', { ...commande(), site_web: 'http://x' })).corps).toMatchObject({ ok: false, motif: 'invalide' });
    base.query("UPDATE reglages SET valeur = 0 WHERE cle = 'porte_publique_ouverte'");
    expect((await envoyer('/v1/oracle/commande', commande())).corps).toEqual({ ok: false, motif: 'ferme' });
    base.query("UPDATE reglages SET valeur = 1 WHERE cle = 'porte_publique_ouverte'");
    for (let i = 0; i < COMMANDES_MAX_JOUR; i += 1) {
      base.query(`INSERT INTO achats (id, cle, reference, prenom, nom, email, adresse, code_postal, ville, prix_centimes, port_centimes,
        montant_centimes, created_at, updated_at) VALUES ('b${i}', 'cle-borne-${String(i).padStart(8, '0')}', 'ref-borne-${String(i).padStart(8, '0')}',
        'A', 'B', 'a@example.org', 'x', '1', 'y', 3500, 800, 3500, ${MAINTENANT - MINUTE}, 0)`);
    }
    expect((await envoyer('/v1/oracle/commande', commande())).corps).toEqual({ ok: false, motif: 'trop_de_demandes' });
    expect(CREATIONS_MAX).toBeGreaterThan(1);
  });
});

describe('payée — POST /v1/oracle/etat, et le passage', () => {
  it('au retour, gestion relit Stancer : payée, la confirmation, l’alerte et la facture s’inscrivent une fois', async () => {
    const r = await envoyer('/v1/oracle/commande', commande());
    expect((await envoyer('/v1/oracle/etat', { commande: r.corps.commande })).corps).toEqual({ ok: true, paiement: 'en_cours', montant_centimes: 3500 });
    payer(lue().stancer_paiement_id);
    expect((await envoyer('/v1/oracle/etat', { commande: r.corps.commande })).corps).toEqual({ ok: true, paiement: 'recu', montant_centimes: 3500 });
    expect((await envoyer('/v1/oracle/etat', { commande: r.corps.commande })).corps.paiement).toBe('recu');
    expect(lue()).toMatchObject({ statut: 'payee', payee_le: MAINTENANT });
    expect(base.query('SELECT sorte, modele_cle, objet_type FROM ordres ORDER BY sorte')).toEqual([
      { sorte: 'contact.brevo', modele_cle: null, objet_type: 'client' },
      { sorte: 'facture.qonto.creer', modele_cle: null, objet_type: 'commande_oracle' },
      { sorte: 'message.email', modele_cle: 'oracle_confirmation', objet_type: 'commande_oracle' },
      { sorte: 'notification.florent', modele_cle: null, objet_type: 'commande_oracle' },
    ]);
    // Une commande payée, renvoyée avec la même clé : la page le dit, rien ne se recrée.
    expect((await envoyer('/v1/oracle/commande', { ...commande(), cle: lue().cle })).corps.paiement).toBe('recu');
  });

  it('payée au retour : l’acheteur est confié à Brevo aussitôt, sans attendre le passage (24/12/2026)', async () => {
    env.BREVO_CLE = 'cle-brevo-essai';
    executer(base, "UPDATE reglages SET valeur = 5 WHERE cle = 'newsletter_liste_brevo'");
    await envoyer('/v1/oracle/commande', commande());
    const versBrevo = () => appels.filter((a) => a.url === 'https://api.brevo.com/v3/contacts');
    expect(versBrevo()).toHaveLength(0);
    payer(lue().stancer_paiement_id);
    await envoyer('/v1/oracle/etat', { commande: lue().reference });
    expect(versBrevo().length).toBeGreaterThan(0);
    expect(versBrevo()[0].corps).toMatchObject({ email: lue().email, listIds: [5] });
  });

  it('un montant qui ne correspond pas n’est pas un paiement : Florent regarde', async () => {
    await envoyer('/v1/oracle/commande', commande());
    payer(lue().stancer_paiement_id, 100);
    expect((await envoyer('/v1/oracle/etat', { commande: lue().reference })).corps.paiement).toBe('en_cours');
    expect(lue().statut).toBe('en_attente');
    expect(base.query("SELECT sorte, objet_type FROM alertes")).toEqual([{ sorte: 'paiement_ecart', objet_type: 'commande_oracle' }]);
  });

  it('une référence inconnue : lien_invalide', async () => {
    expect((await envoyer('/v1/oracle/etat', { commande: 'inconnue-0000000000' })).corps).toEqual({ ok: false, motif: 'lien_invalide' });
  });

  it('le filet : la personne a payé puis fermé l’onglet — le passage relit', async () => {
    await envoyer('/v1/oracle/commande', commande());
    payer(lue().stancer_paiement_id);
    expect(await relancerLesCommandes(env, MAINTENANT + MINUTE)).toBe(0);
    expect(await relancerLesCommandes(env, MAINTENANT + 3 * MINUTE)).toBe(1);
    expect(lue().statut).toBe('payee');
  });

  it('annulée dans gestion pendant le paiement : débitée, elle redevient payée, et l’alerte le dit (25/12/2026)', async () => {
    await envoyer('/v1/oracle/commande', commande());
    expect((await console_('POST', `/api/oracle/${lue().id}/annuler`)).status).toBe(200);
    // Pas encore payée : le passage la relit, elle reste annulée.
    await relancerLesCommandes(env, MAINTENANT + 3 * MINUTE);
    expect(lue().statut).toBe('annulee');
    payer(lue().stancer_paiement_id);
    expect((await envoyer('/v1/oracle/etat', { commande: lue().reference })).corps.paiement).toBe('recu');
    expect(lue()).toMatchObject({ statut: 'payee', annulee_le: MAINTENANT });
    expect(base.query("SELECT sorte FROM ordres WHERE objet_type = 'commande_oracle' ORDER BY sorte").map((o: any) => o.sorte))
      .toEqual(['facture.qonto.creer', 'message.email', 'notification.florent']);
    const a = await composerCommande(base as unknown as D1Database, lue().id, { recette: true, origine: 'https://gestion.test' });
    expect(a!.titre).toContain('payée après son annulation');
    expect(a!.texte).toContain('Vous aviez annulé cette commande');
  });

  it('annulée, l’onglet fermé après le paiement : le passage la retrouve', async () => {
    await envoyer('/v1/oracle/commande', commande());
    await console_('POST', `/api/oracle/${lue().id}/annuler`);
    payer(lue().stancer_paiement_id);
    await relancerLesCommandes(env, MAINTENANT + 3 * MINUTE);
    expect(lue().statut).toBe('payee');
  });
});

describe('ce qui suit le paiement', () => {
  const payee = async () => {
    await envoyer('/v1/oracle/commande', commande({ quantite: 2 }));
    payer(lue().stancer_paiement_id);
    await envoyer('/v1/oracle/etat', { commande: lue().reference });
    return lue();
  };

  it('la confirmation : prénom, montant, quantité, adresse de livraison', async () => {
    const c = await payee();
    expect(await messageDeCommande(base as unknown as D1Database, c.id)).toEqual({
      destinataire: { prenom: 'Camille', nom: 'Exemple', email: 'camille@example.org', telephone: '06 00 00 00 00' },
      valeurs: { prenom: 'Camille', montant: '70 €', quantite: '2', commande: 'Oracle de mes ressources, 2 exemplaires', adresse_livraison: '1 rue de l’Exemple\nBâtiment B\n33000 Bordeaux' },
    });
    expect(adresseDeLivraison({ adresse: 'a', complement: null, code_postal: '1000', ville: 'Bruxelles', pays: 'BE' })).toBe('a\n1000 Bruxelles (BE)');
  });

  it('l’alerte à Florent : qui, combien, où l’envoyer', async () => {
    const c = await payee();
    const a = await composerCommande(base as unknown as D1Database, c.id, { recette: true, origine: 'https://gestion.test' });
    expect(a!.titre).toContain('Commande de l’Oracle');
    expect(a!.texte).toBe('Camille Exemple a commandé 2 exemplaires de l’Oracle et payé 70 €.');
    expect(a!.lien).toBe(`https://gestion.test/#oracle/${c.id}`);
  });

  it('la facture brouillon : deux lignes, TVA 5,5 %, comme avant', async () => {
    const c = await payee();
    expect(await facturerLesSeancesPassees(env, MAINTENANT + MINUTE)).toBe(1);
    const facture = appels.find((a) => a.url.endsWith('/v2/client_invoices'))!.corps;
    expect(facture.items).toEqual([
      { title: 'Livre "L\'Oracle de mes ressources"', quantity: '2', unit_price: { value: '25.59', currency: 'EUR' }, vat_rate: '0.055' },
      { title: 'Livraison Colissimo', quantity: '1', unit_price: { value: '15.17', currency: 'EUR' }, vat_rate: '0.055' },
    ]);
    expect(base.query('SELECT facture_qonto_id, facture_qonto_numero FROM achats WHERE id = ?', c.id)[0])
      .toEqual({ facture_qonto_id: 'qi-oracle', facture_qonto_numero: 'F-2027-010' });
    expect(base.query("SELECT etat FROM ordres WHERE sorte = 'facture.qonto.creer'")[0].etat).toBe('fait');
  });

  it('l’acheteur devient une fiche, l’adresse de facturation y va ; une fiche connue est retrouvée', async () => {
    const c = await payee();
    const fiche: any = base.query('SELECT * FROM clients')[0];
    expect(c.client_id).toBe(fiche.id);
    expect(fiche).toMatchObject({ prenom: 'Camille', nom: 'Exemple', email: 'camille@example.org', origine: 'oracle',
      adresse: '1 rue de l’Exemple, Bâtiment B', code_postal: '33000', ville: 'Bordeaux' });
    // Un second achat de la même personne : la même fiche, et un seul contact Brevo.
    await envoyer('/v1/oracle/commande', commande());
    const deux: any = base.query("SELECT * FROM achats WHERE statut = 'en_attente'")[0];
    payer(deux.stancer_paiement_id);
    await envoyer('/v1/oracle/etat', { commande: deux.reference });
    expect(base.query('SELECT client_id FROM achats WHERE id = ?', deux.id)[0].client_id).toBe(fiche.id);
    expect(base.query('SELECT COUNT(*) AS n FROM clients')[0].n).toBe(1);
    expect(base.query("SELECT COUNT(*) AS n FROM ordres WHERE sorte = 'contact.brevo'")[0].n).toBe(1);
  });

  it('la civilité de la commande va à la fiche créée, et complète une fiche connue qui n’en a pas (20/12/2026)', async () => {
    await envoyer('/v1/oracle/commande', commande({ civilite: 'Mme' }));
    expect(lue().civilite).toBe('Mme');
    payer(lue().stancer_paiement_id);
    await envoyer('/v1/oracle/etat', { commande: lue().reference });
    expect(base.query('SELECT civilite FROM clients')[0].civilite).toBe('Mme');
    // Une fiche connue sans civilité : la commande suivante la complète ; une civilité posée ne change pas.
    base.query("UPDATE clients SET civilite = NULL");
    await envoyer('/v1/oracle/commande', commande({ civilite: 'M.' }));
    const deux: any = base.query("SELECT * FROM achats WHERE statut = 'en_attente'")[0];
    payer(deux.stancer_paiement_id);
    await envoyer('/v1/oracle/etat', { commande: deux.reference });
    expect(base.query('SELECT civilite FROM clients')[0].civilite).toBe('M.');
    // « Autre » n'est pas une civilité envoyée : la page ne l'envoie pas, gestion la refuse.
    const avant = base.query('SELECT COUNT(*) AS n FROM achats')[0].n;
    expect((await envoyer('/v1/oracle/commande', commande({ civilite: 'Autre' }))).corps?.ok).toBe(false);
    expect(base.query('SELECT COUNT(*) AS n FROM achats')[0].n).toBe(avant);
  });

  it('une adresse de facturation différente : la facture la porte, au nom donné', async () => {
    await envoyer('/v1/oracle/commande', commande({
      facturation: { nom: 'Atelier Exemple', adresse: '8 avenue des Tilleuls', code_postal: '75011', ville: 'Paris', pays: 'FR' },
    }));
    payer(lue().stancer_paiement_id);
    await envoyer('/v1/oracle/etat', { commande: lue().reference });
    expect(await facturerLesSeancesPassees(env, MAINTENANT + MINUTE)).toBe(1);
    const client = appels.find((a) => a.url.endsWith('/v2/clients') && a.methode === 'POST')!.corps;
    // Lot 4 : un particulier — Qonto refuse la facture d'une entreprise sans SIREN (refus_10).
    expect(client).toMatchObject({ kind: 'individual', first_name: 'Atelier', last_name: 'EXEMPLE',
      billing_address: { street_address: '8 avenue des Tilleuls', zip_code: '75011', city: 'Paris', country_code: 'FR' } });
    const r = await (await console_('GET', `/api/oracle/${lue().id}`)).json() as any;
    expect(r.facturation).toEqual(['Atelier Exemple', '8 avenue des Tilleuls', '75011 Paris']);
    expect(r.livraison).toEqual(['Camille Exemple', '1 rue de l’Exemple', 'Bâtiment B', '33000 Bordeaux']);
  });

  it('une adresse de facturation différente, sans autre nom : un client Qonto à part, au nom de l’acheteur ; le sien ne bouge pas', async () => {
    await envoyer('/v1/oracle/commande', commande({
      facturation: { nom: null, adresse: '8 avenue des Tilleuls', code_postal: '75011', ville: 'Paris', pays: 'FR' },
    }));
    payer(lue().stancer_paiement_id);
    await envoyer('/v1/oracle/etat', { commande: lue().reference });
    base.query("UPDATE clients SET qonto_client_id = 'qc-connu'");
    expect(await facturerLesSeancesPassees(env, MAINTENANT + MINUTE)).toBe(1);
    const versClients = appels.filter((a) => a.url.includes('/v2/clients'));
    expect(versClients.map((a) => a.methode)).toEqual(['POST']);
    expect(versClients[0]!.corps).toMatchObject({ first_name: 'Camille',
      billing_address: { street_address: '8 avenue des Tilleuls', zip_code: '75011', city: 'Paris' } });
    expect(base.query('SELECT qonto_client_id FROM clients')[0].qonto_client_id).toBe('qc-connu');
  });

  it('une facture d’une seule ligne reste celle d’une séance', () => {
    expect(corpsFacture({ clientId: 'c', iban: 'i', jour: '2027-01-01', prestation: '2027-01-01', ttcCentimes: 9000 }).items).toHaveLength(1);
  });
});

describe('l’écran — /api/oracle', () => {
  const payerUne = async (champs: Record<string, unknown> = {}) => {
    await envoyer('/v1/oracle/commande', commande(champs));
    const c: any = base.query("SELECT id, reference, stancer_paiement_id FROM achats WHERE statut = 'en_attente' ORDER BY created_at DESC")[0];
    payer(c.stancer_paiement_id);
    await envoyer('/v1/oracle/etat', { commande: c.reference });
    return c.id as string;
  };

  it('la liste, « Marquer expédiée », annuler une commande jamais payée', async () => {
    await envoyer('/v1/oracle/commande', commande());
    const id = lue().id;
    let r = await liste();
    expect(r.page).toBe('pret');
    // Rien à expédier : l'onglet par défaut est « Toutes ».
    expect(r.onglet).toBe('toutes');
    expect(r.commandes).toMatchObject([{ id, statut: 'en_attente', montantCentimes: 3500, quantite: 1, test: true, ville: 'Bordeaux' }]);
    expect((await console_('POST', `/api/oracle/${id}/expediee`)).status).toBe(409);
    expect((await console_('POST', `/api/oracle/${id}/annuler`)).status).toBe(200);
    expect(lue().statut).toBe('annulee');

    await envoyer('/v1/oracle/commande', commande());
    const autre: any = base.query("SELECT id, stancer_paiement_id FROM achats WHERE statut = 'en_attente'")[0];
    payer(autre.stancer_paiement_id);
    await relancerLesCommandes(env, MAINTENANT + 3 * MINUTE);
    r = await liste();
    expect(r.onglet).toBe('a_expedier');
    expect(r.comptes).toEqual({ aExpedier: 1, expediees: 0, toutes: 2 });
    expect(r.commandes.map((c: any) => c.id)).toEqual([autre.id]);
    expect(r.commandes[0].ficheCreee).toBe(true);
    expect((await (await console_('GET', '/api/oracle')).json() as any).comptes.aExpedier).toBe(1);
    expect((await console_('POST', `/api/oracle/${autre.id}/expediee`)).status).toBe(200);
    expect((await console_('POST', `/api/oracle/${autre.id}/expediee`)).status).toBe(200);
    expect(base.query('SELECT statut, expediee_le FROM achats WHERE id = ?', autre.id)[0]).toMatchObject({ statut: 'expediee' });
    r = await liste({ onglet: 'toutes' });
    expect(r.commandes.map((c: any) => c.statut).sort()).toEqual(['annulee', 'expediee']);
  });

  it('expédiée par erreur : remise « à expédier », sans e-mail, le numéro de suivi gardé, le journal note les deux gestes', async () => {
    const id = await payerUne();
    const ordres = () => base.query("SELECT COUNT(*) AS n FROM ordres WHERE sorte IN ('message.email', 'message.sms')")[0].n;
    const avant = ordres();
    vi.setSystemTime(MAINTENANT + 10 * MINUTE);
    expect((await console_('POST', `/api/oracle/${id}/expediee`, { numeroSuivi: '6A123456789' })).status).toBe(200);
    expect((await liste({ onglet: 'expediees' })).commandes.map((c: any) => c.id)).toEqual([id]);
    vi.setSystemTime(MAINTENANT + 20 * MINUTE);
    expect((await console_('POST', `/api/oracle/${id}/a-expedier`)).status).toBe(200);
    expect((await console_('POST', `/api/oracle/${id}/a-expedier`)).status).toBe(409);
    const r = await liste();
    expect(r.onglet).toBe('a_expedier');
    expect(r.commandes.map((c: any) => c.id)).toEqual([id]);
    expect(ordres()).toBe(avant);
    const d = await (await console_('GET', `/api/oracle/${id}`)).json() as any;
    expect(d).toMatchObject({ statut: 'payee', numeroSuivi: '6A123456789', expedieeLe: null });
    expect(d.journal).toEqual([
      { geste: 'expediee', numeroSuivi: '6A123456789', le: MAINTENANT + 10 * MINUTE },
      { geste: 'remise_a_expedier', numeroSuivi: null, le: MAINTENANT + 20 * MINUTE },
    ]);
    expect(d.fiche).toMatchObject({ creeeParLaCommande: true, seances: 0 });
    expect(d.facture).toBeNull();
    expect((await console_('GET', '/api/oracle/inconnue')).status).toBe(404);
  });

  it('plus de cinquante commandes : par lots de cinquante ; la recherche trouve la ville ; le tri', async () => {
    const t = MAINTENANT - 30 * 24 * 60 * MINUTE;
    base.query(`INSERT INTO achats (id, cle, reference, statut, prenom, nom, email, adresse, code_postal, ville, pays,
      quantite, prix_centimes, port_centimes, montant_centimes, payee_le, expediee_le, created_at, updated_at) VALUES ${
  Array.from({ length: 60 }, (_, i) => `('a${i}', 'k${i}', 'r${i}', 'expediee', 'P${i}', 'N', 'p${i}@example.org', '1 rue', '69002',
      '${i % 10 === 0 ? 'Lyon' : 'Toulouse'}', 'FR', ${1 + (i % 3)}, 3500, 800, ${3500 * (1 + (i % 3))}, ${t + i}, ${t + i}, ${t + i}, ${t + i})`).join(', ')}`);
    let r = await liste();
    expect(r.onglet).toBe('toutes');
    expect(r.total).toBe(60);
    expect(r.commandes).toHaveLength(50);
    expect(r.suite).toBe(true);
    expect(r.commandes[0].id).toBe('a59');
    const suite = await liste({ onglet: 'toutes', page: 1 });
    expect(suite.commandes).toHaveLength(10);
    expect(suite.suite).toBe(false);
    r = await liste({ q: 'lyon' });
    expect(r.total).toBe(6);
    expect(r.commandes.every((c: any) => c.ville === 'Lyon')).toBe(true);
    // Un « % » se cherche tel quel.
    expect((await liste({ q: '%' })).total).toBe(0);
    r = await liste({ tri: 'montant', sens: 'asc' });
    expect(r.commandes[0].montantCentimes).toBe(3500);
    expect(r.chiffres.commandesPayees).toBe(60);
  });

  it('la fiche montre ses commandes payées ; le prix changé ne touche pas une commande passée', async () => {
    const id = await payerUne({ quantite: 2 });
    base.query("UPDATE reglages SET valeur = 4000 WHERE cle = 'oracle_prix_centimes'");
    const d = await (await console_('GET', `/api/oracle/${id}`)).json() as any;
    expect(d).toMatchObject({ prixCentimes: 3500, montantCentimes: 7000, quantite: 2 });
    const fiche = await (await console_('GET', `/api/clients/${d.fiche.id}`)).json() as any;
    expect(fiche.origine).toBe('oracle');
    expect(fiche.commandesOracle).toMatchObject([{ id, statut: 'payee', quantite: 2, ville: 'Bordeaux', montantCentimes: 7000,
      livraison: { adresse: '1 rue de l’Exemple', complement: 'Bâtiment B', codePostal: '33000', ville: 'Bordeaux', pays: 'FR' } }]);
  });
});
