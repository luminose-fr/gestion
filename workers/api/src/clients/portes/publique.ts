/**
 * La porte publique, côté gestion : ce que gestion fait d'un envoi du site
 * (SPEC §14.5, §14.6 ; contrat §3).
 *
 * **Rien ici ne sait d'où vient l'envoi.** Une fonction reçoit l'envoi tel
 * qu'il est arrivé (`unknown`) et rend une réponse du contrat ; la phase S2b
 * l'enveloppera dans une entrée nommée (`PortePublique`), et la porte servira
 * la réponse. Une panne n'est pas une réponse : la fonction lève, et la porte
 * rendra un 5xx.
 *
 * **La porte n'apprend rien sur personne** (règle 4). Sur tous les chemins qui
 * enregistrent, la même réponse, la même lecture groupée, le même lot — mêmes
 * instructions, dont les conditions décident. Ce qui dépend de qui est la
 * personne — compléter sa fiche — se fait APRÈS la réponse (`suite`).
 */
import {
  OK, invalide, refuser, valider, champPiegeRempli, questionnaire as schemaQuestionnaire,
  lienQuestionnaire as schemaLien, type Reponse, type Identite, type Questionnaire, type QuestionnaireJoint,
} from '@luminose/contrat';
import type { Env } from '../../env';
import { newId } from '../../db';
import { baseClients, clientsReliee } from '../base';
import { secretDesPortes } from '../jetons';
import { jetonDeQuestionnaire, jetonSigneDeQuestionnaire, seanceAuLienValable, SEANCE_TEMOIN } from './lien';
import { decisionCommande, empreinteDe, lireCommande, reponseAuRejeu, type CommandeVue } from '../commandes';
import { ouvrirAlerte, alerteBorne } from '../alertes';
import { inscrireOrdre } from '../ordres';
import { inscrireAlerteQuestionnaire } from '../notifications';
import { colonnesConnues, connuDeLaLigne } from '../fiches';
import {
  insertionQuestionnaire, rattachementALaSeance, lireMemoireEnvoi, sansQuestionnaireDeCetEnvoi, questionnaireExiste,
  lotCompletionFiche, type QuestionnaireRecu,
} from '../sensible';

/** La réponse à rendre, et ce qui reste à faire après l'avoir rendue (`waitUntil` en S2b). */
export type Reception = { reponse: Reponse; suite: () => Promise<void> };

/** Un point d'accroche pour les tests : changer l'état entre la lecture et le lot. */
export type Crochets = { avantLeLot?: () => Promise<void> };

const RIEN = async () => {};

/** La borne de cette sorte de commande (un réglage). */
const BORNE = 'commandes_questionnaire_max_jour';

/** La date à Paris, `AAAA-MM-JJ`. */
const jourAParis = (instant: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(instant);

/** L'interrupteur : un réglage absent ferme la porte — c'est l'ouverture qui se déclare. */
const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";
const estOuverte = (r: D1Result) => Number((r.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) === 1;

/** Ce que la lecture groupée a vu. */
type Etat = { ouverte: boolean; commande: CommandeVue | null; memoire: { empreinte: string | null } | null; accordConnu: boolean };

/**
 * UN aller-retour, le même sur tous les chemins, référence ou non : l'interrupteur,
 * la commande de cette clé, le questionnaire de cet envoi, le texte de l'accord.
 * Le rattachement ne s'y lit pas : il se décide dans le lot.
 */
const lire = async (db: D1Database, cle: string, versionAccord: number): Promise<Etat> => {
  const [reglage, commande, memoire, accord] = await db.batch([
    db.prepare(INTERRUPTEUR),
    lireCommande(db, 'publique', cle),
    lireMemoireEnvoi(db, cle),
    lireAccordConnu(db, versionAccord),
  ]);
  const premiere = <T>(r: D1Result) => (r.results?.[0] as T | undefined) ?? null;
  return {
    ouverte: estOuverte(reglage),
    commande: premiere<CommandeVue>(commande),
    memoire: premiere<{ empreinte: string | null }>(memoire),
    accordConnu: premiere(accord) !== null,
  };
};

/** Une clé déjà vue — par sa commande, ou, après la purge, par le questionnaire qui garde son envoi. */
const rejeu = (etat: Etat, empreinte: string): Reponse | null => {
  if (etat.commande) return reponseAuRejeu(etat.commande, empreinte);
  if (etat.memoire) return etat.memoire.empreinte === empreinte ? OK : invalide();
  return null;
};

const nombreDeOui = (q: Pick<Questionnaire, 'reponses'>) => q.reponses.filter((r) => r.reponse.trim().toLowerCase() === 'oui').length;

/**
 * Le questionnaire reçu, mis en forme pour l'insertion. Partagé par l'envoi seul
 * (`questionnaire`) et par le questionnaire JOINT à une réservation ou à une
 * inscription (15/12/2026), qui désigne lui-même sa séance ou son évènement.
 */
export const recuDuQuestionnaire = (
  q: Omit<QuestionnaireJoint, 'identite'>,
  p: { empreinte: string; seanceCandidate: string | null; liensVersion: number | null; evenementCandidat: string | null; identite: Identite },
  maintenant: number,
): QuestionnaireRecu => ({
  id: newId(),
  envoiId: q.cle,
  envoiEmpreinte: p.empreinte,
  contexte: q.contexte,
  version: q.version,
  versionFormulaire: q.version_formulaire,
  // Seul un jeton valable désigne une séance ; la base dira, dans le lot,
  // si elle est encore à cette version et sans questionnaire.
  seanceCandidate: p.seanceCandidate,
  liensVersion: p.liensVersion,
  evenementCandidat: p.evenementCandidat,
  identite: JSON.stringify(p.identite),
  coordonnees: q.coordonnees ? JSON.stringify(q.coordonnees) : null,
  confiance: q.confiance ? JSON.stringify(q.confiance) : null,
  reponses: JSON.stringify({ questions: q.reponses, informations: q.informations ?? '' }),
  nbOui: nombreDeOui(q),
  dateNaissanceEnvoi: q.coordonnees?.date_naissance ?? null,
  accordVersion: q.accord.version,
  jourReception: jourAParis(maintenant),
  commandeId: newId(),
});

/**
 * Les instructions qui enregistrent un questionnaire : sa commande — qui décide,
 * sous la borne du jour ET `condition` —, lui, son rattachement à la séance,
 * l'accusé, l'alerte de Florent et les signalements. Joint à une réservation,
 * `condition` exige aussi que la réservation soit passée : les deux naissent
 * ensemble, ou rien.
 */
export const lotDuQuestionnaire = (
  db: D1Database, recu: QuestionnaireRecu, cle: string, empreinte: string, maintenant: number, condition: string,
  /** Joint, il n'a pas de borne à lui : celle de la réservation ou de l'inscription décide pour les deux. */
  joint = false,
): D1PreparedStatement[] => {
  const id = recu.id;
  const objet = { objetType: 'questionnaire', objetId: id };
  return [
    decisionCommande(db, {
      id: recu.commandeId, porte: 'publique', cle, sorte: 'questionnaire', ...objet,
      empreinte, recu: OK, borne: joint ? null : BORNE,
    }, maintenant, condition),
    insertionQuestionnaire(db, recu, maintenant),
    rattachementALaSeance(db, recu, maintenant),
    inscrireOrdre(db, {
      sorte: 'message.email', modeleCle: 'questionnaire_accuse', ...objet, prevuLe: maintenant, cleUnicite: `accuse:${id}`,
    }, maintenant, questionnaireExiste('?5')),
    // L'alerte de Florent (§14.6.4) : qu'il est arrivé, rien de ce qu'il dit. Joint à une
    // réservation ou une inscription, il est dit dans l'alerte de celle-ci (16/12/2026).
    ...(joint ? [] : [inscrireAlerteQuestionnaire(db, id, maintenant, questionnaireExiste('?5'))]),
    ouvrirAlerte(db, { sorte: 'a_rapprocher', ...objet }, maintenant, questionnaireExiste('?4', "q.rattachement = 'a_rapprocher'")),
    ouvrirAlerte(db, { sorte: 'a_revoir', ...objet }, maintenant, questionnaireExiste('?4', 'q.a_revoir = 1')),
    ouvrirAlerte(db, { sorte: 'second_questionnaire', ...objet }, maintenant,
      questionnaireExiste('?4', "q.rattachement = 'a_rapprocher' AND q.seance_id IS NOT NULL")),
  ];
};

/** L'accord de conservation de cette version est-il connu ? Une instruction, pour une lecture groupée. */
export const lireAccordConnu = (db: D1Database, version: number) =>
  db.prepare("SELECT 1 AS connu FROM textes_versions WHERE cle = 'accord_conservation' AND version = ?1").bind(version);

/** L'identité de la fiche liée à la séance d'un lien signé ; `null` si la fiche n'a pas d'e-mail, ou s'il n'y en a pas. */
const identiteDuLien = async (env: Env, db: D1Database, reference: string | undefined): Promise<Identite | null> => {
  const jeton = await jetonSigneDeQuestionnaire(env, reference);
  if (!jeton) return null;
  const c = await db.prepare('SELECT c.prenom, c.nom, c.email, c.telephone FROM seances s JOIN clients c ON c.id = s.client_id WHERE s.id = ?1')
    .bind(jeton.objet).first<{ prenom: string | null; nom: string | null; email: string | null; telephone: string | null }>();
  return c?.prenom?.trim() && c.email?.trim() ? { prenom: c.prenom, nom: c.nom ?? '', email: c.email, telephone: c.telephone } : null;
};

/**
 * Recevoir un questionnaire de santé (contrat §3.2, SPEC §14.6.1).
 *
 * Deux allers-retours à la base sur le chemin qui enregistre — la lecture
 * groupée, puis le lot —, trois quand la décision n'a rien écrit, quatre quand
 * c'est la borne (son alerte).
 */
export const questionnaire = async (env: Env, envoi: unknown, maintenant: number, crochets: Crochets = {}): Promise<Reception> => {
  // 1. Le contrat. Le champ piège rempli : une erreur visible, sans champ nommé.
  if (champPiegeRempli(envoi)) return { reponse: invalide(), suite: RIEN };
  const v = valider(schemaQuestionnaire, envoi);
  if (!v.valide) return { reponse: v.refus, suite: RIEN };
  const q = v.donnees;

  // 2. Sans secret ni base, rien ne peut s'enregistrer : une panne. Un code, jamais une valeur (règle 7).
  if (!secretDesPortes(env)) throw new Error('incident: portes_secret_absent');
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  const db = baseClients(env);

  const empreinte = await empreinteDe(env, q);
  const jeton = await jetonDeQuestionnaire(env, q.reference, maintenant);

  const etat = await lire(db, q.cle, q.accord.version);
  // 3. Coupée, la porte ne rend rien d'autre — même à une clé déjà vue.
  if (!etat.ouverte) return { reponse: refuser('ferme'), suite: RIEN };
  // 4. Une clé déjà vue : son reçu, ou invalide.
  const deja = rejeu(etat, empreinte);
  if (deja) return { reponse: deja, suite: RIEN };
  if (!etat.accordConnu) return { reponse: invalide(['accord.version']), suite: RIEN };

  // Ouvert par son lien, le site ne redemande pas l'identité que la fiche porte : elle se lit
  // sur la séance que le jeton signé désigne — même échu entre-temps, l'envoi n'est pas perdu.
  const identite = q.identite ?? await identiteDuLien(env, db, q.reference);
  if (!identite) return { reponse: invalide(['identite']), suite: RIEN };

  const recu = recuDuQuestionnaire(q, {
    empreinte, seanceCandidate: jeton?.objet ?? null, liensVersion: jeton?.version ?? null,
    evenementCandidat: q.evenement ?? null, identite,
  }, maintenant);
  const id = recu.id;

  await crochets.avantLeLot?.();

  // 7. Un seul lot, de même forme sur tous les chemins ; la commande décide (5 : la borne y est).
  const resultats = await db.batch(lotDuQuestionnaire(db, recu, q.cle, empreinte, maintenant, sansQuestionnaireDeCetEnvoi('?3')));

  if (resultats[0].meta.changes === 1) {
    // 8 et 9. La même réponse partout ; la fiche se complète après.
    return { reponse: OK, suite: () => completerLaFiche(db, id, maintenant) };
  }

  // La décision n'a rien écrit : la lecture dit pourquoi.
  const apres = await lire(db, q.cle, q.accord.version);
  const vu = rejeu(apres, empreinte);
  if (vu) return { reponse: vu, suite: RIEN };
  await alerteBorne(db, BORNE, maintenant).run();
  return { reponse: refuser('trop_de_demandes'), suite: RIEN };
};

/**
 * Vérifier le lien d'un questionnaire à l'ouverture de la page (SPEC §14.5,
 * §14.6.1, point 1 — décision du 27/11/2026).
 *
 * **Une lecture, pas une commande** : ni clé, ni ligne dans `commandes`, ni
 * compte dans la borne du jour. Rien n'est écrit.
 *
 * **Le même chemin pour tous les cas** (règle 4) : une lecture groupée unique
 * — l'interrupteur et la séance —, faite aussi quand le jeton est faux, sur un
 * identifiant témoin. Lien faux, échu, révoqué, séance annulée : le même
 * `lien_invalide`, après les mêmes instructions. Une séance qui a déjà son
 * questionnaire garde un lien valable : l'ouvrir ne le consomme pas.
 *
 * Un aller-retour à la base, deux instructions.
 */
export const verifierLienQuestionnaire = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(schemaLien, envoi);
  if (!v.valide) return v.refus;

  if (!secretDesPortes(env)) throw new Error('incident: portes_secret_absent');
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  const db = baseClients(env);

  const jeton = await jetonDeQuestionnaire(env, v.donnees.reference, maintenant);
  const [reglage, seance] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`SELECT 1 AS valable FROM seances s WHERE ${seanceAuLienValable('s', '?1', '?2')}`)
      .bind(jeton?.objet ?? SEANCE_TEMOIN, jeton?.version ?? 0),
  ]);
  if (!estOuverte(reglage)) return refuser('ferme');
  return (seance.results?.length ?? 0) > 0 ? OK : refuser('lien_invalide');
};

/**
 * L'état d'un lien de questionnaire (lot 8 du 13/12/2026, proposition à relire) :
 * la page du site l'appelle à l'ouverture, avant de montrer quoi que ce soit.
 *
 * Elle ne reçoit que la référence (le jeton lu après le `#`) : aucune identité,
 * ni dans l'adresse ni dans le corps — le schéma refuse tout autre champ. Elle ne
 * rend que l'état, sur une liste fermée, et ce que la fiche porte déjà, en oui ou non. Un jeton que gestion n'a pas signé reste
 * `lien_invalide` ; un jeton signé dit pourquoi il ne vaut plus, ce que celui qui
 * le tient sait déjà (c'est son lien, reçu par e-mail).
 *
 * La même lecture groupée que la vérification, faite aussi sur un identifiant
 * témoin quand le jeton est faux (règle 4) : l'interrupteur et la séance. Un
 * aller-retour à la base, deux instructions ; rien n'est écrit.
 */
export const etatLienQuestionnaire = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(schemaLien, envoi);
  if (!v.valide) return v.refus;
  if (!secretDesPortes(env)) throw new Error('incident: portes_secret_absent');
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  const db = baseClients(env);

  const jeton = await jetonSigneDeQuestionnaire(env, v.donnees.reference);
  const [reglage, seance] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`SELECT CASE WHEN ${seanceAuLienValable('s', '?1', '?2')} THEN 1 ELSE 0 END AS valable,
        CASE WHEN s.questionnaire_id IS NOT NULL THEN 1 ELSE 0 END AS rempli,
        CASE WHEN TRIM(COALESCE(c.prenom, '')) <> '' AND TRIM(COALESCE(c.email, '')) <> '' AND TRIM(COALESCE(c.telephone, '')) <> '' THEN 1 ELSE 0 END AS identite,
        ${colonnesConnues('?3')}
      FROM seances s LEFT JOIN clients c ON c.id = s.client_id WHERE s.id = ?1`)
      .bind(jeton?.objet ?? SEANCE_TEMOIN, jeton?.version ?? 0, maintenant),
  ]);
  if (!estOuverte(reglage)) return refuser('ferme');
  if (!jeton) return refuser('lien_invalide');
  const s = seance.results?.[0] as Record<string, string | number | null> | undefined;
  // Une séance effacée depuis : le lien ne mène plus nulle part, comme une séance annulée.
  if (!s || Number(s.valable) !== 1) return { ok: true, etat: 'revoque' };
  if (!(jeton.echeance > maintenant)) return { ok: true, etat: 'expire' };
  if (Number(s.rempli) === 1) return { ok: true, etat: 'deja_rempli' };
  // Ce que la fiche porte déjà : le site ne le redemande pas (Florent, 26/12/2026).
  const { adresse, pratique, profil, confiance } = connuDeLaLigne(s);
  return { ok: true, etat: 'valable', connu: { identite: Number(s.identite) === 1, adresse, deja_pratique: pratique, profil, confiance } };
};

/**
 * Compléter la fiche (§14.6.1, point 10) : en un lot, sans rien toucher de ce
 * qui est rempli. Rejouée, elle ne change rien ; jamais jouée — le Worker s'est
 * arrêté —, le passage planifié la reprend.
 */
export const completerLaFiche = async (db: D1Database, questionnaireId: string, maintenant: number): Promise<void> => {
  await db.batch(lotCompletionFiche(db, questionnaireId, maintenant));
};

/**
 * La condition qu'une réservation ou une inscription pose à sa propre décision
 * quand un questionnaire lui est joint : la clé de son envoi n'a jamais servi.
 * Sans elle, la séance pourrait naître et son questionnaire, déjà vu, non.
 */
export const envoiNeuf = (cle: string) => `NOT EXISTS (SELECT 1 FROM commandes WHERE porte = 'publique' AND cle = '${cle.replace(/[^A-Za-z0-9_-]/g, '')}')
  AND ${sansQuestionnaireDeCetEnvoi(`'${cle.replace(/[^A-Za-z0-9_-]/g, '')}'`)}`;
