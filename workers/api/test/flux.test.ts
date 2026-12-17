/**
 * La vue Flux (15/12/2026) : le référentiel confronté à ce qui s'exécute, le
 * recalcul des rappels déjà programmés, et l'état que l'écran lit.
 *
 * Le premier bloc est le garde-fou de « la vue ne ment jamais » : un message,
 * une alerte de Florent ou un délai ajouté au code sans sa place dans le Flux
 * fait échouer ce fichier — et réciproquement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  FLUX, ALERTES_FLUX, DELAIS_FLUX, LIMITES_FLUX, REGLAGES_DES_RAPPELS, effetsDuFlux, declencheursDuFlux, isoDeParis, type SorteSignalement,
} from '@luminose/pratique';
import { MESSAGES } from '../src/clients/messages';
import { REGLAGES_CONNUS } from '../src/clients/reservation';
import { inscrireMessagesSeance, rappelsDeLaSeance, reglagesDesRappels } from '../src/clients/messages-seances';
import { recalculerRappels, MOTIF_RECALCUL } from '../src/clients/rappels';
import { etatDuFlux, marquerVu, SIGNALEMENTS } from '../src/clients/flux';
import type { SorteAlerte } from '../src/clients/alertes';
import { envPortes, executer, ficheEssai, espionner } from './helpers/portes';
import { MAINTENANT, LUNDI_9H30, HEURE, TYPES } from './helpers/clients';
import { relierGoogle, brancherBrevo } from './helpers/services';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv } from './helpers/d1';

const JOUR = 24 * HEURE;

describe('le référentiel du Flux face à ce qui s’exécute', () => {
  const effets = effetsDuFlux().map((x) => x.effet);

  it('chaque message qui part seul a sa place dans le Flux, et le Flux n’en invente aucun', () => {
    const dansLeFlux = new Set(effets.filter((e) => e.message).map((e) => e.message));
    expect([...dansLeFlux].sort()).toEqual(MESSAGES.map((m) => m.cle).sort());
    for (const e of effets.filter((x) => x.message)) {
      expect(e.nature).toBe('message');
      const m = MESSAGES.find((x) => x.cle === e.message)!;
      // Un module n'emprunte que des canaux que le message a.
      for (const k of e.canaux ?? []) expect(m.canaux as readonly string[]).toContain(k);
    }
    // Chaque canal de chaque message apparaît sur au moins un module.
    for (const m of MESSAGES) for (const k of m.canaux) {
      expect(effets.some((e) => e.message === m.cle && e.canaux?.includes(k)), `${m.cle} par ${k}`).toBe(true);
    }
  });

  it('les dix alertes de Florent : celles des réglages, toutes sur un module, aucune de plus', () => {
    const reglees = REGLAGES_CONNUS.filter((k) => k.startsWith('alerte_')).sort();
    expect(ALERTES_FLUX.map((a) => a.cle).sort()).toEqual(reglees);
    expect([...new Set(effets.filter((e) => e.alerte).map((e) => e.alerte))].sort()).toEqual(reglees);
    for (const e of effets.filter((x) => x.alerte)) expect(e.nature).toBe('alerte');
  });

  it('chaque délai se règle dans le Flux, et seulement des réglages que la base connaît', () => {
    for (const k of DELAIS_FLUX) expect(REGLAGES_CONNUS as readonly string[]).toContain(k);
    const surUnModule = new Set(effets.flatMap((e) => e.delais ?? []));
    expect([...surUnModule].sort()).toEqual([...DELAIS_FLUX].sort());
    for (const k of REGLAGES_DES_RAPPELS) expect(DELAIS_FLUX as readonly string[]).toContain(k);
  });

  it('chaque limite se montre sur un module, et chaque borne du code est une limite (17/12/2026)', () => {
    const cles = LIMITES_FLUX.map((l) => l.cle).sort();
    for (const k of cles) expect(REGLAGES_CONNUS as readonly string[]).toContain(k);
    expect([...new Set(effets.flatMap((e) => e.limites ?? []))].sort()).toEqual(cles);
    // Une borne qu'on ajoute sans la montrer fait échouer ce test : son nom le trahit.
    const bornes = REGLAGES_CONNUS.filter((k) => /_max_jour$|_max_simultanes$|_site_max_evenement$/.test(k)).sort();
    expect(bornes).toEqual(cles);
  });

  it('les rappels qu’une séance inscrit à l’avance sont tous des modules à délai', () => {
    const r = reglagesDesRappels([]);
    const possibles = rappelsDeLaSeance({ id: 's', revision: 0, debut: LUNDI_9H30, montant_centimes: 1, etat_paiement: 'a_payer', questionnaire_id: null, questionnaire_requis: 1 }, r, MAINTENANT);
    for (const x of possibles) {
      expect(effets.some((e) => e.message === x.modele && e.canaux?.includes(x.canal) && (e.delais?.length ?? 0) > 0), `${x.modele} ${x.canal}`).toBe(true);
    }
  });

  it('les signalements : ceux que le serveur lit, tous rattachés à une étape, et de vraies sortes d’alerte', () => {
    const rattaches = new Set(declencheursDuFlux().flatMap((x) => x.declencheur.signalements ?? []));
    expect([...rattaches].sort()).toEqual([...SIGNALEMENTS].sort());
    const sortes: SorteAlerte[] = SIGNALEMENTS as SorteSignalement[] as SorteAlerte[];
    expect(sortes.length).toBe(SIGNALEMENTS.length);
  });

  it('des identifiants uniques ; quatre typologies', () => {
    const ids = [...effetsDuFlux().map((x) => x.effet.id), ...declencheursDuFlux().map((x) => x.declencheur.id)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(FLUX)).toEqual(['rdv', 'stages', 'ventes', 'tout']);
  });
});

// ─── Le recalcul des rappels ────────────────────────────────────────────────

describe('le recalcul des rappels déjà programmés', () => {
  let env: any;
  let base: any;
  const seance = (id: string, champs: Record<string, unknown> = {}) => {
    const l = { id, client_id: 'c1', type_seance_id: TYPES.seance, debut: LUNDI_9H30, duree_min: 90, occupe_jusqua: LUNDI_9H30 + 90 * 60_000,
      statut: 'prevue', etat_paiement: 'a_payer', origine: 'site', mode: 'sur_place', montant_centimes: 8000, created_at: 0, updated_at: 0, ...champs };
    base.query(`INSERT INTO seances (${Object.keys(l).join(', ')}) VALUES (${Object.keys(l).map(() => '?').join(', ')})`, ...Object.values(l));
  };
  const rappels = () => base.query(`SELECT cle_unicite, etat, prevu_le, motif FROM ordres
    WHERE modele_cle IN ('seance_rappel', 'seance_paiement_rappel', 'questionnaire_rappel') ORDER BY cle_unicite`) as { cle_unicite: string; etat: string; prevu_le: number; motif: string | null }[];
  const de = (cle: string) => rappels().find((r) => r.cle_unicite === cle)!;
  const regler = (cle: string, valeur: number) => executer(base, `UPDATE reglages SET valeur = ${valeur} WHERE cle = '${cle}'`);

  beforeEach(() => {
    ({ env, base } = envPortes());
    ficheEssai(base, 'c1');
  });

  it('un délai raccourci déplace les rappels prévus ; ceux qui sont partis ne bougent pas', async () => {
    seance('s1');
    seance('s2', { debut: LUNDI_9H30 + JOUR, occupe_jusqua: LUNDI_9H30 + JOUR + 90 * 60_000 });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    await inscrireMessagesSeance(base, 's2', MAINTENANT);
    expect(isoDeParis(de('seance_rappel:s1:0').prevu_le)).toBe('2027-01-08T08:00:00+01:00');
    executer(base, "UPDATE ordres SET etat = 'fait' WHERE cle_unicite = 'seance_rappel:s2:0'");

    regler('rappel_email_avant_h', 24);
    regler('rappel_heure', 18);
    const bilan = await recalculerRappels(base, MAINTENANT);
    expect(isoDeParis(de('seance_rappel:s1:0').prevu_le)).toBe('2027-01-10T18:00:00+01:00');
    expect(isoDeParis(de('sms:seance_rappel:s1:0').prevu_le)).toBe('2027-01-09T18:00:00+01:00');
    expect(de('seance_rappel:s2:0').etat).toBe('fait');
    expect(isoDeParis(de('seance_rappel:s2:0').prevu_le)).toBe('2027-01-09T08:00:00+01:00');
    expect(bilan.ajoutes).toBe(0);
    expect(bilan.deplaces).toBeGreaterThan(0);
    // Rejoué sans changement : rien ne bouge.
    expect(await recalculerRappels(base, MAINTENANT)).toEqual({ deplaces: 0, annules: 0, ajoutes: 0 });
  });

  it('coupé, le rappel s’annule ; rétabli, il revient — sans doublon', async () => {
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    regler('rappel_sms_avant_h', 0);
    expect((await recalculerRappels(base, MAINTENANT)).annules).toBe(1);
    expect(de('sms:seance_rappel:s1:0')).toMatchObject({ etat: 'annule', motif: MOTIF_RECALCUL });
    regler('rappel_sms_avant_h', 72);
    await recalculerRappels(base, MAINTENANT);
    expect(de('sms:seance_rappel:s1:0').etat).toBe('prevu');
    expect(isoDeParis(de('sms:seance_rappel:s1:0').prevu_le)).toBe('2027-01-08T08:00:00+01:00');
    expect(rappels().filter((r) => r.cle_unicite === 'sms:seance_rappel:s1:0')).toHaveLength(1);
  });

  it('un délai qui était coupé à l’inscription : le rappel s’ajoute, s’il reste le temps', async () => {
    regler('rappel_questionnaire_avant_h', 0);
    seance('s1', { type_seance_id: TYPES.breathwork });
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    expect(rappels().some((r) => r.cle_unicite.startsWith('questionnaire_rappel'))).toBe(false);
    regler('rappel_questionnaire_avant_h', 72);
    expect((await recalculerRappels(base, MAINTENANT)).ajoutes).toBe(1);
    expect(isoDeParis(de('questionnaire_rappel:s1:0').prevu_le)).toBe('2027-01-08T08:00:00+01:00');
  });

  it('un délai allongé au-delà de maintenant : le rappel part à la prochaine heure des rappels, plutôt que perdu', async () => {
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    // Quatre jours avant la séance (jeudi 7 janvier, 10 h UTC), on passe le rappel à une semaine.
    const jeudi = LUNDI_9H30 - 4 * JOUR + 1.5 * HEURE;
    regler('rappel_email_avant_h', 168);
    await recalculerRappels(base, jeudi);
    expect(isoDeParis(de('seance_rappel:s1:0').prevu_le)).toBe('2027-01-08T08:00:00+01:00');
  });

  it('une séance reprise de Notion, annulée, ou d’une révision passée : rien', async () => {
    seance('s1');
    await inscrireMessagesSeance(base, 's1', MAINTENANT);
    executer(base, "UPDATE seances SET revision = 1 WHERE id = 's1'");
    seance('s2', { origine: 'import', debut: LUNDI_9H30 + JOUR, occupe_jusqua: LUNDI_9H30 + JOUR + 1 });
    regler('rappel_email_avant_h', 24);
    const bilan = await recalculerRappels(base, MAINTENANT);
    // La révision 0 ne bouge pas (elle tombera à la remise) ; la révision 1 n'avait rien : ses rappels s'ajoutent.
    expect(isoDeParis(de('seance_rappel:s1:0').prevu_le)).toBe('2027-01-08T08:00:00+01:00');
    expect(de('seance_rappel:s1:1').etat).toBe('prevu');
    expect(rappels().some((r) => r.cle_unicite.includes(':s2:'))).toBe(false);
    expect(bilan.deplaces).toBe(0);
  });

  it('borné : le même nombre de requêtes pour une séance ou pour quarante', async () => {
    const compte = async (n: number) => {
      ({ env, base } = envPortes());
      ficheEssai(base, 'c1');
      for (let i = 0; i < n; i += 1) {
        seance(`s${i}`, { debut: LUNDI_9H30 + i * HEURE * 3, occupe_jusqua: LUNDI_9H30 + i * HEURE * 3 + 1 });
        await inscrireMessagesSeance(base, `s${i}`, MAINTENANT);
      }
      regler('rappel_email_avant_h', 24);
      const preparees = espionner(base);
      await recalculerRappels(base, MAINTENANT);
      return preparees.length;
    };
    expect(await compte(1)).toBe(await compte(40));
    expect(await compte(1)).toBeLessThanOrEqual(6);
  });

  it('la route des réglages recalcule quand un délai de rappel change, et seulement alors', async () => {
    const e: any = { ...makeEnv(), CLIENTS: base };
    seance('s1');
    await inscrireMessagesSeance(base, 's1', Date.now());
    const appeler = async (corps: unknown) => (await app.fetch(new Request('https://api.test/api/reservation/reglages', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(e, true) },
      body: JSON.stringify(corps),
    }), e)).json() as Promise<any>;
    expect((await appeler({ liste_attente_personnes_max: 4 })).rappels).toBeNull();
    const r = await appeler({ rappel_email_avant_h: 24 });
    expect(r.rappels).toMatchObject({ annules: 0 });
    expect(r.rappels.deplaces).toBe(1);
  });
});

// ─── L'état du Flux ─────────────────────────────────────────────────────────

describe('l’état que le Flux lit', () => {
  let env: any;
  let base: any;
  beforeEach(() => {
    ({ env, base } = envPortes({ ENVIRONNEMENT: 'recette', DETOURNEMENT_EMAIL: 'florent@example.org', DETOURNEMENT_SMS: '+33639980099' }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('sans Google ni Brevo, sans IBAN, envois retenus : tout est dit, à la source', async () => {
    executer(base, "UPDATE reglages SET valeur = 0 WHERE cle = 'envois_ouverts'");
    const e = await etatDuFlux(env, base, MAINTENANT);
    expect(e.envoisOuverts).toBe(false);
    expect(e.canaux.email).toBe('google_non_relie');
    expect(e.canaux.sms).toBe('brevo_cle_absente');
    expect(e.iban).toBe(false);
    expect(e.limites).toEqual({ email: false, sms: false });
  });

  it('reliés, un IBAN saisi, envois ouverts : plus rien n’attend', async () => {
    relierGoogle(env);
    brancherBrevo(env, base);
    const lue = base.query("SELECT corps, version FROM messages_modeles WHERE cle = 'mise_en_page' ORDER BY version DESC LIMIT 1")[0];
    base.query(`INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
      VALUES ('mep-iban', 'mise_en_page', 'email', 'commun', ?, NULL, ?, 0, 0)`, lue.version + 1, JSON.stringify({ ...JSON.parse(lue.corps), iban: 'FR7630006000011234567890189' }));
    executer(base, "INSERT INTO reglages (cle, valeur, created_at, updated_at) VALUES ('envois_ouverts', 1, 0, 0) ON CONFLICT(cle) DO UPDATE SET valeur = 1");
    const e = await etatDuFlux(env, base, MAINTENANT);
    expect(e).toMatchObject({ envoisOuverts: true, canaux: { email: null, sms: null }, iban: true });
  });

  it('un texte commun absent est nommé ; coupé pour tous, il ne l’est plus', async () => {
    executer(base, "UPDATE messages_modeles SET deleted_at = 1 WHERE cle = 'seance_rappel' AND canal = 'email' AND cible = 'commun'");
    expect((await etatDuFlux(env, base, MAINTENANT)).textesAbsents).toContain('seance_rappel');
    executer(base, "INSERT INTO messages_etats (cle, cible, etat, created_at, updated_at) VALUES ('seance_rappel', 'commun', 'off', 0, 0)");
    expect((await etatDuFlux(env, base, MAINTENANT)).textesAbsents).not.toContain('seance_rappel');
  });

  it('les signalements : la sorte, la date, ce que « Voir » ouvre — jamais un nom ; « Marquer comme vu » les résout', async () => {
    ficheEssai(base, 'c1');
    base.query(`INSERT INTO seances (id, client_id, type_seance_id, debut, duree_min, occupe_jusqua, statut, etat_paiement, origine, created_at, updated_at)
      VALUES ('s1', 'c1', ?, ?, 90, ?, 'prevue', 'a_payer', 'site', 0, 0)`, TYPES.seance, LUNDI_9H30, LUNDI_9H30 + 1);
    executer(base, `INSERT INTO alertes (id, sorte, objet_type, objet_id, resolue_le, created_at, updated_at) VALUES
      ('a1', 'conversion_non_importee', 'seance', 's1', NULL, 5, 5),
      ('a2', 'borne_atteinte', 'reglage', 'sms_max_jour', NULL, 6, 6),
      ('a3', 'a_rapprocher', 'seance', 's1', NULL, 7, 7)`);
    const { signalements } = await etatDuFlux(env, base, MAINTENANT);
    expect(signalements.map((s) => s.id)).toEqual(['a2', 'a1']);
    expect(signalements[1]).toEqual({ id: 'a1', sorte: 'conversion_non_importee', le: 5, typologie: 'rdv', voir: { espace: 'seance', id: 's1' }, quoi: null });
    expect(signalements[0].quoi).toBe('sms_max_jour');
    expect(JSON.stringify(signalements)).not.toContain('Émilie');
    expect(await marquerVu(base, 'a1', MAINTENANT)).toBe(true);
    expect(await marquerVu(base, 'a1', MAINTENANT)).toBe(false);
    // Une alerte d'Aujourd'hui ne se résout pas d'ici.
    expect(await marquerVu(base, 'a3', MAINTENANT)).toBe(false);
    expect((await etatDuFlux(env, base, MAINTENANT)).signalements.map((s) => s.id)).toEqual(['a2']);
  });
});
