/**
 * Les messages d'une séance (SPEC §14.12) : inscrits à la révision, composés au
 * départ depuis la séance et la fiche, annulés d'eux-mêmes quand la séance a
 * bougé. Gmail est simulé ; la recette détourne vers Florent.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { envPortes, executer, ficheEssai } from './helpers/portes';
import { MAINTENANT, LUNDI_9H30, HEURE, TYPES } from './helpers/clients';
import { isoDeParis } from '@luminose/pratique';
import { inscrireMessagesSeance, quand, telephoneLisible, lieuDuRendezVous } from '../src/clients/messages-seances';
import { releverLesOrdres } from '../src/clients/ordres';
import { notifierReservation, inscrireLesAlertesQuestionnaire, releverLesNotifications } from '../src/clients/notifications';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { relierGoogle, simulerServices, brancherBrevo, CLE_BREVO } from './helpers/services';

let env: any;
let base: any;
let services: ReturnType<typeof simulerServices>;
let depuis = 0;
const remis = () => services.messages().slice(depuis);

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
    ENVIRONNEMENT: 'recette',     DETOURNEMENT_EMAIL: 'florent@example.org', ORIGINE_SITE: 'https://recette.luminose.fr',
  }));
  ficheEssai(base, 'c1', { email: 'emilie.martin@example.org' });
  modeles();
  relierGoogle(env);
  services = simulerServices();
  depuis = 0;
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
    expect(remis()).toHaveLength(1);
    expect(remis()[0].destinataire.email).toBe('florent@example.org');
    expect(remis()[0].objet).toBe(`[Recette] Séance — ${quand(LUNDI_9H30)}`);
    expect(remis()[0].texte).toContain('Bonjour Émilie,');
    expect(remis()[0].texte).toContain('au 2 avenue de Verdun');
    expect(quand(LUNDI_9H30)).toBe('lundi 11 janvier à 9 h 30');
  });

  it('en visio, le lien Meet ; un type qui demande le questionnaire, son lien ; une rencontre, la phrase de l’enregistrement', async () => {
    seance('s1', { mode: 'visio', visio_url: 'https://meet.google.com/abc-defg-hij', type_seance_id: TYPES.breathwork });
    seance('s2', { type_seance_id: TYPES.rencontre, mode: 'visio', debut: LUNDI_9H30 + 24 * HEURE, occupe_jusqua: LUNDI_9H30 + 25 * HEURE });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await inscrireMessagesSeance(base, 's2', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    const [breathwork, rencontre] = [remis().find((m) => m.texte.includes('breathwork')), remis().find((m) => m.texte.includes('Rencontre'))];
    expect(breathwork.texte).toContain('en visio : https://meet.google.com/abc-defg-hij');
    expect(breathwork.texte).toContain('https://recette.luminose.fr/respiration-holotropique/questionnaire-sante.html#r=');
    expect(rencontre.texte).toContain('enregistré');
    expect(rencontre.texte).not.toContain('#r=');
  });

  it('par téléphone : le numéro donné, écrit en clair, pour que la personne le vérifie (17/12/2026)', async () => {
    executer(base, `UPDATE clients SET telephone = '+33639980001' WHERE id = 'c1'`);
    seance('s1', { mode: 'appel' });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis()[0].texte).toContain('par téléphone : je vous appelle au +33 6 39 98 00 01.');
  });

  it('le téléphone lisible : par paires s’il est français, tel quel sinon ; sans numéro, la phrase d’avant', () => {
    expect(telephoneLisible('0639980001')).toBe('06 39 98 00 01');
    expect(telephoneLisible('06.39.98.00.01')).toBe('06 39 98 00 01');
    expect(telephoneLisible('+33 6 39 98 00 01')).toBe('+33 6 39 98 00 01');
    expect(telephoneLisible('063998001')).toBe('063998001');
    expect(telephoneLisible('+41  79 123 45 67')).toBe('+41 79 123 45 67');
    expect(lieuDuRendezVous('appel', null, null)).toBe('par téléphone : je vous appelle au numéro que vous m’avez donné');
    expect(lieuDuRendezVous('appel', null, '06 39 98 00 01')).toBe('par téléphone : je vous appelle au 06 39 98 00 01');
  });

  it('déplacée après l’inscription : les messages de l’ancienne révision s’annulent au départ', async () => {
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    executer(base, "UPDATE seances SET revision = 1 WHERE id = 's1'");
    await releverLesOrdres(env, MAINTENANT);
    expect(remis()).toHaveLength(0);
    expect(base.query("SELECT etat, motif FROM ordres WHERE modele_cle = 'seance_confirmation'")[0]).toEqual({ etat: 'annule', motif: 'seance_changee' });
  });

  it('annulée : l’annulation ; une séance reprise de Notion : rien', async () => {
    seance('s1', { statut: 'annulee' });
    seance('s2', { origine: 'import', debut: LUNDI_9H30 + 24 * HEURE, occupe_jusqua: LUNDI_9H30 + 25 * HEURE });
    // L'annulation, par e-mail et par SMS (lot 07) ; sans texte, le SMS s'annulera au départ.
    expect(await inscrireMessagesSeance(base, 's1', MAINTENANT)).toBe(2);
    expect(await inscrireMessagesSeance(base, 's2', MAINTENANT)).toBe(0);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis().map((m) => m.objet)).toEqual(['[Recette] Annulé']);
  });
});

describe('les SMS d’une séance (§14.6.3)', () => {
  const sms = () => remis().filter((m) => m.type === 'message.sms');
  beforeEach(() => {
    Object.assign(env, { DETOURNEMENT_SMS: '+33639980099' });
    brancherBrevo(env, base);
    executer(base, "UPDATE clients SET telephone = '06 39 98 00 01' WHERE id = 'c1'");
  });

  it('la confirmation, composée au départ depuis le modèle de la migration, détournée en recette vers Florent', async () => {
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(sms()).toEqual([{
      type: 'message.sms', expediteur: 'Luminose',
      destinataire: { telephone: '+33639980099' },
      texte: `[Recette] Bonjour Émilie, je vous confirme notre rendez-vous ${quand(LUNDI_9H30)}. Florent, Luminose`,
    }]);
    // Brevo reçoit le numéro sans « + », en SMS transactionnel, avec la clé en en-tête.
    const [appel] = services.vers('api.brevo.com/v3/transactionalSMS/send');
    expect(appel.corps).toMatchObject({ recipient: '33639980099', type: 'transactional', sender: 'Luminose' });
    expect((appel.init.headers as Record<string, string>)['api-key']).toBe(CLE_BREVO);
    expect(remis().filter((m) => m.type === 'message.email')).toHaveLength(1);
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

describe('lot 07 : textes par type, rappel de paiement, déplacement', () => {
  const ecrireTexte = (cle: string, cible: string, objet: string, corps: string, version = 0) => executer(base,
    `INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
     VALUES ('${crypto.randomUUID()}', '${cle}', 'email', '${cible}', ${version + 1}, '${objet}', '${corps}', 1, 1)`);
  const etat = (cle: string, cible: string, e: string) => executer(base,
    `INSERT INTO messages_etats (cle, cible, etat, created_at, updated_at) VALUES ('${cle}', '${cible}', '${e}', 0, 0)
     ON CONFLICT (cle, cible) DO UPDATE SET etat = excluded.etat`);

  it('recette 1 — un texte adapté à Séance enfant ne bouge pas quand le texte commun change', async () => {
    const enfant = '66375c3a-ae15-4b90-9ecc-6bb721d7e863';
    ecrireTexte('seance_confirmation', `type:${enfant}`, 'Pour votre enfant', 'Bonjour {{prenom}}, pour votre enfant.');
    etat('seance_confirmation', `type:${enfant}`, 'adapte');
    // Le texte commun change après coup : une nouvelle version, plus récente.
    ecrireTexte('seance_confirmation', 'commun', 'Commun modifié', 'Bonjour {{prenom}}.', 1);
    seance('s1', { type_seance_id: enfant });
    seance('s2', { debut: LUNDI_9H30 + 24 * HEURE, occupe_jusqua: LUNDI_9H30 + 25 * HEURE });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await inscrireMessagesSeance(base, 's2', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis().map((m) => m.objet).sort()).toEqual(['[Recette] Commun modifié', '[Recette] Pour votre enfant']);
  });

  it('un message coupé pour un type ne part pas : annulé, sans alerte', async () => {
    etat('seance_confirmation', `type:${TYPES.seance}`, 'off');
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis()).toHaveLength(0);
    expect(base.query("SELECT etat, motif FROM ordres WHERE modele_cle = 'seance_confirmation' AND sorte = 'message.email'")[0])
      .toEqual({ etat: 'annule', motif: 'message_coupe' });
    expect(base.query("SELECT 1 FROM alertes WHERE sorte = 'modele_absent'")).toHaveLength(0);
  });

  it('recette 2 — le rappel de paiement : inscrit à J-7, 8 h, pour une séance payante ; au départ, rien si elle est payée ou en attente d’espèces', async () => {
    seance('s1', { montant_centimes: 8000 });
    seance('s2', { montant_centimes: 8000, debut: LUNDI_9H30 + 24 * HEURE, occupe_jusqua: LUNDI_9H30 + 25 * HEURE });
    seance('s3', { montant_centimes: 8000, debut: LUNDI_9H30 + 48 * HEURE, occupe_jusqua: LUNDI_9H30 + 49 * HEURE });
    seance('s4', { montant_centimes: 0, debut: LUNDI_9H30 + 72 * HEURE, occupe_jusqua: LUNDI_9H30 + 73 * HEURE });
    for (const s of ['s1', 's2', 's3', 's4']) await inscrireMessagesSeance(base, s, MAINTENANT);
    const prevus = base.query("SELECT objet_id, prevu_le FROM ordres WHERE modele_cle = 'seance_paiement_rappel' ORDER BY objet_id");
    expect(prevus.map((o: any) => [o.objet_id, isoDeParis(o.prevu_le)])).toEqual([
      ['s1', '2027-01-04T08:00:00+01:00'], ['s2', '2027-01-05T08:00:00+01:00'], ['s3', '2027-01-06T08:00:00+01:00'],
    ]);
    // Entre-temps : s2 est payée, s3 sera réglée en espèces.
    executer(base, "UPDATE seances SET etat_paiement = 'payee' WHERE id = 's2'; UPDATE seances SET etat_paiement = 'attente_especes' WHERE id = 's3'");
    const plusTard = Date.UTC(2027, 0, 6, 9, 0);
    executer(base, `UPDATE ordres SET etat = 'annule' WHERE modele_cle <> 'seance_paiement_rappel'`);
    await releverLesOrdres(env, plusTard);
    expect(remis()).toHaveLength(1);
    expect(remis()[0].texte).toContain('Montant : 80 €');
    // Sur place : la phrase des espèces ; pas de lien de paiement, sa ligne a disparu.
    expect(remis()[0].texte).toContain('régler en espèces');
    expect(remis()[0].texte).not.toContain('Par carte');
    expect(base.query("SELECT objet_id, motif FROM ordres WHERE modele_cle = 'seance_paiement_rappel' AND etat = 'annule' ORDER BY objet_id"))
      .toEqual([{ objet_id: 's2', motif: 'deja_reglee' }, { objet_id: 's3', motif: 'deja_reglee' }]);
    // Une seule fois : un second passage ne le renvoie pas.
    await releverLesOrdres(env, plusTard + 5 * 60_000);
    expect(remis()).toHaveLength(1);
  });

  it('recette 3 — séance à distance : la ligne « Règlement sur place » est absente', async () => {
    seance('s1', { montant_centimes: 8000, mode: 'visio', visio_url: 'https://meet.google.com/abc-defg-hij' });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    executer(base, `UPDATE ordres SET etat = 'annule' WHERE modele_cle <> 'seance_paiement_rappel'`);
    await releverLesOrdres(env, Date.UTC(2027, 0, 4, 9, 0));
    expect(remis()).toHaveLength(1);
    expect(remis()[0].texte).not.toContain('espèces');
    expect(remis()[0].texte).not.toContain('{{');
  });

  it('recette 5 — déplacée avec « Prévenir » : le message de déplacement, pas une seconde confirmation ; décochée : rien, mais les rappels suivent', async () => {
    const { deplacerSeance } = await import('../src/clients/decisions');
    seance('s1');
    seance('s2', { debut: LUNDI_9H30 + 48 * HEURE, occupe_jusqua: LUNDI_9H30 + 49 * HEURE });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await inscrireMessagesSeance(base, 's2', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    depuis = services.messages().length;
    expect((await deplacerSeance(base, { seanceId: 's1', nouveauDebut: LUNDI_9H30 + 24 * HEURE, revisionAttendue: 0 }, 'florent', MAINTENANT + HEURE)).faite).toBe(true);
    expect((await deplacerSeance(base, { seanceId: 's2', nouveauDebut: LUNDI_9H30 + 72 * HEURE, revisionAttendue: 0, prevenir: false }, 'florent', MAINTENANT + HEURE)).faite).toBe(true);
    await inscrireMessagesSeance(base, 's1', MAINTENANT + HEURE);
    await inscrireMessagesSeance(base, 's2', MAINTENANT + HEURE);
    const revision1 = base.query("SELECT objet_id, modele_cle, sorte FROM ordres WHERE cle_unicite LIKE '%:1' ORDER BY objet_id, modele_cle, sorte");
    expect(revision1.map((o: any) => `${o.objet_id} ${o.modele_cle} ${o.sorte}`)).toEqual([
      's1 seance_deplacement message.email', 's1 seance_deplacement message.sms', 's1 seance_rappel message.email', 's1 seance_rappel message.sms',
      's2 seance_rappel message.email', 's2 seance_rappel message.sms',
    ]);
    await releverLesOrdres(env, MAINTENANT + HEURE);
    expect(remis().map((m) => m.objet)).toEqual([`[Recette] Votre rendez-vous est déplacé au ${quand(LUNDI_9H30 + 24 * HEURE)}`]);
  });

  it('annulée sans « Prévenir » : aucune annulation', async () => {
    const { annulerSeance } = await import('../src/clients/decisions');
    seance('s1');
    expect((await annulerSeance(base, 's1', 'florent', MAINTENANT, false)).faite).toBe(true);
    expect(await inscrireMessagesSeance(base, 's1', MAINTENANT)).toBe(0);
  });

  it('annulée, rétablie, annulée de nouveau : la seconde annulation a son message (16/12/2026)', async () => {
    const { annulerSeance, retablirSeance } = await import('../src/clients/decisions');
    seance('s1');
    await annulerSeance(base, 's1', 'florent', MAINTENANT);
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    // Rétablie avant le passage : l'annulation n'est pas partie, pas de nouvelle confirmation…
    expect((await retablirSeance(base, 's1', 'florent', MAINTENANT + 1)).faite).toBe(true);
    await inscrireMessagesSeance(base, 's1', MAINTENANT + 1);
    expect(base.query("SELECT cle_unicite FROM ordres WHERE modele_cle = 'seance_confirmation'")).toEqual([]);
    // …mais les rappels de la nouvelle révision, oui.
    expect(base.query("SELECT cle_unicite FROM ordres WHERE modele_cle = 'seance_rappel' AND cle_unicite LIKE '%:2'")).toHaveLength(2);
    await annulerSeance(base, 's1', 'florent', MAINTENANT + 2);
    await inscrireMessagesSeance(base, 's1', MAINTENANT + 2);
    expect(base.query("SELECT cle_unicite FROM ordres WHERE modele_cle = 'seance_annulation' ORDER BY cle_unicite").map((o: any) => o.cle_unicite))
      .toEqual(['seance_annulation:s1:1', 'seance_annulation:s1:3', 'sms:seance_annulation:s1:1', 'sms:seance_annulation:s1:3']);
  });

  it('rétablie après que l’annulation est partie : la confirmation repart', async () => {
    const { annulerSeance, retablirSeance } = await import('../src/clients/decisions');
    seance('s1');
    await annulerSeance(base, 's1', 'florent', MAINTENANT);
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    executer(base, "UPDATE ordres SET etat = 'fait' WHERE cle_unicite = 'seance_annulation:s1:1'");
    await retablirSeance(base, 's1', 'florent', MAINTENANT + 1);
    await inscrireMessagesSeance(base, 's1', MAINTENANT + 1);
    expect(base.query("SELECT cle_unicite FROM ordres WHERE modele_cle = 'seance_confirmation' ORDER BY cle_unicite").map((o: any) => o.cle_unicite))
      .toEqual(['seance_confirmation:s1:2', 'sms:seance_confirmation:s1:2']);
  });
});

/**
 * Retenir les messages jusqu'au « go » (lot 2 du 13/12/2026) : `envois_ouverts`.
 * Fermé, rien ne part et rien ne s'annule ; ouvert, un rappel périmé s'annule et
 * un rappel dû part une fois. Les alertes de Florent ne sont pas retenues.
 */
describe('les messages retenus jusqu’au « go » (envois_ouverts)', () => {
  const fermer = () => executer(base, "UPDATE reglages SET valeur = 0 WHERE cle = 'envois_ouverts'");
  const ouvrir = () => executer(base, "UPDATE reglages SET valeur = 1 WHERE cle = 'envois_ouverts'");
  const etats = () => base.query("SELECT modele_cle, sorte, etat, motif FROM ordres WHERE sorte = 'message.email' ORDER BY modele_cle, prevu_le");

  it('une base neuve les retient : la migration n’ouvre que la base déjà en service', async () => {
    const neuve = envPortes({}).base;
    executer(neuve, "DELETE FROM reglages WHERE cle = 'envois_ouverts'");
    const migration = readFileSync(join(import.meta.dirname, '..', 'migrations-clients', '0026_envois_ouverts.sql'), 'utf8');
    executer(neuve, migration);
    expect(neuve.query("SELECT valeur FROM reglages WHERE cle = 'envois_ouverts'")).toEqual([]);
  });

  it('fermé : rien ne part, rien ne s’annule, même échu depuis des jours ; l’alerte de Florent part', async () => {
    fermer();
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    // Les rappels sont échus depuis trois jours, la confirmation depuis plus d'un mois.
    const tard = LUNDI_9H30 - 6 * 3_600_000;
    const bilan = await releverLesOrdres(env, tard, 50);
    expect(bilan).toMatchObject({ examines: 0, remis: 0, annules: 0, envoisRetenus: true });
    expect(remis()).toEqual([]);
    expect(etats().every((o: any) => o.etat === 'prevu')).toBe(true);
    // Les alertes de Florent ne lisent pas ce réglage.
    await notifierReservation(env, 's1', MAINTENANT);
    expect(base.query("SELECT etat FROM ordres WHERE sorte = 'notification.florent'")).toEqual([{ etat: 'fait' }]);
  });

  it('ouvert : un rappel périmé s’annule avec son motif ; un rappel dû part une fois', async () => {
    fermer();
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    const rappelEmail = Number(base.query("SELECT prevu_le FROM ordres WHERE sorte = 'message.email' AND modele_cle = 'seance_rappel'")[0].prevu_le);
    // Ouvert deux jours après l'heure du rappel : périmé. La confirmation, elle, part.
    ouvrir();
    await releverLesOrdres(env, rappelEmail + 2 * 24 * 3_600_000, 50);
    expect(etats()).toEqual([
      { modele_cle: 'seance_confirmation', sorte: 'message.email', etat: 'fait', motif: null },
      { modele_cle: 'seance_rappel', sorte: 'message.email', etat: 'annule', motif: 'perime' },
    ]);

    // Une autre séance : ouvert le jour même du rappel, il part, et une seule fois.
    seance('s2', { debut: LUNDI_9H30 + 7 * 24 * 3_600_000, occupe_jusqua: LUNDI_9H30 + 7 * 24 * 3_600_000 + 90 * 60_000 });
    await inscrireMessagesSeance(base, 's2', MAINTENANT);
    const rappel2 = Number(base.query("SELECT prevu_le FROM ordres WHERE sorte = 'message.email' AND modele_cle = 'seance_rappel' AND objet_id = 's2'")[0].prevu_le);
    depuis = remis().length + depuis;
    await releverLesOrdres(env, rappel2 + 3_600_000, 50);
    await releverLesOrdres(env, rappel2 + 2 * 3_600_000, 50);
    expect(remis().filter((m: any) => m.objet === '[Recette] Rappel')).toHaveLength(1);
    expect(base.query("SELECT etat FROM ordres WHERE sorte = 'message.email' AND modele_cle = 'seance_rappel' AND objet_id = 's2'")).toEqual([{ etat: 'fait' }]);
  });
});

/**
 * Le rappel du questionnaire de santé (lot 5 du 13/12/2026) : J-3 à 8 h, pour un type
 * qui le demande, seulement s'il manque, une seule fois ; et la veille, l'alerte de Florent.
 */
describe('le rappel du questionnaire de santé (lot 5)', () => {
  const rappel = (id: string) => base.query("SELECT prevu_le, etat, motif FROM ordres WHERE modele_cle = 'questionnaire_rappel' AND objet_id = ?", id);

  it('inscrit à J-3, 8 h, pour un type qui le demande ; aucun pour un type qui ne le demande pas', async () => {
    seance('s1', { type_seance_id: TYPES.breathwork });
    seance('s2', { debut: LUNDI_9H30 + 24 * HEURE, occupe_jusqua: LUNDI_9H30 + 25 * HEURE });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await inscrireMessagesSeance(base, 's2', MAINTENANT);
    expect(rappel('s1').map((o: any) => isoDeParis(o.prevu_le))).toEqual(['2027-01-08T08:00:00+01:00']);
    expect(rappel('s2')).toEqual([]);
  });

  it('au départ : le texte du brief et le bouton du questionnaire, une seule fois ; arrivé entre-temps, il s’annule', async () => {
    seance('s1', { type_seance_id: TYPES.breathwork });
    seance('s2', { type_seance_id: TYPES.breathwork, debut: LUNDI_9H30 + 2 * HEURE, occupe_jusqua: LUNDI_9H30 + 3 * HEURE });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await inscrireMessagesSeance(base, 's2', MAINTENANT);
    executer(base, "UPDATE ordres SET etat = 'annule' WHERE modele_cle <> 'questionnaire_rappel'");
    // Le questionnaire de s2 est arrivé.
    executer(base, "INSERT INTO questionnaires (id, client_id, contexte, created_at, updated_at) VALUES ('q-essai', 'c1', 'seance', 0, 0); UPDATE seances SET questionnaire_id = 'q-essai' WHERE id = 's2'");
    const jour = Number(rappel('s1')[0].prevu_le);
    await releverLesOrdres(env, jour + 60_000);
    expect(remis()).toHaveLength(1);
    expect(remis()[0].objet).toBe('[Recette] Votre questionnaire de santé avant le lundi 11 janvier');
    expect(remis()[0].texte).toContain('Bonjour Émilie,');
    expect(remis()[0].texte).toContain('Votre questionnaire de santé n’est pas encore arrivé. Il est nécessaire avant votre séance du lundi 11 janvier à 9 h 30.');
    expect(remis()[0].texte).toContain('https://recette.luminose.fr/respiration-holotropique/questionnaire-sante.html#r=');
    expect(remis()[0].html).toContain('Remplir le questionnaire de santé');
    expect(rappel('s1')).toMatchObject([{ etat: 'fait' }]);
    expect(rappel('s2')).toMatchObject([{ etat: 'annule', motif: 'questionnaire_recu' }]);
    await releverLesOrdres(env, jour + 3_600_000);
    expect(remis()).toHaveLength(1);
  });

  it('déplacée après le rappel : la nouvelle date n’en refait pas un', async () => {
    seance('s1', { type_seance_id: TYPES.breathwork });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    executer(base, "UPDATE ordres SET etat = 'annule' WHERE modele_cle <> 'questionnaire_rappel'");
    const jour = Number(rappel('s1')[0].prevu_le);
    await releverLesOrdres(env, jour + 60_000);
    expect(remis()).toHaveLength(1);
    // Déplacée d'une semaine : une nouvelle révision, de nouveaux ordres.
    executer(base, `UPDATE seances SET revision = 1, debut = ${LUNDI_9H30 + 7 * 24 * HEURE}, occupe_jusqua = ${LUNDI_9H30 + 7 * 24 * HEURE + 90 * 60_000} WHERE id = 's1'`);
    await inscrireMessagesSeance(base, 's1', jour + 2 * 60_000);
    executer(base, "UPDATE ordres SET etat = 'annule' WHERE modele_cle <> 'questionnaire_rappel' AND etat = 'prevu'");
    const nouveau = Number(base.query("SELECT prevu_le FROM ordres WHERE cle_unicite = 'questionnaire_rappel:s1:1'")[0].prevu_le);
    await releverLesOrdres(env, nouveau + 60_000);
    expect(remis()).toHaveLength(1);
    expect(base.query("SELECT etat, motif FROM ordres WHERE cle_unicite = 'questionnaire_rappel:s1:1'")).toEqual([{ etat: 'annule', motif: 'deja_rappele' }]);
  });

  it('la veille, s’il manque encore : l’alerte de Florent ; arrivé, elle s’annule', async () => {
    seance('s1', { type_seance_id: TYPES.breathwork });
    seance('s2', { type_seance_id: TYPES.breathwork, debut: LUNDI_9H30 + 2 * HEURE, occupe_jusqua: LUNDI_9H30 + 3 * HEURE });
    seance('s3', { debut: LUNDI_9H30 + 4 * HEURE, occupe_jusqua: LUNDI_9H30 + 5 * HEURE });
    const avant = LUNDI_9H30 - 40 * HEURE;
    expect(await inscrireLesAlertesQuestionnaire(base, avant)).toBe(2);
    expect(await inscrireLesAlertesQuestionnaire(base, avant + HEURE)).toBe(0);
    const alertes = base.query("SELECT cle_unicite, prevu_le FROM ordres WHERE sorte = 'notification.florent' ORDER BY cle_unicite");
    expect(alertes.map((a: any) => [a.cle_unicite, isoDeParis(a.prevu_le)])).toEqual([
      ['questionnaire_manquant:seance:s1', '2027-01-10T08:00:00+01:00'],
      ['questionnaire_manquant:seance:s2', '2027-01-10T08:00:00+01:00'],
    ]);
    executer(base, "INSERT INTO questionnaires (id, client_id, contexte, created_at, updated_at) VALUES ('q-essai', 'c1', 'seance', 0, 0); UPDATE seances SET questionnaire_id = 'q-essai' WHERE id = 's2'");
    await releverLesNotifications(env, Number(alertes[0].prevu_le) + 60_000);
    expect(base.query("SELECT cle_unicite, etat, motif FROM ordres WHERE sorte = 'notification.florent' ORDER BY cle_unicite")).toEqual([
      { cle_unicite: 'questionnaire_manquant:seance:s1', etat: 'fait', motif: null },
      { cle_unicite: 'questionnaire_manquant:seance:s2', etat: 'annule', motif: 'objet_change' },
    ]);
    expect(remis().map((m: any) => m.objet).join(' ')).toContain('Questionnaire de santé manquant');
  });
});

describe('le questionnaire manquant d’un stage (lot 5)', () => {
  it('une inscription active à un stage qui le demande, sans questionnaire : l’alerte de la veille', async () => {
    const debut = LUNDI_9H30;
    executer(base, `INSERT INTO evenements (id, nom, type, debut, fin, questionnaire_requis, created_at, updated_at)
      VALUES ('ev-q', 'Journée d’essai', 'respiration-holotropique', ${debut}, ${debut + 8 * HEURE}, 1, 0, 0),
             ('ev-sans', 'Méditation d’essai', 'meditation', ${debut}, ${debut + 2 * HEURE}, 0, 0, 0);
      INSERT INTO inscriptions (id, evenement_id, client_id, statut, reference, origine, created_at, updated_at)
      VALUES ('i-q', 'ev-q', 'c1', 'confirmee', 'ref-q', 'site', 0, 0), ('i-sans', 'ev-sans', 'c1', 'confirmee', 'ref-s', 'site', 0, 0)`);
    expect(await inscrireLesAlertesQuestionnaire(base, debut - 30 * HEURE)).toBe(1);
    expect(base.query("SELECT cle_unicite, objet_type FROM ordres WHERE sorte = 'notification.florent'"))
      .toEqual([{ cle_unicite: 'questionnaire_manquant:inscription:i-q', objet_type: 'inscription' }]);
  });
});

/**
 * Lot 9 du 13/12/2026, point 4 : « les rendez-vous repris de Calendly — l'import
 * marque-t-il les rappels déjà partis ? » Il n'a rien à marquer : une séance
 * importée n'inscrit AUCUN message, ni à l'import ni ensuite, quoi qu'il lui
 * arrive. Pas de doublon possible — mais pas de rappel non plus (écart à la SPEC
 * §14.9.1, au résumé).
 */
describe('les séances importées (lot 9)', () => {
  it('une séance importée à venir, de quelque type : aucun ordre — ni confirmation, ni rappel, ni questionnaire', async () => {
    seance('s-imp', { origine: 'import', type_seance_id: TYPES.breathwork });
    expect(await inscrireMessagesSeance(base, 's-imp', MAINTENANT)).toBe(0);
    executer(base, "UPDATE seances SET statut = 'annulee' WHERE id = 's-imp'");
    expect(await inscrireMessagesSeance(base, 's-imp', MAINTENANT)).toBe(0);
    expect(base.query("SELECT COUNT(*) AS n FROM ordres WHERE objet_id = 's-imp'")[0].n).toBe(0);
  });
});
