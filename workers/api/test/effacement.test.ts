/**
 * Effacer une personne par la console (règle 8 ; §14.11, S4 ; Annexe C).
 *
 * Le schéma prouve la cascade (clients-schema.test.ts). Ici : ce que la
 * cascade n'atteint pas et que l'effacement cherche — les lignes « à
 * rapprocher » qui portent l'e-mail ou le téléphone de la personne, le
 * questionnaire sans fiche relié à une séance retirée, les commandes, ordres
 * et alertes —, la confirmation par le nom, la trace sans identité, et une
 * autre personne intacte.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv, type TestD1 } from './helpers/d1';
import { ajouterClient, ajouterEvenement, compter, TYPES, LUNDI_9H30 } from './helpers/clients';

let env: ReturnType<typeof makeEnv>;
let base: TestD1;
const appeler = async (methode: string, chemin: string, corps?: unknown) => app.fetch(new Request(`https://api.test${chemin}`, {
  method: methode, headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(env, true) },
  body: corps === undefined ? undefined : JSON.stringify(corps),
}), env as any);

const seance = (id: string, client: string | null, identite: object | null = null) =>
  base.prepare(`INSERT INTO seances (id, client_id, type_seance_id, identite_recue, debut, duree_min, occupe_jusqua, statut, etat_paiement, origine, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 90, ?, 'prevue', 'a_payer', 'console', 0, 0)`)
    .bind(id, client, TYPES.seance, identite ? JSON.stringify(identite) : null, LUNDI_9H30 + id.length * 1e7, LUNDI_9H30 + id.length * 1e7 + 1).run();

beforeEach(async () => {
  env = makeEnv({ clients: true });
  base = env.CLIENTS as unknown as TestD1;
  await ajouterEvenement(base, 'e', 10);
  await ajouterClient(base, 'a', 'Émilie', 'Martin', 'emilie.martin@example.org');
  await base.prepare("UPDATE clients SET telephone = '06 39 98 00 01' WHERE id = 'a'").run();
  await ajouterClient(base, 'b', 'Paul', 'Durand', 'paul@example.org');
  await base.prepare("UPDATE clients SET via_client_id = 'a' WHERE id = 'b'").run();

  await seance('s-a', 'a');
  await seance('s-b', 'b');
  await base.prepare(`INSERT INTO paiements (id, seance_id, prestataire, reference, montant_centimes, statut, created_at, updated_at) VALUES ('p-a', 's-a', 'stancer', 'pi-a', 8000, 'reussi', 0, 0)`).run();
  await base.prepare(`INSERT INTO achats (id, cle, reference, statut, prenom, nom, email, adresse, code_postal, ville, prix_centimes, port_centimes,
    montant_centimes, client_id, created_at, updated_at) VALUES ('achat-a', 'cle-achat-a-0000000', 'ref-achat-a-0000000', 'payee', 'Émilie', 'Martin',
    'emilie.martin@example.org', '1 rue', '33000', 'Bordeaux', 3500, 800, 3500, 'a', 0, 0)`).run();
  // À rapprocher : l'une porte son e-mail (casse différente), l'autre son téléphone en +33, la troisième un homonyme sans coordonnées.
  await seance('s-mail', null, { prenom: 'Émilie', nom: 'Martin', email: ' Emilie.Martin@Example.org ' });
  await seance('s-tel', null, { prenom: 'E.', telephone: '+33 6 39 98 00 01' });
  await seance('s-homonyme', null, { prenom: 'Émilie', nom: 'Martin' });
  await base.prepare(`INSERT INTO inscriptions (id, evenement_id, statut, reference, identite_recue, origine, created_at, updated_at)
    VALUES ('i-mail', 'e', 'confirmee', 'R1', '{"email":"emilie.martin@example.org"}', 'site', 0, 0)`).run();
  // Un questionnaire sans fiche, relié à sa séance ; un autre qui porte son e-mail ; un troisième d'une autre personne.
  await base.prepare(`INSERT INTO questionnaires (id, contexte, seance_id, rattachement, created_at, updated_at) VALUES ('q-lie', 'seance', 's-a', 'a_rapprocher', 0, 0)`).run();
  await base.prepare(`INSERT INTO questionnaires (id, contexte, identite, rattachement, created_at, updated_at) VALUES ('q-mail', 'seance', '{"email":"emilie.martin@example.org"}', 'a_rapprocher', 0, 0)`).run();
  await base.prepare(`INSERT INTO questionnaires (id, contexte, identite, rattachement, created_at, updated_at) VALUES ('q-autre', 'seance', '{"email":"x@example.org"}', 'a_rapprocher', 0, 0)`).run();
  // Ce qui désigne ces lignes, sans clé étrangère.
  await base.prepare(`INSERT INTO alertes (id, sorte, objet_type, objet_id, created_at, updated_at) VALUES ('al-q', 'a_rapprocher', 'questionnaire', 'q-mail', 0, 0), ('al-b', 'a_rapprocher', 'seance', 's-b', 0, 0)`).run();
});

describe('effacer une personne (règle 8, S4)', () => {
  it('l’aperçu compte ce qui partira, sans rien écrire', async () => {
    const r = await (await appeler('GET', '/api/clients/a/effacement')).json();
    expect(r).toEqual({ seances: 3, inscriptions: 1, sante: 2, paiements: 1 });
    expect(compter(base, 'clients', "id = 'a'")).toBe(1);
  });

  it('un nom qui ne correspond pas : refusé, rien d’effacé', async () => {
    const r = await appeler('POST', '/api/clients/a/effacement', { confirmation: 'Émilie Durand' });
    expect(r.status).toBe(400);
    expect(compter(base, 'clients', "id = 'a'")).toBe(1);
  });

  it('effacée : plus rien ne mène à elle ; ses paiements restent, détachés ; l’autre personne est intacte', async () => {
    const r = await appeler('POST', '/api/clients/a/effacement', { confirmation: 'emilie MARTIN' });
    expect(r.status).toBe(200);
    expect(compter(base, 'clients', "id = 'a'")).toBe(0);
    expect(base.query('SELECT id FROM seances ORDER BY id').map((x) => x.id)).toEqual(['s-b', 's-homonyme']);
    expect(compter(base, 'inscriptions', "id = 'i-mail'")).toBe(0);
    expect(base.query('SELECT id FROM questionnaires').map((x) => x.id)).toEqual(['q-autre']);
    expect(base.query('SELECT id FROM alertes').map((x) => x.id)).toEqual(['al-b']);
    expect(base.query("SELECT seance_id FROM paiements WHERE id = 'p-a'")).toEqual([{ seance_id: null }]);
    expect(base.query("SELECT client_id FROM achats WHERE id = 'achat-a'")).toEqual([{ client_id: null }]);
    expect(base.query("SELECT via_client_id FROM clients WHERE id = 'b'")).toEqual([{ via_client_id: null }]);

    // La trace : des identifiants, aucune identité.
    const [trace] = base.query('SELECT * FROM effacements');
    expect(trace.client_id).toBe('a');
    expect(JSON.parse(String(trace.retires))).toEqual({ seances: expect.arrayContaining(['s-a', 's-mail', 's-tel']), inscriptions: ['i-mail'], sante: expect.arrayContaining(['q-lie', 'q-mail']) });
    expect(JSON.stringify(trace)).not.toMatch(/milie|Martin|example\.org|39 98/);
  });

  it('une fiche absente : 404', async () => {
    expect((await appeler('POST', '/api/clients/zz/effacement', { confirmation: 'X' })).status).toBe(404);
    expect((await appeler('GET', '/api/clients/zz/effacement')).status).toBe(404);
  });
});
