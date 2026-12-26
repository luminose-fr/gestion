/**
 * Le règlement choisi d'une séance payante (Florent, 16/12/2026) : par carte tout de
 * suite, ou en espèces le jour même — jamais à distance. Le virement, dès que possible, se
 * choisit dans Gestion seulement (22/12/2026).
 * À travers la porte, comme le site l'appelle. Identités fictives seulement.
 */
import { chiffresDuTelephone } from '../src/clients/fiches';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { instantDuRappel } from '@luminose/pratique';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, MINUTE, TYPES, compter } from './helpers/clients';
import { envPortes, executer, ficheEssai, nouvelleCle, seanceEssai } from './helpers/portes';
import { PortePublique } from '../src/index';
import porte from '../../porte/src/index';
import { ATTENTE_CONFIRMATION_CARTE_MS, cleAlerteVirement, inscrireMessagesSeance, messageDeSeance, reglementDeLaSeance } from '../src/clients/messages-seances';
import { confirmerPaiement } from '../src/clients/paiements';
import { composerVirementAttendu, composerReservation } from '../src/clients/notifications';

const SITE = 'https://recette.luminose.fr';
const PAGE = 'https://essai-recette.luminose.fr/';
const LUNDI_ISO = '2027-01-11T09:30:00+01:00';
const LUNDI = Date.UTC(2027, 0, 11, 8, 30);
const OU = { recette: true, origine: 'https://gestion-recette.luminose.fr' };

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
const ADRESSE = { adresse: '1 rue des Lilas', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' };
const reserver = async (champs: Record<string, unknown> = {}) => {
  const r = await porte.fetch(new Request('https://api-recette.luminose.fr/v1/reservation', {
    method: 'POST', headers: { Origin: SITE, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cle: nouvelleCle(), type: 'seance', debut: LUNDI_ISO,
      identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '+33 6 39 98 00 01' },
      adresse: { adresse: '12 rue des Tilleuls', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' },
      conditions: { acceptees: true, version: 1 }, ...champs,
    }),
  }), envPorte());
  const corps = await r.json() as any;
  await Promise.all(attentes);
  attentes = [];
  return corps;
};
/** Le virement, choisi dans Gestion par Florent : le site ne le propose plus (22/12/2026). */
const parVirement = async () => {
  await reserver({ paiement: 'carte', adresse: ADRESSE });
  const { id } = laSeance();
  base.query("DELETE FROM ordres WHERE sorte = 'message.email'");
  base.query("UPDATE seances SET mode_paiement = 'virement' WHERE id = ?", id);
  await inscrireMessagesSeance(env.CLIENTS, String(id), MAINTENANT);
};
const laSeance = () => base.query("SELECT id, revision, mode_paiement, etat_paiement, created_at FROM seances WHERE origine = 'site'")[0];
const ordre = (cle: string) => base.query('SELECT prevu_le, etat FROM ordres WHERE cle_unicite = ?', cle)[0];

beforeEach(() => {
  ({ env, base } = envPortes({ PAGE_PAIEMENT: PAGE }));
  attentes = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MAINTENANT);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('à la réservation sur le site', () => {
  it('sans choix : comme avant — à payer, aucun règlement, pas de page de paiement', async () => {
    const r = await reserver();
    expect(r.ok).toBe(true);
    expect(r.paiement).toBeUndefined();
    expect(laSeance()).toMatchObject({ mode_paiement: null, etat_paiement: 'a_payer' });
  });

  it('par carte : la page de paiement de la séance, tout de suite ; l’e-mail attend un quart d’heure, le SMS non', async () => {
    const r = await reserver({ paiement: 'carte' });
    expect(r.paiement).toEqual({ mode: 'carte', url_paiement: expect.stringMatching(/^https:\/\/essai-recette\.luminose\.fr\/#paiement=/) });
    const s = laSeance();
    expect(s).toMatchObject({ mode_paiement: 'carte', etat_paiement: 'a_payer' });
    expect(ordre(`seance_confirmation:${s.id}:${s.revision}`).prevu_le).toBe(Number(s.created_at) + ATTENTE_CONFIRMATION_CARTE_MS);
    expect(ordre(`sms:seance_confirmation:${s.id}:${s.revision}`).prevu_le).toBe(MAINTENANT);
    // Le rappel de paiement reste, au délai d'une séance à payer.
    expect(ordre(`seance_paiement_rappel:${s.id}:${s.revision}`).prevu_le).toBe(instantDuRappel(LUNDI, 7, 8));
  });

  it('par carte, le rappel de paiement donne le lien, jamais l’IBAN (22/12/2026)', async () => {
    await reserver({ paiement: 'carte' });
    const s = laSeance();
    const m = await messageDeSeance(env, env.CLIENTS, `seance_paiement_rappel:${s.id}:${s.revision}`, MAINTENANT) as any;
    expect(m.valeurs.lien_paiement).toMatch(/^https:/);
    expect(m.valeurs.coordonnees_bancaires).toBe('');
  });

  it('par carte, payée avant le quart d’heure : la confirmation part au passage suivant', async () => {
    await reserver({ paiement: 'carte' });
    const s = laSeance();
    base.query(`INSERT INTO paiements (id, seance_id, prestataire, reference, statut, montant_centimes, devise, test, created_at, updated_at)
      VALUES ('p1', ?, 'stancer', 'pi_essai', 'cree', 8000, 'EUR', 1, 0, 0)`, s.id);
    const plusTard = MAINTENANT + 3 * MINUTE;
    expect(await confirmerPaiement(env.CLIENTS, { prestataire: 'stancer', reference: 'pi_essai', montantCentimes: 8000, devise: 'EUR', test: true }, plusTard)).toBe('confirme');
    expect(ordre(`seance_confirmation:${s.id}:${s.revision}`).prevu_le).toBe(plusTard);
    const m = await messageDeSeance(env, env.CLIENTS, `seance_confirmation:${s.id}:${s.revision}`, plusTard) as any;
    expect(m.valeurs.reglement).toBe('Votre règlement de 80 € est bien reçu, merci.');
    expect(m.valeurs.lien_paiement).toBe('');
    expect(m.valeurs.coordonnees_bancaires).toBe('');
  });

  it('un geste, une alerte : par carte, l’alerte de Florent attend le paiement, qui la fait partir et n’a pas la sienne', async () => {
    await reserver({ paiement: 'carte' });
    const s = laSeance();
    expect(ordre(`reservation:${s.id}`)).toEqual({ prevu_le: Number(s.created_at) + ATTENTE_CONFIRMATION_CARTE_MS, etat: 'prevu' });
    const avant = await composerReservation(env.CLIENTS, String(s.id), OU);
    expect(avant?.titre).toBe('[Recette] Nouvelle réservation : Séance, lun. 11 janv. à 9 h 30');
    expect(avant?.texteComplet).toContain('Règlement : Pas encore payé 80 € par carte');
    base.query(`INSERT INTO paiements (id, seance_id, prestataire, reference, statut, montant_centimes, devise, test, created_at, updated_at)
      VALUES ('p1', ?, 'stancer', 'pi_essai', 'cree', 8000, 'EUR', 1, 0, 0)`, s.id);
    const plusTard = MAINTENANT + 3 * MINUTE;
    expect(await confirmerPaiement(env.CLIENTS, { prestataire: 'stancer', reference: 'pi_essai', montantCentimes: 8000, devise: 'EUR', test: true }, plusTard)).toBe('confirme');
    expect(ordre(`reservation:${s.id}`).prevu_le).toBe(plusTard);
    expect(ordre('paiement:p1')).toBeUndefined();
    const apres = await composerReservation(env.CLIENTS, String(s.id), OU);
    expect(apres?.titre).toBe('[Recette] Nouvelle réservation, payée : Séance, lun. 11 janv. à 9 h 30');
    expect(apres?.texteComplet).toContain('Règlement : 80 €, payé par carte');
  });

  it('un paiement venu plus tard, l’alerte de la réservation partie : il a la sienne', async () => {
    await reserver({ paiement: 'carte' });
    const s = laSeance();
    base.query(`UPDATE ordres SET etat = 'fait' WHERE cle_unicite = ?`, `reservation:${s.id}`);
    base.query(`INSERT INTO paiements (id, seance_id, prestataire, reference, statut, montant_centimes, devise, test, created_at, updated_at)
      VALUES ('p1', ?, 'stancer', 'pi_essai', 'cree', 8000, 'EUR', 1, 0, 0)`, s.id);
    await confirmerPaiement(env.CLIENTS, { prestataire: 'stancer', reference: 'pi_essai', montantCentimes: 8000, devise: 'EUR', test: true }, MAINTENANT + 40 * MINUTE);
    expect(ordre('paiement:p1')).toMatchObject({ etat: 'prevu' });
  });

  it('le virement ne vient plus du site : refusé, rien n’est écrit (22/12/2026)', async () => {
    expect(await reserver({ paiement: 'virement', adresse: ADRESSE })).toEqual({ ok: false, motif: 'invalide', champs: ['paiement'] });
    expect(compter(base, 'seances')).toBe(0);
  });

  it('en espèces, l’alerte part tout de suite ; un virement choisi dans Gestion, elle le dit', async () => {
    await reserver({ paiement: 'especes', adresse: ADRESSE });
    const s = laSeance();
    expect(ordre(`reservation:${s.id}`).prevu_le).toBe(MAINTENANT);
    base.query("UPDATE seances SET mode_paiement = 'virement', etat_paiement = 'a_payer'");
    expect((await composerReservation(env.CLIENTS, String(s.id), OU))?.texteComplet).toContain('Règlement : 80 € par virement, attendu');
  });

  it('par virement : rappel à J-4 et non J-7, alerte de Florent à J-2', async () => {
    await parVirement();
    const s = laSeance();
    expect(s).toMatchObject({ mode_paiement: 'virement', etat_paiement: 'a_payer' });
    expect(ordre(`seance_paiement_rappel:${s.id}:${s.revision}`).prevu_le).toBe(instantDuRappel(LUNDI, 4, 8));
    expect(ordre(cleAlerteVirement(String(s.id), Number(s.revision))).prevu_le).toBe(instantDuRappel(LUNDI, 2, 8));
    // La confirmation donne les coordonnées, pas le lien ; la phrase dit le virement.
    const m = await messageDeSeance(env, env.CLIENTS, `seance_confirmation:${s.id}:${s.revision}`, MAINTENANT) as any;
    expect(m.valeurs.reglement).toBe('Le règlement de 80 € se fait par virement, dès que possible :');
    expect(m.valeurs.lien_paiement).toBe('');
    expect('coordonnees_bancaires' in m.valeurs).toBe(false);
    // Le rappel, lui, garde la carte en recours.
    const rappel = await messageDeSeance(env, env.CLIENTS, `seance_paiement_rappel:${s.id}:${s.revision}`, MAINTENANT) as any;
    expect(rappel.valeurs.lien_paiement).toMatch(/^https:\/\//);
  });

  it('l’alerte du virement : composée tant qu’il manque ; rien si la séance est payée', async () => {
    await parVirement();
    const s = laSeance();
    const j2 = instantDuRappel(LUNDI, 2, 8);
    const a = await composerVirementAttendu(env.CLIENTS, String(s.id), Number(s.revision), OU, j2);
    expect(a?.titre).toBe('[Recette] Virement à vérifier : Émilie Martin');
    expect(a?.texteComplet).toContain('80 €');
    expect(await composerVirementAttendu(env.CLIENTS, String(s.id), Number(s.revision) + 1, OU, j2)).toBeNull();
    base.query("UPDATE seances SET etat_paiement = 'payee'");
    expect(await composerVirementAttendu(env.CLIENTS, String(s.id), Number(s.revision), OU, j2)).toBeNull();
  });

  it('en espèces, sur place : en attente d’espèces, ni rappel de paiement ni alerte ; l’e-mail ne donne ni lien ni coordonnées', async () => {
    await reserver({ paiement: 'especes' });
    const s = laSeance();
    expect(s).toMatchObject({ mode_paiement: 'especes', etat_paiement: 'attente_especes' });
    expect(compter(base, 'ordres', "modele_cle = 'seance_paiement_rappel'")).toBe(0);
    expect(compter(base, 'ordres', "cle_unicite LIKE 'virement_attendu:%'")).toBe(0);
    const m = await messageDeSeance(env, env.CLIENTS, `seance_confirmation:${s.id}:${s.revision}`, MAINTENANT) as any;
    expect(m.valeurs).toMatchObject({
      montant: '', reglement: 'Le règlement se fait en espèces, le jour de la séance.', lien_paiement: '', coordonnees_bancaires: '', reglement_sur_place: '',
    });
  });

  it('une séance payante sans adresse que gestion ignore : refusée quel que soit le règlement ; avec, elle complète la fiche neuve', async () => {
    for (const paiement of ['carte', 'especes']) {
      expect(await reserver({ paiement, adresse: undefined })).toEqual({ ok: false, motif: 'invalide', champs: ['adresse'] });
    }
    expect(compter(base, 'seances')).toBe(0);
    expect((await reserver({ paiement: 'especes', adresse: ADRESSE })).ok).toBe(true);
    expect(base.query("SELECT adresse, code_postal, ville, pays FROM clients WHERE email = 'emilie.martin@example.org'")).toEqual([
      { adresse: '1 rue des Lilas', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' },
    ]);
  });

  it('une adresse reçue ne remplace jamais celle de la fiche ; une fiche qui l’a s’en passe, si le téléphone est le sien', async () => {
    expect((await reserver({ paiement: 'carte', adresse: undefined })).ok).toBe(false);
    expect((await reserver({ paiement: 'especes', adresse: ADRESSE })).ok).toBe(true);
    base.query("UPDATE clients SET adresse = '9 rue Autre', code_postal = '31000', ville = 'Toulouse' WHERE email = 'emilie.martin@example.org'");
    expect((await reserver({ paiement: 'especes', adresse: ADRESSE, debut: '2027-01-18T09:30:00+01:00' })).ok).toBe(true);
    expect(base.query("SELECT adresse, ville FROM clients WHERE email = 'emilie.martin@example.org'")).toEqual([{ adresse: '9 rue Autre', ville: 'Toulouse' }]);
    // Le même téléphone, écrit autrement : la fiche est reconnue, l'adresse n'est pas redemandée.
    expect((await reserver({ paiement: 'carte', adresse: undefined, debut: '2027-01-25T09:30:00+01:00',
      identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '06 39 98 00 01' } })).ok).toBe(true);
    // Un autre téléphone, ou aucun : l'adresse se redemande.
    expect(await reserver({ paiement: 'carte', adresse: undefined, debut: '2027-02-01T09:30:00+01:00',
      identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '06 00 00 00 00' } })).toEqual({ ok: false, motif: 'invalide', champs: ['adresse'] });
    expect(await reserver({ paiement: 'carte', adresse: undefined, debut: '2027-02-01T09:30:00+01:00',
      identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org' } })).toEqual({ ok: false, motif: 'invalide', champs: ['adresse'] });
  });

  it('POST /v1/adresse/connue : oui ou non, jamais l’adresse ; le téléphone est exigé', async () => {
    const connue = async (identite: Record<string, unknown>) => {
      const r = await porte.fetch(new Request('https://api-recette.luminose.fr/v1/adresse/connue', {
        method: 'POST', headers: { Origin: SITE, 'Content-Type': 'application/json' }, body: JSON.stringify({ identite }),
      }), envPorte());
      return r.json();
    };
    const emilie = { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '+33 6 39 98 00 01' };
    expect(await connue(emilie)).toEqual({ ok: true, a_demander: true, deja_pratique: false, profil_connu: false, confiance_connue: false });
    expect((await reserver({ paiement: 'especes', adresse: ADRESSE })).ok).toBe(true);
    expect(await connue(emilie)).toEqual({ ok: true, a_demander: false, deja_pratique: false, profil_connu: false, confiance_connue: false });
    expect(await connue({ ...emilie, telephone: '0639980001' })).toEqual({ ok: true, a_demander: false, deja_pratique: false, profil_connu: false, confiance_connue: false });
    expect(await connue({ ...emilie, telephone: '06 11 11 11 11' })).toEqual({ ok: true, a_demander: true, deja_pratique: false, profil_connu: false, confiance_connue: false });
    expect(await connue({ ...emilie, telephone: undefined })).toEqual({ ok: true, a_demander: true, deja_pratique: false, profil_connu: false, confiance_connue: false });
    expect(await connue({ ...emilie, prenom: 'Lucie' })).toEqual({ ok: true, a_demander: true, deja_pratique: false, profil_connu: false, confiance_connue: false });
    // Une fiche sans téléphone, née d'un achat de l'Oracle : l'adresse se demande une fois. Le
    // numéro reçu complète la fiche, et le parcours suivant ne la redemande plus (26/12/2026).
    executer(base, 'UPDATE clients SET telephone = NULL');
    expect(await connue(emilie)).toEqual({ ok: true, a_demander: true, deja_pratique: false, profil_connu: false, confiance_connue: false });
    expect((await reserver({ paiement: 'especes', adresse: ADRESSE, debut: '2027-01-18T09:30:00+01:00', identite: emilie })).ok).toBe(true);
    expect(await connue(emilie)).toEqual({ ok: true, a_demander: false, deja_pratique: false, profil_connu: false, confiance_connue: false });
    // Un numéro déjà posé ne change pas.
    expect((await reserver({ paiement: 'especes', adresse: ADRESSE, debut: '2027-01-25T09:30:00+01:00', identite: { ...emilie, telephone: '06 11 11 11 11' } })).ok).toBe(true);
    expect(await connue(emilie)).toEqual({ ok: true, a_demander: false, deja_pratique: false, profil_connu: false, confiance_connue: false });
  });

  it('POST /v1/adresse/connue : naissance et profession connues — les deux, une date exacte, majeure, et le bon téléphone', async () => {
    const emilie = { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '0639980001' };
    const profil = async (identite: Record<string, unknown> = emilie) => (await (await porte.fetch(new Request('https://api-recette.luminose.fr/v1/adresse/connue', {
      method: 'POST', headers: { Origin: SITE, 'Content-Type': 'application/json' }, body: JSON.stringify({ identite }),
    }), envPorte())).json() as { profil_connu: boolean }).profil_connu;
    ficheEssai(base, 'c1', { telephone: '+33 6 39 98 00 01', cle_client: 'emilie.martin@example.org emilie martin', date_naissance: '1985-03-14', profession: null });
    expect(await profil()).toBe(false);
    executer(base, "UPDATE clients SET profession = 'Menuisière'");
    expect(await profil()).toBe(true);
    expect(await profil({ ...emilie, telephone: '0611111111' })).toBe(false);
    executer(base, "UPDATE clients SET naissance_approx = 1");
    expect(await profil()).toBe(false);
    executer(base, "UPDATE clients SET naissance_approx = 0, date_naissance = '2010-03-14'");
    expect(await profil()).toBe(false);
  });

  it('un numéro français vaut le même, quelle que soit son écriture ; deux chiffres inversés, non', () => {
    for (const t of ['0639980001', '06 39 98 00 01', '06.39.98.00.01', '+33639980001', '+33 6 39 98 00 01', '+33 (0)6 39 98 00 01', '0033 6 39 98 00 01', '33639980001'])
      expect(chiffresDuTelephone(t), t).toBe('0639980001');
    expect(chiffresDuTelephone('0639890001')).not.toBe('0639980001');
    expect(chiffresDuTelephone('+32 470 12 34 56')).toBe('32470123456');
  });

  it('POST /v1/adresse/connue : a déjà pratiqué — un breathwork passé, ni annulé ni manqué, et le bon téléphone', async () => {
    const emilie = { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '0639980001' };
    const pratique = async (identite: Record<string, unknown> = emilie) => (await (await porte.fetch(new Request('https://api-recette.luminose.fr/v1/adresse/connue', {
      method: 'POST', headers: { Origin: SITE, 'Content-Type': 'application/json' }, body: JSON.stringify({ identite }),
    }), envPorte())).json() as { deja_pratique: boolean }).deja_pratique;
    ficheEssai(base, 'c1', { telephone: '+33 6 39 98 00 01', cle_client: 'emilie.martin@example.org emilie martin' });
    seanceEssai(base, 's1', 'c1', MAINTENANT - 90 * 24 * 60 * MINUTE);
    // Une autre séance n'est pas du breathwork ; une séance à venir, annulée ou manquée ne compte pas.
    expect(await pratique()).toBe(false);
    executer(base, `UPDATE seances SET statut = 'annulee', type_seance_id = '96477be8-8460-4874-bc12-723ca512f586'`);
    expect(await pratique()).toBe(false);
    executer(base, "UPDATE seances SET statut = 'absent'");
    expect(await pratique()).toBe(false);
    executer(base, "UPDATE seances SET statut = 'realisee'");
    expect(await pratique()).toBe(true);
    expect(await pratique({ ...emilie, telephone: '0611111111' })).toBe(false);
    // Un stage : passé, et de breathwork.
    executer(base, `DELETE FROM seances;
      INSERT INTO evenements (id, nom, type, debut, created_at, updated_at) VALUES ('ev1', 'Stage', 'respiration-holotropique', ${MAINTENANT + MINUTE * 60 * 24 * 900}, 0, 0);
      INSERT INTO inscriptions (id, evenement_id, client_id, statut, reference, origine, created_at, updated_at) VALUES ('i1', 'ev1', 'c1', 'confirmee', 'R1', 'import', 0, 0)`);
    expect(await pratique()).toBe(false);
    executer(base, `UPDATE evenements SET debut = ${MAINTENANT - MINUTE * 60 * 24 * 90}`);
    expect(await pratique()).toBe(true);
    executer(base, "UPDATE evenements SET type = 'meditation'");
    expect(await pratique()).toBe(false);
  });

  it('une séance offerte : ni adresse, ni règlement', async () => {
    const r = await reserver({ type: 'rencontre', debut: '2026-12-07T14:00:00+01:00', paiement: 'carte', adresse: undefined });
    expect(r.ok).toBe(true);
  });

  it('en espèces, à distance : refusé, rien n’est écrit', async () => {
    expect(await reserver({ type: 'seance_distance', paiement: 'especes' })).toEqual({ ok: false, motif: 'invalide', champs: ['paiement'] });
    expect(compter(base, 'seances')).toBe(0);
    expect(compter(base, 'commandes')).toBe(0);
  });

  it('une séance offerte : le choix est ignoré', async () => {
    const r = await reserver({ type: 'rencontre', debut: '2026-12-07T14:00:00+01:00', paiement: 'carte' });
    expect(r.ok).toBe(true);
    expect(r.paiement).toBeUndefined();
    expect(laSeance()).toMatchObject({ mode_paiement: null });
  });
});

describe('changer de règlement après la réservation (21/12/2026)', () => {
  const appeler = async (chemin: string, corps: Record<string, unknown>) => {
    const r = await porte.fetch(new Request(`https://api-recette.luminose.fr${chemin}`, {
      method: 'POST', headers: { Origin: SITE, 'Content-Type': 'application/json' }, body: JSON.stringify(corps),
    }), { ...envPorte(), LIMITE_PAIEMENTS: libre } as any);
    const corpsLu = await r.json() as any;
    await Promise.all(attentes);
    attentes = [];
    return corpsLu;
  };
  const jetonDe = (url: string) => /#paiement=(.+)$/.exec(url)![1];

  it('aux espèces, sur place : la confirmation et l’alerte partent tout de suite, le rappel de paiement disparaît', async () => {
    const r = await reserver({ paiement: 'carte' });
    const s = laSeance();
    const plusTard = MAINTENANT + 2 * MINUTE;
    vi.setSystemTime(plusTard);
    expect(await appeler('/v1/paiement-seance/reglement', { jeton: jetonDe(r.paiement.url_paiement), paiement: 'especes' }))
      .toEqual({ ok: true, paiement: 'especes' });
    expect(laSeance()).toMatchObject({ mode_paiement: 'especes', etat_paiement: 'attente_especes' });
    expect(compter(base, 'ordres', "modele_cle = 'seance_paiement_rappel'")).toBe(0);
    expect(ordre(`seance_confirmation:${s.id}:${s.revision}`).prevu_le).toBe(plusTard);
    expect(ordre(`reservation:${s.id}`).prevu_le).toBe(plusTard);
    // Redemandé (double clic) : la même réponse. Vers le virement : refusé, il ne se choisit plus sur le site.
    expect(await appeler('/v1/paiement-seance/reglement', { jeton: jetonDe(r.paiement.url_paiement), paiement: 'especes' }))
      .toEqual({ ok: true, paiement: 'especes' });
    expect(await appeler('/v1/paiement-seance/reglement', { jeton: jetonDe(r.paiement.url_paiement), paiement: 'virement' }))
      .toMatchObject({ ok: false, motif: 'invalide' });
  });

  it('une séance déjà payée par carte, ou un jeton faux : refusé, rien ne change', async () => {
    const r = await reserver({ paiement: 'carte' });
    const s = laSeance();
    base.query(`INSERT INTO paiements (id, seance_id, prestataire, reference, statut, montant_centimes, devise, test, created_at, updated_at)
      VALUES ('p1', ?, 'stancer', 'pi_essai', 'reussi', 8000, 'EUR', 1, 0, 0)`, s.id);
    expect(await appeler('/v1/paiement-seance/reglement', { jeton: jetonDe(r.paiement.url_paiement), paiement: 'especes' }))
      .toEqual({ ok: false, motif: 'lien_invalide' });
    expect(laSeance()).toMatchObject({ mode_paiement: 'carte' });
    expect(await appeler('/v1/paiement-seance/reglement', { jeton: 'abc.def', paiement: 'especes' }))
      .toEqual({ ok: false, motif: 'lien_invalide' });
  });
});

describe('ce que le message dit du règlement', () => {
  const x = (champs: Partial<Parameters<typeof reglementDeLaSeance>[0]>) => reglementDeLaSeance({
    modele: 'seance_confirmation', modePaiement: null, origine: 'console', etatPaiement: 'a_payer', paye: false, montant: '80 €', surPlace: true, ...champs,
  });

  it('sans choix : la carte, et les espèces sur place ; plus d’IBAN (24/12/2026)', () => {
    expect(x({})).toEqual({ phrase: 'Le règlement de 80 € se fait par carte, en ligne, dès maintenant :', lien: true, virement: false, surPlace: true });
    expect(x({ surPlace: false }).surPlace).toBe(false);
  });
  it('par carte : le lien ; depuis le site, la carte n’a pas abouti ; posé par Florent, le lien à suivre', () => {
    expect(x({ modePaiement: 'carte', origine: 'site' })).toMatchObject({ lien: true, virement: false, surPlace: false });
    expect(x({ modePaiement: 'carte', origine: 'site' }).phrase).toContain('n’a pas abouti');
    expect(x({ modePaiement: 'carte' }).phrase).toBe('Le règlement de 80 € se fait par carte, en ligne, dès maintenant :');
    // Le rappel aussi : le lien seul (Florent, 22/12/2026).
    expect(x({ modePaiement: 'carte', modele: 'seance_paiement_rappel' })).toMatchObject({ lien: true, virement: false });
  });
  it('en espèces : jamais le montant, même réglé (Florent, 24/12/2026)', () => {
    expect(x({ modePaiement: 'especes' }).phrase).toBe('Le règlement se fait en espèces, le jour de la séance.');
    expect(x({ modePaiement: 'especes', paye: true }).phrase).toBe('Votre règlement est bien reçu, merci.');
  });
  it('offerte, sans montant : rien', () => {
    expect(x({ etatPaiement: 'offerte' }).phrase).toBe('');
    expect(x({ montant: '' }).lien).toBe(false);
  });
});
