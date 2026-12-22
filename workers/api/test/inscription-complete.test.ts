/**
 * Une inscription complète, ou rien (Florent, 15/12/2026) — et le créneau ou la
 * place gardés quinze minutes pendant qu'on la finit. À travers la porte, comme
 * le site l'appelle. Identités fictives seulement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, MINUTE, TYPES, compter, ajouterEvenement } from './helpers/clients';
import { envPortes, executer, nouvelleCle, envoiComplet } from './helpers/portes';
import { PortePublique } from '../src/index';
import porte from '../../porte/src/index';

const SITE = 'https://recette.luminose.fr';
const LUNDI_ISO = '2027-01-11T09:30:00+01:00';
const LUNDI_13H_ISO = '2027-01-11T13:00:00+01:00';

let env: any;
let base: TestD1;
let attentes: Promise<unknown>[];

const ctx = () => ({ waitUntil: (p: Promise<unknown>) => { attentes.push(p); }, passThroughOnException: () => {} }) as unknown as ExecutionContext;
const libre = { limit: async () => ({ success: true }) };
const envPorte = () => ({
  ENVIRONNEMENT: 'recette', ORIGINE_SITE: SITE,
  GESTION_PUBLIQUE: new PortePublique(ctx(), env),
  LIMITE_QUESTIONNAIRES: libre, LIMITE_LIENS: libre, LIMITE_CRENEAUX: libre, LIMITE_RESERVATIONS: libre,
  LIMITE_INSCRIPTIONS: libre, LIMITE_BLOCAGES: libre,
});
const lire = async (chemin: string) => {
  const r = await porte.fetch(new Request(`https://api-recette.luminose.fr${chemin}`, { headers: { Origin: SITE } }), envPorte());
  return r.status === 200 ? await r.json() as any : null;
};
const envoyer = async (chemin: string, envoi: unknown) => {
  const r = await porte.fetch(new Request(`https://api-recette.luminose.fr${chemin}`, {
    method: 'POST', body: JSON.stringify(envoi), headers: { Origin: SITE, 'Content-Type': 'application/json' },
  }), envPorte());
  const corps = r.status === 200 ? await r.json() as any : null;
  await Promise.all(attentes);
  attentes = [];
  return corps;
};
const creneauxDuLundi = async () => (await lire('/v1/reservation/creneaux?type=seance&du=2027-01-11&au=2027-01-11')).creneaux as string[];

/** Le questionnaire tel que la page le joint : sans identité, c'est celle de la réservation. */
const joint = () => {
  const { identite: _i, ...q } = envoiComplet();
  return q;
};
const reservation = (champs: Record<string, unknown> = {}) => ({
  cle: nouvelleCle(), type: 'seance', debut: LUNDI_ISO,
  identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '+33 6 39 98 00 01' },
  adresse: { adresse: '12 rue des Tilleuls', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' },
  conditions: { acceptees: true, version: 1 },
  ...champs,
});
const inscription = (champs: Record<string, unknown> = {}) => ({
  cle: nouvelleCle(), evenement: 'ev1',
  identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org' },
  adresse: { adresse: '12 rue des Tilleuls', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' },
  paiement: 'carte', ...champs,
});

beforeEach(() => {
  ({ env, base } = envPortes());
  attentes = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MAINTENANT);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('un rendez-vous qui demande le questionnaire : la séance et lui, ou rien', () => {
  beforeEach(() => { executer(base, `UPDATE types_seance SET questionnaire_requis = 1 WHERE id = '${TYPES.seance}'`); });

  it('sans questionnaire : invalide, et rien n’est écrit', async () => {
    expect(await envoyer('/v1/reservation', reservation())).toEqual({ ok: false, motif: 'invalide', champs: ['questionnaire'] });
    expect(compter(base, 'seances')).toBe(0);
    expect(compter(base, 'clients')).toBe(0);
    expect(compter(base, 'commandes')).toBe(0);
  });

  it('avec lui : la séance et son questionnaire, rattaché ; l’accusé et l’alerte ; pas de rappel du questionnaire', async () => {
    const r = await envoyer('/v1/reservation', reservation({ questionnaire: joint(), adresse: undefined }));
    expect(r).toMatchObject({ ok: true, debut: LUNDI_ISO });
    const s = base.query("SELECT id, client_id, questionnaire_id FROM seances WHERE origine = 'site'")[0];
    expect(s.questionnaire_id).not.toBeNull();
    const q = base.query('SELECT seance_id, client_id, rattachement, identite FROM questionnaires')[0];
    expect(q).toMatchObject({ seance_id: s.id, client_id: s.client_id, rattachement: 'fait' });
    // L'identité est celle de la réservation.
    expect(JSON.parse(String(q.identite)).email).toBe('emilie.martin@example.org');
    expect(compter(base, 'ordres', "modele_cle = 'questionnaire_accuse'")).toBe(1);
    expect(compter(base, 'alertes', "sorte IN ('a_rapprocher', 'second_questionnaire')")).toBe(0);
    expect(compter(base, 'ordres', "modele_cle = 'questionnaire_rappel' AND etat = 'prevu'")).toBe(0);
    // Un geste, une alerte (16/12/2026) : celle de la réservation dit le questionnaire, qui n'a pas la sienne.
    expect(base.query("SELECT cle_unicite FROM ordres WHERE sorte = 'notification.florent'").map((o) => o.cle_unicite)).toEqual([`reservation:${s.id}`]);
    // La fiche s'est complétée avec ce que le questionnaire apporte.
    expect(base.query('SELECT ville FROM clients WHERE id = ?', s.client_id)[0].ville).toBe('Toulouse');
  });

  it('un questionnaire dont l’envoi a déjà servi : ni séance ni questionnaire de plus', async () => {
    const q = joint();
    expect((await envoyer('/v1/questionnaires', { ...q, identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '+33 6 39 98 00 01' } })).ok).toBe(true);
    expect((await envoyer('/v1/reservation', reservation({ questionnaire: q }))).ok).toBe(false);
    expect(compter(base, 'seances')).toBe(0);
    expect(compter(base, 'questionnaires')).toBe(1);
  });

  it('rejouée, la même réservation : le même reçu, un seul questionnaire', async () => {
    const envoi = reservation({ questionnaire: joint() });
    const a = await envoyer('/v1/reservation', envoi);
    expect(await envoyer('/v1/reservation', envoi)).toEqual(a);
    expect(compter(base, 'seances')).toBe(1);
    expect(compter(base, 'questionnaires')).toBe(1);
  });

  it('un type sans questionnaire : la réservation passe sans lui, comme avant', async () => {
    executer(base, `UPDATE types_seance SET questionnaire_requis = 0 WHERE id = '${TYPES.seance}'`);
    expect((await envoyer('/v1/reservation', reservation())).ok).toBe(true);
  });
});

/** Le site tire le jeton lui-même (js/blocage.js) : 24 caractères au hasard. */
const jeton = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24);

describe('le créneau gardé quinze minutes', () => {
  it('gardé : le jeton et l’heure limite ; les autres ne le voient plus et ne peuvent ni le garder ni le réserver', async () => {
    const b = await envoyer('/v1/reservation/blocage', { type: 'seance', debut: LUNDI_ISO, jeton: jeton() });
    expect(b).toMatchObject({ ok: true, jusqua: '2026-12-01T11:15:00+01:00' });
    expect(b.blocage).toMatch(/^[A-Za-z0-9_-]{24}$/);
    // Rien d'autre n'est né : ni séance, ni fiche, ni ordre, ni alerte.
    for (const t of ['seances', 'clients', 'ordres', 'alertes', 'commandes']) expect(compter(base, t), t).toBe(0);
    expect(await creneauxDuLundi()).not.toContain(LUNDI_ISO);
    // Qui le garde le voit encore, page rechargée : la lecture porte son jeton.
    const siens = (await lire(`/v1/reservation/creneaux?type=seance&du=2027-01-11&au=2027-01-11&blocage=${b.blocage}`)).creneaux as string[];
    expect(siens).toContain(LUNDI_ISO);
    expect(await envoyer('/v1/reservation/blocage', { type: 'seance', debut: LUNDI_ISO, jeton: jeton() })).toEqual({ ok: false, motif: 'creneau_pris' });
    expect(await envoyer('/v1/reservation', reservation())).toEqual({ ok: false, motif: 'creneau_pris' });
    expect(compter(base, 'seances')).toBe(0);
  });

  it('qui le tient réserve ; le blocage s’efface', async () => {
    const b = await envoyer('/v1/reservation/blocage', { type: 'seance', debut: LUNDI_ISO, jeton: jeton() });
    expect((await envoyer('/v1/reservation', reservation({ blocage: b.blocage }))).ok).toBe(true);
    expect(compter(base, 'blocages')).toBe(0);
  });

  it('réponse perdue : le jeton tiré par le site suffit, la personne ne se heurte pas à son propre créneau (22/12/2026)', async () => {
    const mien = jeton();
    // La garde est posée, mais le site n'en reçoit jamais la réponse.
    const b = await envoyer('/v1/reservation/blocage', { type: 'seance', debut: LUNDI_ISO, jeton: mien });
    expect(b.blocage).toBe(mien);
    expect((await envoyer('/v1/reservation', reservation({ blocage: mien }))).ok).toBe(true);
    expect(compter(base, 'blocages')).toBe(0);
  });

  it('sans jeton, la demande de garde est invalide', async () => {
    expect((await envoyer('/v1/reservation/blocage', { type: 'seance', debut: LUNDI_ISO })).motif).toBe('invalide');
  });

  it('échu : le créneau revient, et la réservation passe encore s’il est libre', async () => {
    const b = await envoyer('/v1/reservation/blocage', { type: 'seance', debut: LUNDI_ISO, jeton: jeton() });
    vi.setSystemTime(MAINTENANT + 15 * MINUTE);
    expect(await creneauxDuLundi()).toContain(LUNDI_ISO);
    expect((await envoyer('/v1/reservation', reservation({ blocage: b.blocage }))).ok).toBe(true);
  });

  it('changer d’heure rend l’ancien créneau ; au-delà de la borne des blocages vivants : trop_de_demandes', async () => {
    const a = await envoyer('/v1/reservation/blocage', { type: 'seance', debut: LUNDI_ISO, jeton: jeton() });
    const b = await envoyer('/v1/reservation/blocage', { type: 'seance', debut: LUNDI_13H_ISO, jeton: a.blocage });
    expect(b.ok).toBe(true);
    expect(await creneauxDuLundi()).toContain(LUNDI_ISO);
    expect(compter(base, 'blocages')).toBe(1);
    executer(base, "UPDATE reglages SET valeur = 1 WHERE cle = 'blocages_max_simultanes'");
    expect(await envoyer('/v1/reservation/blocage', { type: 'seance', debut: LUNDI_ISO, jeton: jeton() })).toEqual({ ok: false, motif: 'trop_de_demandes' });
    expect(compter(base, 'alertes', "sorte = 'borne_atteinte'")).toBe(1);
  });

  it('un créneau hors de la grille : hors_fenetre ; la porte coupée : ferme', async () => {
    expect(await envoyer('/v1/reservation/blocage', { type: 'seance', debut: '2027-01-11T09:45:00+01:00', jeton: jeton() })).toEqual({ ok: false, motif: 'hors_fenetre' });
    executer(base, "UPDATE reglages SET valeur = 0 WHERE cle = 'porte_publique_ouverte'");
    expect(await envoyer('/v1/reservation/blocage', { type: 'seance', debut: LUNDI_ISO, jeton: jeton() })).toEqual({ ok: false, motif: 'ferme' });
  });
});

describe('un stage qui demande le questionnaire : l’inscription et lui, ou rien', () => {
  beforeEach(async () => {
    await ajouterEvenement(base, 'ev1', 1, 16000);
    executer(base, "UPDATE evenements SET questionnaire_requis = 1 WHERE id = 'ev1'");
  });

  it('sans questionnaire : invalide, rien d’écrit — pas même avec la clé d’un envoi d’avant', async () => {
    expect(await envoyer('/v1/inscriptions', inscription())).toEqual({ ok: false, motif: 'invalide', champs: ['questionnaire'] });
    expect(await envoyer('/v1/inscriptions', inscription({ questionnaire_envoi: nouvelleCle() }))).toMatchObject({ motif: 'invalide' });
    expect(compter(base, 'inscriptions')).toBe(0);
    expect(compter(base, 'ordres')).toBe(0);
  });

  it('avec lui (rien à payer : sans Stancer) : l’inscription, son questionnaire rattaché dans les deux sens, l’accusé et la confirmation', async () => {
    base.query('UPDATE evenements SET prix_centimes = 0');
    const r = await envoyer('/v1/inscriptions', inscription({ questionnaire: { ...joint(), contexte: 'groupe' } }));
    expect(r).toMatchObject({ ok: true, paiement: { mode: 'aucun' } });
    const i = base.query('SELECT id, client_id, questionnaire_id FROM inscriptions')[0];
    const q = base.query('SELECT id, inscription_id, evenement_id, client_id, rattachement FROM questionnaires')[0];
    expect(i.questionnaire_id).toBe(q.id);
    expect(q).toMatchObject({ inscription_id: i.id, evenement_id: 'ev1', client_id: i.client_id, rattachement: 'fait' });
    expect(compter(base, 'ordres', "modele_cle IN ('questionnaire_accuse', 'inscription_confirmation')")).toBe(2);
    // Une seule alerte pour Florent : l'inscription, qui dit le questionnaire.
    expect(base.query("SELECT cle_unicite FROM ordres WHERE sorte = 'notification.florent'").map((o) => o.cle_unicite)).toEqual([`inscription:${i.id}`]);
  });

  it('la place gardée : un autre ne peut ni la garder ni s’inscrire ; qui la tient s’inscrit', async () => {
    base.query('UPDATE evenements SET prix_centimes = 0');
    const b = await envoyer('/v1/inscriptions/blocage', { evenement: 'ev1', jeton: jeton() });
    expect(b.ok).toBe(true);
    expect(await envoyer('/v1/inscriptions/blocage', { evenement: 'ev1', jeton: jeton() })).toEqual({ ok: false, motif: 'journee_complete' });
    expect(await envoyer('/v1/inscriptions', inscription({ questionnaire: joint() }))).toEqual({ ok: false, motif: 'journee_complete' });
    expect((await envoyer('/v1/inscriptions', inscription({ questionnaire: joint(), blocage: b.blocage }))).ok).toBe(true);
    expect(compter(base, 'blocages')).toBe(0);
    expect(await envoyer('/v1/inscriptions/blocage', { evenement: 'inconnu', jeton: jeton() })).toEqual({ ok: false, motif: 'invalide', champs: ['evenement'] });
  });
});
