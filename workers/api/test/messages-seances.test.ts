/**
 * Les messages d'une séance (SPEC §14.12) : inscrits à la révision, composés au
 * départ depuis la séance et la fiche, annulés d'eux-mêmes quand la séance a
 * bougé. Make est simulé ; la recette détourne vers Florent.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { envPortes, executer, ficheEssai } from './helpers/portes';
import { MAINTENANT, LUNDI_9H30, HEURE, TYPES } from './helpers/clients';
import { isoDeParis } from '@luminose/pratique';
import { inscrireMessagesSeance, quand } from '../src/clients/messages-seances';
import { releverLesOrdres } from '../src/clients/ordres';

let env: any;
let base: any;
let remis: any[];

const modeles = () => executer(base, `INSERT INTO messages_modeles (id, cle, canal, version, objet, corps, created_at, updated_at) VALUES
  ('m1', 'seance_confirmation', 'email', 1, '{{seance}} — {{quand}}', 'Bonjour {{prenom}},\n\n{{seance}}, {{quand}}, {{lieu}}.\n\n{{questionnaire}}\n\n{{enregistrement}}', 0, 0),
  ('m2', 'seance_rappel', 'email', 1, 'Rappel', 'Rappel {{prenom}} : {{quand}}.', 0, 0),
  ('m3', 'seance_annulation', 'email', 1, 'Annulé', 'Annulé {{prenom}} : {{quand}}.', 0, 0)`);

const seance = (id: string, champs: Record<string, unknown> = {}) => {
  const l = { id, client_id: 'c1', type_seance_id: TYPES.seance, debut: LUNDI_9H30, duree_min: 90, occupe_jusqua: LUNDI_9H30 + 90 * 60_000,
    statut: 'prevue', etat_paiement: 'a_payer', origine: 'site', mode: 'sur_place', created_at: 0, updated_at: 0, ...champs };
  base.query(`INSERT INTO seances (${Object.keys(l).join(', ')}) VALUES (${Object.keys(l).map(() => '?').join(', ')})`, ...Object.values(l));
};

beforeEach(() => {
  ({ env, base } = envPortes({
    ENVIRONNEMENT: 'recette', MAKE_WEBHOOK_MESSAGE_EMAIL: 'https://hook.example.org/essai', MAKE_SECRET: 'secret-make-essai',
    DETOURNEMENT_EMAIL: 'florent@example.org', ORIGINE_SITE: 'https://recette.luminose.fr',
  }));
  ficheEssai(base, 'c1', { email: 'emilie.martin@example.org' });
  modeles();
  remis = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => { remis.push(JSON.parse(String(init.body))); return new Response('{}'); });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('les messages d’une séance', () => {
  it('prévue : la confirmation tout de suite, le rappel à heure fixe — e-mail J-3, SMS J-2, à 8 h de Paris ; rejouée, rien de plus', async () => {
    seance('s1');
    expect(await inscrireMessagesSeance(base, 's1', MAINTENANT)).toBe(4);
    expect(await inscrireMessagesSeance(base, 's1', MAINTENANT)).toBe(0);
    const rappels = base.query("SELECT sorte, prevu_le, cle_unicite FROM ordres WHERE modele_cle = 'seance_rappel' ORDER BY sorte");
    expect(rappels.map((r: any) => [r.sorte, isoDeParis(r.prevu_le)])).toEqual([
      ['message.email', '2027-01-08T08:00:00+01:00'], ['message.sms', '2027-01-09T08:00:00+01:00'],
    ]);
    expect(rappels[1].cle_unicite).toBe('sms:seance_rappel:s1:0');
  });

  it('l’heure et les délais se règlent : SMS la veille à 18 h, pas d’e-mail de rappel', async () => {
    executer(base, `UPDATE reglages SET valeur = 18 WHERE cle = 'rappel_heure';
      UPDATE reglages SET valeur = 24 WHERE cle = 'rappel_sms_avant_h'; UPDATE reglages SET valeur = 0 WHERE cle = 'rappel_email_avant_h'`);
    seance('s1');
    expect(await inscrireMessagesSeance(base, 's1', MAINTENANT)).toBe(3);
    const rappels = base.query("SELECT sorte, prevu_le FROM ordres WHERE modele_cle = 'seance_rappel'");
    expect(rappels.map((r: any) => [r.sorte, isoDeParis(r.prevu_le)])).toEqual([['message.sms', '2027-01-10T18:00:00+01:00']]);
  });

  it('la confirmation, composée au départ, détournée en recette : le lieu, la date, le prénom de la fiche', async () => {
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis).toHaveLength(1);
    expect(remis[0].destinataire.email).toBe('florent@example.org');
    expect(remis[0].objet).toBe(`[Recette] Séance — ${quand(LUNDI_9H30)}`);
    expect(remis[0].texte).toContain('Bonjour Émilie,');
    expect(remis[0].texte).toContain('au 2 avenue de Verdun');
    expect(quand(LUNDI_9H30)).toBe('lundi 11 janvier à 9 h 30');
  });

  it('en visio, le lien Meet ; un type qui demande le questionnaire, son lien ; une rencontre, la phrase de l’enregistrement', async () => {
    seance('s1', { mode: 'visio', visio_url: 'https://meet.google.com/abc-defg-hij', type_seance_id: TYPES.breathwork });
    seance('s2', { type_seance_id: TYPES.rencontre, mode: 'visio', debut: LUNDI_9H30 + 24 * HEURE, occupe_jusqua: LUNDI_9H30 + 25 * HEURE });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await inscrireMessagesSeance(base, 's2', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    const [breathwork, rencontre] = [remis.find((m) => m.texte.includes('breathwork')), remis.find((m) => m.texte.includes('Rencontre'))];
    expect(breathwork.texte).toContain('en visio : https://meet.google.com/abc-defg-hij');
    expect(breathwork.texte).toContain('https://recette.luminose.fr/#r=');
    expect(rencontre.texte).toContain('enregistré');
    expect(rencontre.texte).not.toContain('#r=');
  });

  it('déplacée après l’inscription : les messages de l’ancienne révision s’annulent au départ', async () => {
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    executer(base, "UPDATE seances SET revision = 1 WHERE id = 's1'");
    await releverLesOrdres(env, MAINTENANT);
    expect(remis).toHaveLength(0);
    expect(base.query("SELECT etat, motif FROM ordres WHERE modele_cle = 'seance_confirmation'")[0]).toEqual({ etat: 'annule', motif: 'seance_changee' });
  });

  it('annulée : l’annulation ; une séance reprise de Notion : rien', async () => {
    seance('s1', { statut: 'annulee' });
    seance('s2', { origine: 'import', debut: LUNDI_9H30 + 24 * HEURE, occupe_jusqua: LUNDI_9H30 + 25 * HEURE });
    // L'annulation ne part que par e-mail.
    expect(await inscrireMessagesSeance(base, 's1', MAINTENANT)).toBe(1);
    expect(await inscrireMessagesSeance(base, 's2', MAINTENANT)).toBe(0);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis.map((m) => m.objet)).toEqual(['[Recette] Annulé']);
  });
});

describe('les SMS d’une séance (§14.6.3)', () => {
  const WEBHOOK_SMS = 'https://hook.example.org/essai-sms';
  const sms = () => remis.filter((m) => m.type === 'message.sms');
  beforeEach(() => {
    Object.assign(env, { MAKE_WEBHOOK_MESSAGE_SMS: WEBHOOK_SMS, DETOURNEMENT_SMS: '+33639980099' });
    executer(base, "UPDATE clients SET telephone = '06 39 98 00 01' WHERE id = 'c1'");
  });

  it('la confirmation, composée au départ depuis le modèle de la migration, détournée en recette vers Florent', async () => {
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(sms()).toEqual([{
      ordre: expect.any(String), type: 'message.sms',
      destinataire: { nom: 'Émilie Martin', telephone: '+33639980099' },
      texte: `[Recette] Bonjour Émilie, je vous confirme notre rendez-vous ${quand(LUNDI_9H30)}. Florent, Luminose`,
    }]);
    expect(remis.filter((m) => m.type === 'message.email')).toHaveLength(1);
  });

  it('en production, le vrai numéro, au format international', async () => {
    env.ENVIRONNEMENT = 'production';
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(sms()[0].destinataire.telephone).toBe('+33639980001');
    expect(sms()[0].texte.startsWith('Bonjour')).toBe(true);
  });

  it('sans numéro sur la fiche : le SMS s’annule, l’e-mail part', async () => {
    executer(base, "UPDATE clients SET telephone = NULL WHERE id = 'c1'");
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(sms()).toEqual([]);
    expect(base.query("SELECT etat, motif FROM ordres WHERE sorte = 'message.sms' AND modele_cle = 'seance_confirmation'")[0])
      .toEqual({ etat: 'annule', motif: 'sans_destinataire' });
  });

  it('un texte vidé dans Réglages coupe le SMS de ce moment', async () => {
    executer(base, `INSERT INTO messages_modeles (id, cle, canal, version, objet, corps, created_at, updated_at)
      VALUES ('vide', 'seance_confirmation', 'sms', 2, NULL, '', 0, 0)`);
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(sms()).toEqual([]);
    expect(base.query("SELECT motif FROM ordres WHERE sorte = 'message.sms' AND modele_cle = 'seance_confirmation'")[0].motif).toBe('modele_absent');
  });

  it('hors production sans numéro de détournement : rien ne part, les SMS attendent', async () => {
    env.DETOURNEMENT_SMS = 'florent';
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(sms()).toEqual([]);
    expect(base.query("SELECT etat FROM ordres WHERE sorte = 'message.sms' AND modele_cle = 'seance_confirmation'")[0].etat).toBe('prevu');
  });

  it('le rappel part à son heure, pas avant ; une confirmation restée en attente plus d’un jour ne part plus', async () => {
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    const rappel = base.query("SELECT prevu_le FROM ordres WHERE sorte = 'message.sms' AND modele_cle = 'seance_rappel'")[0].prevu_le;
    await releverLesOrdres(env, rappel - 60_000, 20);
    expect(sms().map((m) => m.texte)).toEqual([]);
    expect(base.query("SELECT motif FROM ordres WHERE sorte = 'message.sms' AND modele_cle = 'seance_confirmation'")[0].motif).toBe('perime');
    await releverLesOrdres(env, rappel, 20);
    expect(sms().map((m) => m.texte)).toEqual([`[Recette] Bonjour Émilie, petit rappel : nous avons rendez-vous ${quand(LUNDI_9H30)}. Bonne journée, Florent, Luminose`]);
  });

  it('un SMS au-delà de la borne du jour attend, avec une alerte', async () => {
    executer(base, "UPDATE reglages SET valeur = 0 WHERE cle = 'sms_max_jour'");
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(sms()).toEqual([]);
    expect(base.query("SELECT objet_id FROM alertes WHERE sorte = 'borne_atteinte'")).toEqual([{ objet_id: 'sms_max_jour' }]);
  });
});
