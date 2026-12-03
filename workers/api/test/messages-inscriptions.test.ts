/**
 * Les messages d'une inscription (lot 07) : la confirmation au paiement reçu, le
 * paiement en attente d'un virement, l'annulation ; le texte d'un évènement,
 * puis de son type, puis le commun ; « Écrire aux inscrits » et le journal.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { envPortes, executer, ficheEssai } from './helpers/portes';
import { MAINTENANT, HEURE } from './helpers/clients';
import { releverLesOrdres } from '../src/clients/ordres';
import { encaisserInscription, changerStatutInscription } from '../src/clients/evenements';
import { inscrireMessageInscription, messagesDeLEvenement, ecrireAuxInscrits, dates } from '../src/clients/messages-inscriptions';

let env: any;
let base: any;
let remis: any[];
const DEBUT = Date.UTC(2027, 5, 5, 8, 0);

beforeEach(() => {
  ({ env, base } = envPortes({
    ENVIRONNEMENT: 'recette', MAKE_WEBHOOK_MESSAGE_EMAIL: 'https://hook.example.org/essai', MAKE_SECRET: 'secret-make-essai',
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
  remis = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => { remis.push(JSON.parse(String(init.body))); return new Response('{}'); });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('les messages d’une inscription', () => {
  it('« du samedi 5 au dimanche 6 juin » ; un seul jour : « samedi 5 juin »', () => {
    expect(dates(DEBUT, DEBUT + 32 * HEURE)).toBe('du samedi 5 au dimanche 6 juin');
    expect(dates(DEBUT, DEBUT + HEURE)).toBe('samedi 5 juin');
  });

  it('recette 4 — par virement : « Paiement en attente » avec les coordonnées ; puis la confirmation au rapprochement du paiement', async () => {
    executer(base, `INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
      VALUES ('mp', 'mise_en_page', 'email', 'commun', 1, NULL, '{"coordonneesBancaires":"IBAN FR76 0000 · BIC TEST"}', 0, 0)`);
    await inscrireMessageInscription(base, 'inscription_paiement_attente', 'i1', MAINTENANT).run();
    await releverLesOrdres(env, MAINTENANT);
    expect(remis).toHaveLength(1);
    expect(remis[0].objet).toBe('[Recette] Votre place est gardée : Stage de printemps');
    expect(remis[0].texte).toContain('Coordonnées bancaires : IBAN FR76 0000 · BIC TEST');
    expect(remis[0].texte).toContain('virement de 240 €');
    expect(await encaisserInscription(base, 'i1', 'virement', MAINTENANT + HEURE)).toBe(true);
    await releverLesOrdres(env, MAINTENANT + HEURE);
    expect(remis.map((m) => m.objet)).toEqual(['[Recette] Votre place est gardée : Stage de printemps', '[Recette] Votre inscription : Stage de printemps']);
    expect(remis[1].texte).toContain('du samedi 5 au dimanche 6 juin, à Toulouse');
  });

  it('annulée : l’annulation, une fois', async () => {
    expect(await changerStatutInscription(base, 'i2', 'annulee', MAINTENANT)).toBe(true);
    expect(await changerStatutInscription(base, 'i2', 'annulee', MAINTENANT)).toBe(true);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis.map((m) => m.objet)).toEqual(['[Recette] Annulation : Stage de printemps']);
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
    expect(remis.map((m) => m.objet)).toEqual(['[Recette] Du format']);
    expect(base.query("SELECT motif FROM ordres WHERE objet_id = 'i3'")[0].motif).toBe('message_coupe');
    executer(base, `INSERT INTO messages_etats (cle, cible, etat, created_at, updated_at) VALUES ('inscription_annulation', 'evenement:ev1', 'adapte', 0, 0)`);
    executer(base, "UPDATE inscriptions SET statut = 'confirmee' WHERE id = 'i1'");
    await changerStatutInscription(base, 'i1', 'annulee', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis.map((m) => m.objet)).toEqual(['[Recette] Du format', "[Recette] De l'évènement"]);
  });

  it('la colonne « Stages » coupée : rien ne part, sauf pour un stage qui a son texte', async () => {
    executer(base, `INSERT INTO messages_etats (cle, cible, etat, created_at, updated_at) VALUES ('inscription_annulation', 'commun', 'off', 0, 0)`);
    await changerStatutInscription(base, 'i3', 'annulee', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    expect(remis).toHaveLength(0);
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
    expect(remis.map((m) => m.texte.split('\n')[0])).toEqual(['Bonjour Émilie,']);
    const vu = await messagesDeLEvenement(base, 'ev1');
    expect(vu!.envois.map((e) => [e.cle, e.personne.prenom, e.etat]).sort()).toEqual([
      ['evenement_infos', 'Paul', 'echec'], ['evenement_infos', 'Émilie', 'confie_a_make'],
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
