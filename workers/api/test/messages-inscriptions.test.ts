/**
 * Les messages d'une inscription (lot 07) : la confirmation au paiement reçu, le
 * paiement en attente d'un virement, l'annulation ; le texte d'un évènement,
 * puis de son type, puis le commun ; « Écrire aux inscrits » et le journal.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { envPortes, executer, ficheEssai, questionnaireDuStage } from './helpers/portes';
import { MAINTENANT, HEURE } from './helpers/clients';
import { releverLesOrdres } from '../src/clients/ordres';
import { relierGoogle, simulerServices } from './helpers/services';
import { encaisserInscription, changerStatutInscription } from '../src/clients/evenements';
import { inscrireMessageInscription, messagesDeLEvenement, ecrireAuxInscrits, dates } from '../src/clients/messages-inscriptions';
import { lireAujourdhui } from '../src/clients/aujourdhui';

let env: any;
let base: any;
let services: ReturnType<typeof simulerServices>;
let depuis = 0;
const remis = () => services.messages().slice(depuis);
const DEBUT = Date.UTC(2027, 5, 5, 8, 0);

beforeEach(() => {
  ({ env, base } = envPortes({
    ENVIRONNEMENT: 'recette',
    DETOURNEMENT_EMAIL: 'florent@example.org',
  }));
  ficheEssai(base, 'c1', { email: 'emilie.martin@example.org' });
  ficheEssai(base, 'c2', { prenom: 'Paul', nom: 'Mercier', nom_recherche: 'paul mercier', email: 'paul.mercier@example.org' });
  executer(base, `INSERT INTO evenements (id, nom, type, debut, fin, ville, places_totales, prix_centimes, created_at, updated_at)
    VALUES ('ev1', 'Stage de printemps', 'respiration-holotropique', ${DEBUT}, ${DEBUT + 32 * HEURE}, 'Toulouse', 12, 24000, 0, 0);
    INSERT INTO evenements (id, nom, type, debut, ville, places_totales, prix_centimes, created_at, updated_at)
    VALUES ('ev2', 'Méditation du soir', 'meditation', ${DEBUT}, 'Toulouse', 12, 2000, 0, 0);
    INSERT INTO inscriptions (id, evenement_id, client_id, statut, mode_paiement, retenue_jusqua, reference, origine, created_at, updated_at)
    VALUES ('i1', 'ev1', 'c1', 'retenue', 'virement', ${MAINTENANT + 168 * HEURE}, 'R1', 'console', 0, 0),
           ('i2', 'ev1', 'c2', 'confirmee', NULL, NULL, 'R2', 'console', 0, 0),
           ('i3', 'ev2', 'c1', 'confirmee', NULL, NULL, 'R3', 'console', 0, 0)`);
  relierGoogle(env);
  services = simulerServices();
  depuis = 0;
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('les messages d’une inscription', () => {
  it('« du samedi 5 au dimanche 6 juin » ; un seul jour : « samedi 5 juin »', () => {
    expect(dates(DEBUT, DEBUT + 32 * HEURE)).toBe('du samedi 5 au dimanche 6 juin');
    expect(dates(DEBUT, DEBUT + HEURE)).toBe('samedi 5 juin');
  });

  it('un stage gratuit ne dit pas « j’ai bien reçu votre paiement » (25/12/2026)', async () => {
    executer(base, `UPDATE evenements SET prix_centimes = 0 WHERE id = 'ev2'`);
    await inscrireMessageInscription(base, 'inscription_confirmation', 'i3', MAINTENANT).run();
    await releverLesOrdres(env, MAINTENANT);
    expect(remis()).toHaveLength(1);
    expect(remis()[0].texte).toContain('Votre inscription à « Méditation du soir »');
    expect(remis()[0].texte).not.toContain('paiement');

    executer(base, `UPDATE evenements SET prix_centimes = 2000 WHERE id = 'ev2';
      INSERT INTO paiements (id, inscription_id, prestataire, reference, montant_centimes, statut, created_at, updated_at)
      VALUES ('p1', 'i3', 'stancer', 'pi-i3', 2000, 'reussi', 0, 0)`);
    await inscrireMessageInscription(base, 'inscription_confirmation', 'i3', MAINTENANT, '1', 2).run();
    await releverLesOrdres(env, MAINTENANT);
    expect(remis()[1].texte).toContain('J’ai bien reçu votre paiement.\n\nVotre inscription à « Méditation du soir »');
  });

  it('l’entretien préalable : dit à une première fois, tu à qui a déjà pratiqué, sous condition sans questionnaire (26/12/2026)', async () => {
    const confirmation = async (n: number) => {
      await inscrireMessageInscription(base, 'inscription_confirmation', 'i2', MAINTENANT, '1', n).run();
      await releverLesOrdres(env, MAINTENANT);
      return remis().at(-1)!.texte;
    };
    executer(base, "UPDATE evenements SET prix_centimes = 0 WHERE id = 'ev1'");
    // Un stage sans questionnaire de santé : pas de breathwork, rien à en dire.
    expect(await confirmation(1)).not.toContain('entretien');
    executer(base, "UPDATE evenements SET questionnaire_requis = 1 WHERE id = 'ev1'");
    expect(await confirmation(2)).toContain('Si vous n’avez jamais fait de breathwork holotropique avec moi, un entretien préalable est nécessaire');
    questionnaireDuStage(base, 'q1', 'i2', 'complet');
    expect(await confirmation(3)).toContain('confirmée.\n\nCe sera votre premier breathwork holotropique avec moi : un entretien préalable est nécessaire avant le stage, sauf si nous l’avons déjà fait.');
    questionnaireDuStage(base, 'q2', 'i2', 'suivi');
    expect(await confirmation(4)).not.toContain('entretien');
  });

  it('0037 : un texte enregistré avec l’apostrophe droite est changé lui aussi, une seule fois', () => {
    executer(base, `INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
      VALUES ('m3', 'inscription_confirmation', 'email', 'commun', 8, 'O', 'Bonjour,\n\nJ''ai bien reçu votre paiement : votre inscription à « {{evenement}} » est confirmée.', 0, 0)`);
    const migration = readFileSync(join(import.meta.dirname, '..', 'migrations-clients', '0037_stage_gratuit_apostrophe.sql'), 'utf8');
    executer(base, migration);
    executer(base, migration);
    expect(base.query("SELECT version, corps FROM messages_modeles WHERE cle = 'inscription_confirmation' AND version > 8"))
      .toEqual([{ version: 9, corps: 'Bonjour,\n\n{{paiement_recu}}\n\nVotre inscription à « {{evenement}} » est confirmée.' }]);
  });

  it('garde-fou du 06/12 : sans IBAN, « Paiement en attente » ne part pas, attend dans « À traiter », puis part quand l’IBAN est saisi', async () => {
    await inscrireMessageInscription(base, 'inscription_paiement_attente', 'i1', MAINTENANT).run();
    await inscrireMessageInscription(base, 'inscription_annulation', 'i1', MAINTENANT).run();
    await releverLesOrdres(env, MAINTENANT);
    // Le message du virement est tenu à l'écart ; les autres passent (ici, l'annulation s'annule d'elle-même).
    expect(remis()).toHaveLength(0);
    expect(base.query("SELECT etat, motif FROM ordres WHERE modele_cle = 'inscription_paiement_attente'"))
      .toEqual([{ etat: 'prevu', motif: 'coordonnees_bancaires_absentes' }]);
    const vu = await lireAujourdhui(base, MAINTENANT, MAINTENANT + 24 * HEURE, MAINTENANT);
    expect(vu.virementsEnAttente.map((v) => [v.id, v.evenement])).toEqual([['i1', 'Stage de printemps']]);

    executer(base, `INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
      VALUES ('mp', 'mise_en_page', 'email', 'commun', 1, NULL, '{"iban":"FR76 3000 6000 0112 3456 7890 189","bic":"AGRIFRPP"}', 0, 0)`);
    await releverLesOrdres(env, MAINTENANT + HEURE);
    expect(remis().map((m) => m.objet)).toEqual(['[Recette] Votre place est gardée : Stage de printemps']);
    const apres = await lireAujourdhui(base, MAINTENANT, MAINTENANT + 24 * HEURE, MAINTENANT + HEURE);
    expect(apres.virementsEnAttente).toEqual([]);
  });

  it('sans IBAN, les autres messages partent, sans la ligne du virement', async () => {
    executer(base, `INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
      VALUES ('t-relance', 'inscription_relance', 'email', 'commun', 9, 'Rappel', 'Bonjour {{prenom}},

{{faits}}

Par virement : {{coordonnees_bancaires}}
À bientôt.', 0, 0)`);
    await inscrireMessageInscription(base, 'inscription_relance', 'i1', MAINTENANT).run();
    await releverLesOrdres(env, MAINTENANT);
    expect(remis()).toHaveLength(1);
    expect(remis()[0].texte).not.toMatch(/virement/i);
    expect(remis()[0].texte).toContain('Évènement : Stage de printemps\nDate : Du samedi 5 au dimanche 6 juin\nLieu : Toulouse\nReste à payer : 240 €');
  });

  it.each(['inscription_paiement_carte', 'inscription_relance'] as const)('par carte, %s ne donne pas l’IBAN ; par virement, le rappel le garde (22/12/2026)', async (cle) => {
    executer(base, `INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
      VALUES ('mp', 'mise_en_page', 'email', 'commun', 1, NULL, '{"iban":"FR76 3000 6000 0112 3456 7890 189","bic":"AGRIFRPP"}', 0, 0)`);
    executer(base, "UPDATE inscriptions SET statut = 'retenue', mode_paiement = 'carte' WHERE id = 'i1'");
    await inscrireMessageInscription(base, cle, 'i1', MAINTENANT).run();
    await releverLesOrdres(env, MAINTENANT);
    expect(remis()).toHaveLength(1);
    expect(remis()[0].texte).not.toMatch(/virement|IBAN/i);
    expect(remis()[0].html).not.toMatch(/virement|FR76/i);
    if (cle !== 'inscription_relance') return;
    executer(base, `UPDATE inscriptions SET statut = 'retenue', mode_paiement = 'virement', retenue_jusqua = ${MAINTENANT + 168 * HEURE} WHERE id = 'i2'`);
    await inscrireMessageInscription(base, cle, 'i2', MAINTENANT).run();
    await releverLesOrdres(env, MAINTENANT);
    expect(remis()[1].texte).toContain('IBAN : FR76 3000 6000 0112 3456 7890 189');
  });

  it('recette 4 — par virement : « Paiement en attente » avec les coordonnées ; puis la confirmation au rapprochement du paiement', async () => {
    executer(base, `INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
      VALUES ('mp', 'mise_en_page', 'email', 'commun', 1, NULL, '{"iban":"FR76 3000 6000 0112 3456 7890 189","bic":"AGRIFRPP"}', 0, 0)`);
    await inscrireMessageInscription(base, 'inscription_paiement_attente', 'i1', MAINTENANT).run();
    await releverLesOrdres(env, MAINTENANT);
    expect(remis()).toHaveLength(1);
    expect(remis()[0].objet).toBe('[Recette] Votre place est gardée : Stage de printemps');
    // La ligne des coordonnées devient l'encadré du virement (06/12/2026) : IBAN, BIC, objet.
    expect(remis()[0].texte).toContain('Par virement\nIBAN : FR76 3000 6000 0112 3456 7890 189\nBIC : AGRIFRPP\nObjet du virement : ');
    expect(remis()[0].html).toMatch(/<span[^>]*>FR76 3000 6000 0112 3456 7890 189<\/span> · BIC /);
    expect(remis()[0].texte).toContain('virement de 240 €');
    expect(await encaisserInscription(base, 'i1', 'virement', MAINTENANT + HEURE)).toBe(true);
    await releverLesOrdres(env, MAINTENANT + HEURE);
    expect(remis().map((m) => m.objet)).toEqual(['[Recette] Votre place est gardée : Stage de printemps', '[Recette] Votre inscription : Stage de printemps']);
    expect(remis()[1].texte).toContain('du samedi 5 au dimanche 6 juin, à Toulouse');
  });

  it('annulée : l’annulation, une fois', async () => {
    expect(await changerStatutInscription(base, 'i2', 'annulee', MAINTENANT)).toBe(true);
    expect(await changerStatutInscription(base, 'i2', 'annulee', MAINTENANT)).toBe(true);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis().map((m) => m.objet)).toEqual(['[Recette] Annulation : Stage de printemps']);
  });

  it('le texte de l’évènement, sinon celui de son type, sinon le commun ; coupé pour un type : rien', async () => {
    executer(base, `INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at) VALUES
      ('f1', 'inscription_annulation', 'email', 'format:respiration-holotropique', 1, 'Du format', 'x', 0, 0),
      ('e1', 'inscription_annulation', 'email', 'evenement:ev1', 1, 'De l''évènement', 'x', 0, 0);
      INSERT INTO messages_etats (cle, cible, etat, created_at, updated_at) VALUES
      ('inscription_annulation', 'format:respiration-holotropique', 'adapte', 0, 0),
      ('inscription_annulation', 'format:meditation', 'off', 0, 0)`);
    await changerStatutInscription(base, 'i2', 'annulee', MAINTENANT);
    await changerStatutInscription(base, 'i3', 'annulee', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    // L'évènement a un texte, mais n'est pas « adapté » : c'est celui du format qui part.
    expect(remis().map((m) => m.objet)).toEqual(['[Recette] Du format']);
    expect(base.query("SELECT motif FROM ordres WHERE objet_id = 'i3'")[0].motif).toBe('message_coupe');
    executer(base, `INSERT INTO messages_etats (cle, cible, etat, created_at, updated_at) VALUES ('inscription_annulation', 'evenement:ev1', 'adapte', 0, 0)`);
    executer(base, "UPDATE inscriptions SET statut = 'confirmee' WHERE id = 'i1'");
    await changerStatutInscription(base, 'i1', 'annulee', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis().map((m) => m.objet)).toEqual(['[Recette] Du format', "[Recette] De l'évènement"]);
  });

  it('la colonne « Stages » coupée : rien ne part, sauf pour un stage qui a son texte', async () => {
    executer(base, `INSERT INTO messages_etats (cle, cible, etat, created_at, updated_at) VALUES ('inscription_annulation', 'commun', 'off', 0, 0)`);
    await changerStatutInscription(base, 'i3', 'annulee', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis()).toHaveLength(0);
    expect(base.query("SELECT motif FROM ordres WHERE objet_id = 'i3'")[0].motif).toBe('message_coupe');
    expect((await messagesDeLEvenement(base, 'ev2'))!.automatiques.find((a) => a.cle === 'inscription_annulation')!.source).toBe('off');
  });

  it('« Écrire aux inscrits » : une version, un e-mail par inscrit vivant ; le journal et le brouillon du stage suivant', async () => {
    const fait = await ecrireAuxInscrits(base, 'ev1', 'Infos pratiques', 'Bonjour {{prenom}},\n\nRendez-vous {{dates}}.', 0, MAINTENANT);
    expect(fait).toEqual({ version: 1, inscrits: 2 });
    // La même version lue une seconde fois : refusée, rien n'est envoyé deux fois.
    expect(await ecrireAuxInscrits(base, 'ev1', 'Infos pratiques', 'autre', 0, MAINTENANT)).toBeNull();
    executer(base, "UPDATE ordres SET etat = 'echec', motif = 'adresse_refusee' WHERE objet_id = 'i2'");
    await releverLesOrdres(env, MAINTENANT);
    expect(remis().map((m) => m.texte.split('\n')[0])).toEqual(['Bonjour Émilie,']);
    const vu = await messagesDeLEvenement(base, 'ev1');
    expect(vu!.envois.map((e) => [e.cle, e.personne.prenom, e.etat]).sort()).toEqual([
      ['evenement_infos', 'Paul', 'echec'], ['evenement_infos', 'Émilie', 'fait'],
    ]);
    expect(vu!.automatiques.map((a) => [a.cle, a.source])).toEqual([
      ['inscription_confirmation', 'commun'], ['inscription_paiement_attente', 'commun'], ['inscription_paiement_carte', 'commun'],
      ['inscription_relance', 'commun'], ['inscription_annulation', 'commun'],
    ]);
    expect(vu!.infos).toMatchObject({ objet: 'Infos pratiques', depuisUnAutre: false, version: 1 });
    // Un autre stage du même type part du dernier envoi.
    executer(base, `INSERT INTO evenements (id, nom, type, debut, places_totales, created_at, updated_at)
      VALUES ('ev3', 'Stage d’été', 'respiration-holotropique', ${DEBUT + 1000 * HEURE}, 12, 0, 0)`);
    expect((await messagesDeLEvenement(base, 'ev3'))!.infos).toMatchObject({ objet: 'Infos pratiques', depuisUnAutre: true, version: 0 });
    expect((await messagesDeLEvenement(base, 'ev2'))!.infos).toMatchObject({ objet: '', version: 0 });
  });
});
