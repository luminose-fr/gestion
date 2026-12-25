/**
 * La facture brouillon d'une séance dans Qonto (décision du 29/11/2026) —
 * identités fictives, Qonto simulé par un `fetch` stubé.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import {
  MESSAGE_DEJA_FACTUREE, MESSAGE_NON_FACTURABLE, MESSAGE_SANS_FICHE, MESSAGE_SANS_MONTANT, PRISE_EXPIREE_MS,
} from '../src/clients/factures';
import {
  MESSAGE_ADRESSE_MANQUANTE, MESSAGE_BAC_A_SABLE_ABSENT, MESSAGE_CLE_QONTO_ABSENTE, MESSAGE_CLE_QONTO_REFUSEE,
  QONTO_BAC_A_SABLE, QONTO_PRODUCTION, IBAN_BAC_A_SABLE, codePays, ibanValide, corpsClient, horsTaxe,
} from '../src/qonto';
import { makeEnv, type TestD1 } from './helpers/d1';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { facturerLesSeancesPassees } from '../src/clients/stancer';
import { composerEchec } from '../src/clients/notifications';
import { ajouterClient, TYPES, MINUTE } from './helpers/clients';

type EnvTest = ReturnType<typeof makeEnv> & Record<string, unknown>;

let env: EnvTest;
let base: TestD1;
let appels: { url: string; methode: string; entetes: Record<string, string>; corps: any }[];
let reponses: Record<string, (corps: any) => Response>;

const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status, headers: { 'content-type': 'application/json' } });

const appeler = async (methode: string, chemin: string, e: EnvTest = env) =>
  app.fetch(new Request(`https://api.test${chemin}`, {
    method: methode, headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(e as any, true) },
  }), e as any);

/** Une séance du lundi 11 janvier 2027 à 9 h 30, Paris. */
const DEBUT = Date.UTC(2027, 0, 11, 8, 30);
const seance = (id: string, champs: Record<string, unknown> = {}) => {
  const s = { client_id: 'client-a', statut: 'realisee', etat_paiement: 'payee', montant_centimes: 9000, ...champs };
  return base.prepare(`INSERT INTO seances (id, client_id, type_seance_id, debut, duree_min, occupe_jusqua, statut,
    etat_paiement, montant_centimes, origine, created_at, updated_at) VALUES (?, ?, ?, ?, 90, ?, ?, ?, ?, 'console', 0, 0)`)
    .bind(id, s.client_id, TYPES.seance, DEBUT, DEBUT + 90 * MINUTE, s.statut, s.etat_paiement, s.montant_centimes).run();
};
const ligne = (id: string) => base.query('SELECT facture_qonto_id, facture_qonto_numero, facture_creee_le FROM seances WHERE id = ?', id)[0];

let journaux: ReturnType<typeof vi.spyOn>[];
beforeEach(async () => {
  env = { ...makeEnv({ clients: true }), ENVIRONNEMENT: 'recette', QONTO_CLE: 'luminose-1234:secret-de-test', QONTO_JETON_STAGING: 'jeton-staging' };
  base = env.CLIENTS as unknown as TestD1;
  await ajouterClient(base, 'client-a', 'Émilie', 'Martin', 'emilie.martin@example.org');
  appels = [];
  reponses = {
    'GET /v2/organization': () => json({ organization: { bank_accounts: [{ iban: 'FR76 3000 6000 0112 3456 7890 189', main: true, status: 'active' }] } }),
    'GET /v2/clients': () => json({ clients: [] }),
    'POST /v2/clients': () => json({ client: { id: 'qc-nouveau' } }),
    'POST /v2/client_invoices': () => json({ client_invoice: { id: 'qi-1', number: 'F-2027-001' } }, 201),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const corps = init.body ? JSON.parse(String(init.body)) : null;
    appels.push({ url, methode: init.method ?? 'GET', entetes: init.headers as Record<string, string>, corps });
    const cle = `${init.method ?? 'GET'} ${u.pathname.replace(/^\/v2\/clients\/.+$/, '/v2/clients/:id')}`;
    const r = reponses[cle];
    return r ? r(corps) : json({ errors: [{ code: 'not_found' }] }, 404);
  }));
  journaux = (['error', 'warn', 'log', 'info'] as const).map((n) => vi.spyOn(console, n).mockImplementation(() => {}));
});
afterEach(() => { vi.unstubAllGlobals(); for (const j of journaux) j.mockRestore(); });

describe('la facture brouillon d’une séance', () => {
  it('crée le client et le brouillon dans le bac à sable, et range les identifiants', async () => {
    await seance('s-1');
    const res = await appeler('POST', '/api/seances/s-1/facture');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 's-1', numero: 'F-2027-001', bacASable: true });

    expect(appels.every((a) => a.url.startsWith(QONTO_BAC_A_SABLE))).toBe(true);
    expect(appels.every((a) => a.entetes['X-Qonto-Staging-Token'] === 'jeton-staging' && a.entetes.Authorization === 'luminose-1234:secret-de-test')).toBe(true);
    expect(appels.find((a) => a.methode === 'GET' && a.url.includes('/v2/clients?'))!.url).toContain('filter[email]=emilie.martin%40example.org');
    expect(appels.find((a) => a.methode === 'POST' && a.url.endsWith('/v2/clients'))!.corps).toEqual({
      kind: 'individual', first_name: 'Émilie', last_name: 'MARTIN', email: 'emilie.martin@example.org', currency: 'EUR', locale: 'FR',
    });
    const facture = appels.find((a) => a.url.endsWith('/v2/client_invoices'))!.corps;
    expect(facture).toMatchObject({
      client_id: 'qc-nouveau', status: 'draft', currency: 'EUR', payment_methods: { iban: 'FR7630006000011234567890189' },
      performance_start_date: '2027-01-11', performance_end_date: '2027-01-11',
      items: [{ title: 'Séance de thérapie', description: 'Hypnothérapie, méditation, breathwork holotropique',
        quantity: '1', unit_price: { value: '75.00', currency: 'EUR' }, vat_rate: '0.2' }],
    });
    expect(facture.issue_date).toBe(facture.due_date);

    expect(ligne('s-1')).toMatchObject({ facture_qonto_id: 'qi-1', facture_qonto_numero: 'F-2027-001' });
    expect(base.query("SELECT qonto_client_id FROM clients WHERE id = 'client-a'")[0].qonto_client_id).toBe('qc-nouveau');

    const lue = await (await appeler('GET', '/api/seances/s-1')).json() as any;
    expect(lue.facture).toMatchObject({ etat: 'creee', numero: 'F-2027-001' });
  });

  it('une seule fois : la seconde demande est refusée, sans appel', async () => {
    await seance('s-1');
    expect((await appeler('POST', '/api/seances/s-1/facture')).status).toBe(200);
    const n = appels.length;
    const res = await appeler('POST', '/api/seances/s-1/facture');
    expect(res.status).toBe(409);
    expect((await res.json() as any).error).toBe(MESSAGE_DEJA_FACTUREE);
    expect(appels.length).toBe(n);
  });

  it('une facture reprise de Notion sur le paiement compte comme déjà faite', async () => {
    await seance('s-1');
    await base.prepare(`INSERT INTO paiements (id, seance_id, prestataire, reference, montant_centimes, statut, facture_qonto_id, created_at, updated_at)
      VALUES ('p-1', 's-1', 'stancer', 'pi_1', 9000, 'reussi', 'qi-ancienne', 0, 0)`).run();
    expect((await appeler('POST', '/api/seances/s-1/facture')).status).toBe(409);
    expect(appels).toHaveLength(0);
    expect(((await (await appeler('GET', '/api/seances/s-1')).json()) as any).facture.etat).toBe('creee');
  });

  it('un client Qonto retrouvé sans adresse reçoit celle de la fiche avant la facture ; une adresse connue de Qonto ne bouge pas', async () => {
    await base.prepare("UPDATE clients SET adresse = '1 rue des Lilas', code_postal = '75011', ville = 'Paris', pays = 'FR' WHERE id = 'client-a'").run();
    reponses['GET /v2/clients'] = () => json({ clients: [{ id: 'qc-ancien', billing_address: null }] });
    reponses['PATCH /v2/clients/:id'] = () => json({ client: { id: 'qc-ancien' } });
    await seance('s-1');
    expect((await appeler('POST', '/api/seances/s-1/facture')).status).toBe(200);
    const patch = appels.findIndex((a) => a.methode === 'PATCH');
    expect(appels[patch].url).toContain('/v2/clients/qc-ancien');
    expect(appels[patch].corps).toEqual({ billing_address: { street_address: '1 rue des Lilas', zip_code: '75011', city: 'Paris', country_code: 'FR' } });
    expect(patch).toBeLessThan(appels.findIndex((a) => a.url.endsWith('/v2/client_invoices')));

    appels = [];
    reponses['GET /v2/clients'] = () => json({ clients: [{ id: 'qc-ancien', billing_address: { street_address: '9 rue Autre', zip_code: '31000', city: 'Toulouse' } }] });
    await seance('s-2');
    await base.prepare("UPDATE clients SET qonto_client_id = NULL WHERE id = 'client-a'").run();
    expect((await appeler('POST', '/api/seances/s-2/facture')).status).toBe(200);
    expect(appels.some((a) => a.methode === 'PATCH')).toBe(false);
  });

  it('un client Qonto sans adresse, une fiche sans adresse : rien à transmettre', async () => {
    reponses['GET /v2/clients'] = () => json({ clients: [{ id: 'qc-ancien' }] });
    await seance('s-1');
    expect((await appeler('POST', '/api/seances/s-1/facture')).status).toBe(200);
    expect(appels.some((a) => a.methode === 'PATCH')).toBe(false);
  });

  it('reprend le client Qonto que la fiche connaît, s’il existe encore', async () => {
    await base.prepare("UPDATE clients SET qonto_client_id = 'qc-connu' WHERE id = 'client-a'").run();
    reponses['GET /v2/clients/:id'] = () => json({ client: { id: 'qc-connu' } });
    await seance('s-1');
    expect((await appeler('POST', '/api/seances/s-1/facture')).status).toBe(200);
    expect(appels.some((a) => a.methode === 'POST' && a.url.endsWith('/v2/clients'))).toBe(false);
    expect(appels.find((a) => a.url.endsWith('/v2/client_invoices'))!.corps.client_id).toBe('qc-connu');
  });

  it('en production, le vrai compte, sans jeton de bac à sable, et l’IBAN des Coordonnées s’il est l’un des comptes', async () => {
    const e = { ...env, ENVIRONNEMENT: 'production', QONTO_JETON_STAGING: undefined };
    await base.prepare(`INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
      VALUES ('mp', 'mise_en_page', 'email', 'commun', 50, NULL, '{"iban":"DE89 3704 0044 0532 0130 00"}', 1, 1)`).run();
    reponses['GET /v2/organization'] = () => json({ organization: { bank_accounts: [
      { iban: 'FR7630006000011234567890189', main: true, status: 'active' }, { iban: 'DE89370400440532013000', main: false, status: 'active' }] } });
    await seance('s-1');
    const res = await appeler('POST', '/api/seances/s-1/facture', e);
    expect(res.status).toBe(200);
    expect((await res.json() as any).bacASable).toBe(false);
    expect(appels.every((a) => a.url.startsWith(QONTO_PRODUCTION) && !('X-Qonto-Staging-Token' in a.entetes))).toBe(true);
    expect(appels.find((a) => a.url.endsWith('/v2/client_invoices'))!.corps.payment_methods.iban).toBe('DE89370400440532013000');
  });

  it.each([
    ['sans clé', { QONTO_CLE: undefined }, MESSAGE_CLE_QONTO_ABSENTE],
    ['hors production sans jeton de bac à sable', { QONTO_JETON_STAGING: undefined }, MESSAGE_BAC_A_SABLE_ABSENT],
  ])('%s : un refus qui dit quoi poser, rien d’appelé ni de pris', async (_, changement, message) => {
    await seance('s-1');
    const res = await appeler('POST', '/api/seances/s-1/facture', { ...env, ...changement });
    expect(res.status).toBe(400);
    expect((await res.json() as any).error).toBe(message);
    expect(appels).toHaveLength(0);
    expect(ligne('s-1').facture_qonto_id).toBeNull();
  });

  it('la clé posée dans Réglages l’emporte sur la variable', async () => {
    await (env.DB as unknown as TestD1).prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('provider_key:qonto', 'posee:dans-reglages', 0)").run();
    await seance('s-1');
    await appeler('POST', '/api/seances/s-1/facture');
    expect(appels[0].entetes.Authorization).toBe('posee:dans-reglages');
  });

  it('une clé refusée par Qonto : un refus, la séance redevient libre, rien au journal', async () => {
    reponses['GET /v2/organization'] = () => json({ errors: [{ code: 'unauthorized' }] }, 401);
    await seance('s-1');
    const res = await appeler('POST', '/api/seances/s-1/facture');
    expect(res.status).toBe(400);
    expect((await res.json() as any).error).toBe(MESSAGE_CLE_QONTO_REFUSEE);
    expect(ligne('s-1').facture_qonto_id).toBeNull();
    expect(journaux.flatMap((j) => j.mock.calls)).toHaveLength(0);
  });

  it('une panne de Qonto : 500, la séance redevient libre, et le journal ne porte aucun nom', async () => {
    reponses['POST /v2/client_invoices'] = () => json({ errors: [] }, 503);
    await seance('s-1');
    expect((await appeler('POST', '/api/seances/s-1/facture')).status).toBe(500);
    expect(ligne('s-1').facture_qonto_id).toBeNull();
    const journal = JSON.stringify(journaux.flatMap((j) => j.mock.calls));
    expect(journal).not.toMatch(/Émilie|Martin|example\.org/);
  });

  it('une prise en plan depuis plus de deux minutes se reprend ; une prise fraîche, non', async () => {
    await seance('s-1');
    await base.prepare("UPDATE seances SET facture_qonto_id = ? WHERE id = 's-1'").bind(`en_cours:${Date.now() - 10_000}`).run();
    expect((await appeler('POST', '/api/seances/s-1/facture')).status).toBe(409);
    expect(((await (await appeler('GET', '/api/seances/s-1')).json()) as any).facture.etat).toBe('en_cours');
    await base.prepare("UPDATE seances SET facture_qonto_id = ? WHERE id = 's-1'").bind(`en_cours:${Date.now() - PRISE_EXPIREE_MS - 1000}`).run();
    expect((await appeler('POST', '/api/seances/s-1/facture')).status).toBe(200);
  });

  it.each([
    ['sans fiche', { client_id: null }, MESSAGE_SANS_FICHE],
    ['offerte', { etat_paiement: 'offerte' }, MESSAGE_NON_FACTURABLE],
    ['sans montant', { montant_centimes: 0 }, MESSAGE_SANS_MONTANT],
  ])('%s : refusée', async (_, champs, message) => {
    await seance('s-1', champs);
    const res = await appeler('POST', '/api/seances/s-1/facture');
    expect(res.status).toBe(409);
    expect((await res.json() as any).error).toBe(message);
    expect(appels).toHaveLength(0);
  });
});

describe('ce que Qonto reçoit', () => {
  it('le hors-taxe au centime : 90 € → 75.00, 80 € → 66.67', () => {
    expect(horsTaxe(9000, '0.2')).toBe('75.00');
    expect(horsTaxe(8000, '0.2')).toBe('66.67');
  });

  it('un IBAN dont la clé est fausse est écarté, et le refus montre ce qui a été lu', async () => {
    expect([ibanValide('FR7630006000011234567890189'), ibanValide('FR7630006000011234567890188'), ibanValide('FR76')]).toEqual([true, false, false]);
    reponses['GET /v2/organization'] = () => json({ organization: { bank_accounts: [{ iban: 'FR7630006000011234567890188', main: true, status: 'active' }] } });
    await seance('s-2');
    const res = await appeler('POST', '/api/seances/s-2/facture', { ...env, ENVIRONNEMENT: 'production', QONTO_JETON_STAGING: undefined });
    expect(res.status).toBe(400);
    expect((await res.json() as any).error).toBe('Qonto n’indique aucun compte dont l’IBAN soit valide (comptes lus : …0188 (principal)).');
    expect(ligne('s-2').facture_qonto_id).toBeNull();
  });

  it('le bac à sable masque ses IBAN : celui de l’exemple de Qonto', async () => {
    reponses['GET /v2/organization'] = () => json({ organization: { bank_accounts: [{ iban: 'FRXX XXXX XXXX', main: true, status: 'active' }] } });
    await seance('s-3');
    expect((await appeler('POST', '/api/seances/s-3/facture')).status).toBe(200);
    expect(appels.find((a) => a.url.endsWith('/v2/client_invoices'))!.corps.payment_methods.iban).toBe(IBAN_BAC_A_SABLE);
  });

  it('sans adresse, Qonto refuse : le refus dit quoi faire, et la séance redevient libre', async () => {
    // Le motif exact reçu du bac à sable le 18/12/2026 (une réservation payée en espèces).
    reponses['POST /v2/client_invoices'] = () => json({ errors: [{ code: 'invalid', detail: '`billing_address` must have a value', source: { pointer: 'attributes/customer/billing_address' } }] }, 422);
    await seance('s-4');
    const res = await appeler('POST', '/api/seances/s-4/facture');
    expect(res.status).toBe(400);
    expect((await res.json() as any).error).toBe(MESSAGE_ADRESSE_MANQUANTE);
    expect(ligne('s-4').facture_qonto_id).toBeNull();
  });

  it('le pays en deux capitales, la France à défaut', () => {
    expect([codePays('FR'), codePays('fr'), codePays('France - BE'), codePays(null), codePays('?'), codePays('')]).toEqual(['FR', 'FR', 'BE', 'FR', 'FR', 'FR']);
  });

  it('une adresse complète part en adresse de facturation, pays en capitales', () => {
    expect(corpsClient({ prenom: 'Léa', nom: '', email: null, adresse: '1 rue des Lilas', codePostal: '75011', ville: 'Paris', pays: 'France - FR' })).toEqual({
      kind: 'individual', first_name: 'Léa', last_name: 'LÉA', currency: 'EUR', locale: 'FR',
      billing_address: { street_address: '1 rue des Lilas', zip_code: '75011', city: 'Paris', country_code: 'FR' },
    });
  });
});

// ─── La facture d'un stage (02/12/2026) ─────────────────────────────────────

describe('la facture brouillon d’un stage', () => {
  /** Un stage de deux jours, les 6 et 7 février 2027, à Toulouse. */
  const D = Date.UTC(2027, 1, 6, 9, 0);
  const F = Date.UTC(2027, 1, 7, 16, 0);
  const inscrite = async (paye: number | null, champs: { client?: string | null; statut?: string } = {}) => {
    await base.prepare(`INSERT INTO evenements (id, nom, type, debut, fin, ville, places_totales, prix_centimes, created_at, updated_at)
      VALUES ('ev-1', 'Week-end de breathwork holotropique', 'respiration-holotropique', ?, ?, 'Toulouse', 12, 32000, 0, 0)`).bind(D, F).run();
    await base.prepare(`INSERT INTO inscriptions (id, evenement_id, client_id, statut, montant_centimes, code_promo, reference, origine, created_at, updated_at)
      VALUES ('i-1', 'ev-1', ?, ?, 27200, 'AMIS15', 'ref-essai-000000001', 'site', 0, 0)`)
      .bind(champs.client === undefined ? 'client-a' : champs.client, champs.statut ?? 'payee').run();
    if (paye !== null) {
      await base.prepare(`INSERT INTO paiements (id, inscription_id, prestataire, reference, montant_centimes, statut, reussi_le, created_at, updated_at)
        VALUES ('p-1', 'i-1', 'stancer', 'pi_essai', ?, 'reussi', 1, 0, 0)`).bind(paye).run();
    }
  };

  it('du montant payé (code promo déduit), au nom du stage et à ses dates ; une seule fois', async () => {
    await inscrite(27200);
    const res = await appeler('POST', '/api/inscriptions/i-1/facture');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 'i-1', numero: 'F-2027-001', bacASable: true });
    const facture = appels.find((a) => a.url.endsWith('/v2/client_invoices'))!.corps;
    expect(facture).toMatchObject({
      status: 'draft', performance_start_date: '2027-02-06', performance_end_date: '2027-02-07',
      items: [{ title: 'Week-end de breathwork holotropique', description: 'Du samedi 6 au dimanche 7 février 2027, Toulouse',
        unit_price: { value: '226.67', currency: 'EUR' }, vat_rate: '0.2' }],
    });
    expect(base.query("SELECT facture_qonto_id, facture_qonto_numero FROM inscriptions WHERE id = 'i-1'")[0])
      .toEqual({ facture_qonto_id: 'qi-1', facture_qonto_numero: 'F-2027-001' });
    const lu = await (await appeler('GET', '/api/evenements/ev-1')).json() as any;
    expect(lu.inscriptions[0]).toMatchObject({ codePromo: 'AMIS15', facture: { numero: 'F-2027-001' } });
    const n = appels.length;
    expect((await appeler('POST', '/api/inscriptions/i-1/facture')).status).toBe(409);
    expect(appels.length).toBe(n);
  });

  it('rien de payé, pas de fiche, ou annulée : un refus, sans appeler Qonto', async () => {
    await inscrite(null);
    const sans = await appeler('POST', '/api/inscriptions/i-1/facture');
    expect(sans.status).toBe(409);
    expect(((await sans.json()) as any).error).toMatch(/Aucun paiement/);
    await base.prepare("UPDATE inscriptions SET client_id = NULL WHERE id = 'i-1'").run();
    expect(((await (await appeler('POST', '/api/inscriptions/i-1/facture')).json()) as any).error).toMatch(/aucune fiche/);
    expect(appels).toEqual([]);
  });
});

/**
 * Lot 4 du 13/12/2026 : les factures que le passage ne livrait pas. Les ordres
 * d'avant le 02/12 (sur le paiement) rejoignent leur inscription ; un refus de
 * Qonto garde sa raison et alerte Florent.
 */
describe('les factures du passage (lot 4)', () => {
  const D = Date.UTC(2027, 1, 6, 9, 0);
  const F = Date.UTC(2027, 1, 7, 16, 0);
  const stage = async () => {
    await ajouterClient(base, 'client-b', 'Ève', 'Dupont', 'eve.dupont@example.org');
    await ajouterClient(base, 'client-c', 'Léo', 'Petit', 'leo.petit@example.org');
    await base.prepare(`INSERT INTO evenements (id, nom, type, debut, fin, ville, places_totales, prix_centimes, created_at, updated_at)
      VALUES ('ev-1', 'Week-end de breathwork holotropique', 'respiration-holotropique', ?, ?, 'Toulouse', 12, 32000, 0, 0)`).bind(D, F).run();
    for (const [i, p, c] of [['i-1', 'p-1', 'client-a'], ['i-2', 'p-2', 'client-b'], ['i-3', 'p-3', 'client-c']]) {
      await base.prepare(`INSERT INTO inscriptions (id, evenement_id, client_id, statut, montant_centimes, reference, origine, created_at, updated_at)
        VALUES (?, 'ev-1', ?, 'payee', 32000, ?, 'site', 0, 0)`).bind(i, c, `ref-${i}`).run();
      await base.prepare(`INSERT INTO paiements (id, inscription_id, prestataire, reference, montant_centimes, statut, reussi_le, created_at, updated_at)
        VALUES (?, ?, 'stancer', ?, 32000, 'reussi', 1, 0, 0)`).bind(p, i, `pi-${p}`).run();
    }
  };
  const ancienOrdre = (id: string, paiement: string) => base.prepare(`
    INSERT INTO ordres (id, sorte, modele_cle, objet_type, objet_id, etat, cle_unicite, prevu_le, created_at, updated_at)
    VALUES (?, 'facture.qonto.creer', NULL, 'paiement', ?, 'prevu', ?, 1, 1, 1)`).bind(id, paiement, `facture:${paiement}`).run();

  it('0027 : un ancien ordre sur le paiement devient celui de son inscription ; jamais de doublon', async () => {
    await stage();
    await ancienOrdre('o-1', 'p-1');
    await ancienOrdre('o-2', 'p-2');
    // L'inscription i-2 a déjà son ordre d'aujourd'hui : l'ancien s'annule.
    await base.prepare(`INSERT INTO ordres (id, sorte, objet_type, objet_id, etat, cle_unicite, prevu_le, created_at, updated_at)
      VALUES ('o-2-neuf', 'facture.qonto.creer', 'inscription', 'i-2', 'prevu', 'facture:inscription:i-2', 1, 1, 1)`).run();
    // Un second paiement pour i-1 (un paiement repris) : un seul ordre pour l'inscription.
    await base.prepare(`INSERT INTO paiements (id, inscription_id, prestataire, reference, montant_centimes, statut, created_at, updated_at)
      VALUES ('p-1b', 'i-1', 'stancer', 'pi-p-1b', 32000, 'echoue', 0, 0)`).run();
    await ancienOrdre('o-3', 'p-1b');
    // Un paiement qui n'est pas d'une inscription : annulé.
    await base.prepare(`INSERT INTO paiements (id, prestataire, reference, montant_centimes, statut, created_at, updated_at)
      VALUES ('p-x', 'stancer', 'pi-p-x', 9000, 'reussi', 0, 0)`).run();
    await ancienOrdre('o-4', 'p-x');
    (base as any).db.exec(readFileSync(join(import.meta.dirname, '..', 'migrations-clients', '0027_factures_anciennes.sql'), 'utf8'));
    expect(base.query(`SELECT id, objet_type, objet_id, cle_unicite, etat, motif FROM ordres WHERE sorte = 'facture.qonto.creer' ORDER BY id`)).toEqual([
      { id: 'o-1', objet_type: 'inscription', objet_id: 'i-1', cle_unicite: 'facture:inscription:i-1', etat: 'prevu', motif: null },
      { id: 'o-2', objet_type: 'paiement', objet_id: 'p-2', cle_unicite: 'facture:p-2', etat: 'annule', motif: 'ancien_ordre' },
      { id: 'o-2-neuf', objet_type: 'inscription', objet_id: 'i-2', cle_unicite: 'facture:inscription:i-2', etat: 'prevu', motif: null },
      { id: 'o-3', objet_type: 'paiement', objet_id: 'p-1b', cle_unicite: 'facture:p-1b', etat: 'annule', motif: 'ancien_ordre' },
      { id: 'o-4', objet_type: 'paiement', objet_id: 'p-x', cle_unicite: 'facture:p-x', etat: 'annule', motif: 'ancien_ordre' },
    ]);
    // Le stage passé, le passage les facture — une fois chacune.
    expect(await facturerLesSeancesPassees(env as any, F + MINUTE)).toBe(2);
    expect(base.query("SELECT etat FROM ordres WHERE id IN ('o-1', 'o-2-neuf')")).toEqual([{ etat: 'fait' }, { etat: 'fait' }]);
    expect(appels.filter((a) => a.url.endsWith('/v2/client_invoices'))).toHaveLength(2);
  });

  it('Qonto refuse : l’ordre en échec garde la raison de Qonto, et Florent reçoit « Une facture n’a pas pu être créée »', async () => {
    await stage();
    await base.prepare(`INSERT INTO ordres (id, sorte, objet_type, objet_id, etat, cle_unicite, prevu_le, created_at, updated_at)
      VALUES ('o-1', 'facture.qonto.creer', 'inscription', 'i-1', 'prevu', 'facture:inscription:i-1', 1, 1, 1)`).run();
    reponses['POST /v2/client_invoices'] = () => json({ errors: [{ code: 'invalid', detail: 'tax_identification_number is missing', source: { pointer: 'client' } }] }, 422);
    expect(await facturerLesSeancesPassees(env as any, F + MINUTE)).toBe(0);
    const o: any = base.query("SELECT etat, motif, resultat FROM ordres WHERE id = 'o-1'")[0];
    expect(o).toMatchObject({ etat: 'echec', motif: 'refus_10' });
    expect(JSON.parse(o.resultat).raison).toBe('Qonto refuse la facture : client : tax_identification_number is missing');
    expect(base.query("SELECT sorte, objet_type, objet_id, etat FROM ordres WHERE cle_unicite = 'echec:o-1'"))
      .toEqual([{ sorte: 'notification.florent', objet_type: 'ordre', objet_id: 'o-1', etat: 'prevu' }]);
    const alerte = await composerEchec(base as unknown as D1Database, 'o-1', { recette: false, origine: 'https://gestion.test' });
    expect(alerte!.titre).toContain('Une facture n’a pas pu être créée');
    expect(alerte!.texteComplet).toContain('tax_identification_number is missing');
    expect(alerte!.texteComplet).toContain('Créer la facture');
    // Une seule fois : un second passage ne rappelle pas Qonto.
    const n = appels.length;
    await facturerLesSeancesPassees(env as any, F + 2 * MINUTE);
    expect(appels.length).toBe(n);
  });

  it('une séance payée puis annulée : aucune facture d’office, l’ordre se clôt ; le bouton facture toujours (25/12/2026)', async () => {
    await seance('s-1', { statut: 'annulee' });
    await seance('s-2');
    for (const id of ['s-1', 's-2']) {
      await base.prepare(`INSERT INTO ordres (id, sorte, objet_type, objet_id, etat, cle_unicite, prevu_le, created_at, updated_at)
        VALUES (?, 'facture.qonto.creer', 'seance', ?, 'prevu', ?, 1, 1, 1)`).bind(`o-${id}`, id, `facture:seance:${id}`).run();
    }
    expect(await facturerLesSeancesPassees(env as any, DEBUT + 91 * MINUTE)).toBe(1);
    expect(base.query('SELECT id, etat, motif FROM ordres WHERE sorte = \'facture.qonto.creer\' ORDER BY id')).toEqual([
      { id: 'o-s-1', etat: 'annule', motif: 'seance_annulee' }, { id: 'o-s-2', etat: 'fait', motif: null },
    ]);
    expect(base.query("SELECT COUNT(*) AS n FROM ordres WHERE sorte = 'notification.florent'")[0]).toEqual({ n: 0 });
    expect((await appeler('POST', '/api/seances/s-1/facture')).status).toBeLessThan(300);
  });
});
