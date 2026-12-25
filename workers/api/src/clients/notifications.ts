/**
 * Les alertes de Florent (contrat §4.1, ordre `notification.florent` ; SPEC
 * §14.6.4) : ce qui arrive sans lui, il l'apprend par e-mail, sur son iPhone,
 * ou les deux — à chaque évènement son réglage (demandes du 29/11 et du
 * 01/12/2026).
 *
 *   - `reservation:<séance>` — une réservation faite sur le site ;
 *   - `inscription:<inscription>` — une inscription à un stage faite sur le site (16/12/2026) ;
 *   - `questionnaire:<questionnaire>` — un questionnaire de santé reçu ;
 *   - `echec:<ordre>` — un e-mail ou un SMS qui n'est pas parti ;
 *   - `paiement:<paiement>` — un paiement en ligne abouti (§14.6.6) ;
 *   - `avance:<séance>:<révision>` — un rendez-vous avancé par la personne, sur
 *     un créneau libéré (§14.6.8) ;
 *   - `paiement_refuse:<type>:<objet>` — Stancer a refusé de créer un paiement
 *     (une donnée invalide) : la personne n'a pas pu payer (13/12/2026) ;
 *   - `questionnaire_manquant:<type>:<objet>` — la veille, le questionnaire de
 *     santé demandé n'est toujours pas arrivé (13/12/2026) ;
 *   - `virement_attendu:<séance>:<révision>` — à J-2, la personne a choisi le
 *     virement et la séance n'est pas réglée : Florent vérifie le compte (16/12/2026).
 *
 * Le masque `alerte_<évènement>` (1 e-mail, 2 appareils, 3 les deux, 0 rien) se
 * lit **au départ** : un réglage changé vaut pour les alertes encore en attente.
 * Gestion remet lui-même (v3.19, §14.6.9) : l'e-mail par Gmail, au compte
 * Google connecté — au détournement hors production —, la notification aux
 * appareils abonnés dans Réglages › Alertes (`appareils.ts`). « iPhone », dans
 * le masque, veut dire depuis le 09/12 « les appareils abonnés ». L'adresse
 * n'est jamais celle d'un client.
 *
 * Un ordre comme les autres : inscrit sans texte, composé au départ depuis
 * l'objet du moment, remis une fois. Deux différences avec les messages aux
 * clients, qui tiennent à l'usage :
 *
 *   - **la remise d'une réservation part tout de suite**, dans la suite de la
 *     réservation ; les autres attendent le passage de cinq minutes, qui est
 *     aussi le filet ;
 *   - **une alerte se périme** : passé `PEREMPTION_MS`, elle est annulée plutôt
 *     que remise. Le jour où le canal se branche (Gmail relié, un appareil abonné), il ne doit pas
 *     déverser l'arriéré.
 *
 * **Un geste, une alerte** (Florent, 16/12/2026) : une réservation ou une
 * inscription faite sur le site n'envoie qu'UNE alerte, qui dit tout — le
 * règlement (payé ou non) et le questionnaire joint. Par carte, elle attend
 * l'issue du paiement (`ATTENTE_CONFIRMATION_CARTE_MS`, comme la confirmation
 * de la personne) ; le paiement abouti la fait partir aussitôt, et n'a pas
 * d'alerte à lui. Le questionnaire joint n'a pas d'alerte à lui non plus. Un
 * paiement ou un questionnaire qui arrive plus tard, seul, garde la sienne.
 *
 * Le texte (gabarit des alertes, brief du 06/12/2026) : l'objet porte
 * l'essentiel, pour tout lire sans ouvrir ; deux à quatre faits ; un bouton
 * qui ouvre l'objet concerné. Un nom complet (décision de Florent du 06/12),
 * un type de séance, une date. **Jamais de donnée de santé** (contrat §4.1) — d'un questionnaire, seulement qu'il est arrivé :
 * un écran verrouillé se lit, un e-mail se transfère.
 */
import type { Env } from '../env';
import { baseClients } from './base';
import { inscrireOrdre, destinationDesRemises } from './ordres';
import { ouvrirGmail } from './gmail';
import { clesVapid, notifierLesAppareils } from './appareils';
import type { Issue } from './remise';
import { composerAlerte, type Alerte } from '@luminose/pratique';
import { euros, jour, jourEtMois, quand, quandCourt, ATTENTE_CONFIRMATION_CARTE_MS } from './messages-seances';
import { adresseDeLivraison, type CommandeLue } from './oracle';
import { destinataireDepuis, lireQuestionnairePourAlerte, objetsSansQuestionnaire, questionnaireManqueEncore } from './sensible';
import { instantDuRappel } from '@luminose/pratique';
import { messageDe } from './messages';
import { origineConsole } from '../environnement';

const MINUTE = 60_000;
/** Au-delà, l'alerte n'apprend plus rien à Florent : la console l'a déjà dit. */
export const PEREMPTION_MS = 2 * 3_600_000;

export type Evenement = 'reservation' | 'inscription' | 'questionnaire' | 'echec' | 'paiement' | 'annulation' | 'avance' | 'commande'
  | 'paiement_refuse' | 'questionnaire_manquant' | 'agenda' | 'virement_attendu';


const OBJETS: Record<Evenement, string> = {
  reservation: 'seance', inscription: 'inscription', questionnaire: 'questionnaire', echec: 'ordre', paiement: 'paiement', annulation: 'seance', avance: 'seance',
  commande: 'commande_oracle', paiement_refuse: 'seance', questionnaire_manquant: 'seance', agenda: 'seance',
  virement_attendu: 'seance',
};

const inscrireAlerte = (db: D1Database, evenement: Evenement, objetId: string, maintenant: number, condition?: string, prevuLe = maintenant) =>
  inscrireOrdre(db, {
    sorte: 'notification.florent', modeleCle: null, objetType: OBJETS[evenement], objetId,
    prevuLe, cleUnicite: `${evenement}:${objetId}`,
  }, maintenant, condition);

/**
 * L'alerte d'un geste (réservation, inscription) encore en attente pour l'objet
 * de ce paiement (`?5`) : le paiement y sera dit, il n'a pas d'alerte à lui.
 */
const gesteEnAttente = `EXISTS (
  SELECT 1 FROM ordres g JOIN paiements gp ON gp.id = ?5
  WHERE g.sorte = 'notification.florent' AND g.etat = 'prevu'
    AND g.cle_unicite IN ('reservation:' || gp.seance_id, 'inscription:' || gp.inscription_id))`;

/** Faire partir maintenant l'alerte du geste qui attendait ce paiement (`paiementId`). */
export const avancerAlerteDuGeste = (db: D1Database, paiementId: string, maintenant: number, condition = '1') => db.prepare(`
  UPDATE ordres SET prevu_le = ?2, updated_at = ?2
  WHERE sorte = 'notification.florent' AND etat = 'prevu' AND prevu_le > ?2 AND (${condition})
    AND cle_unicite IN (SELECT 'reservation:' || seance_id FROM paiements WHERE id = ?1
      UNION ALL SELECT 'inscription:' || inscription_id FROM paiements WHERE id = ?1)`).bind(paiementId, maintenant);

/**
 * Stancer a refusé de créer un paiement (13/12/2026) : une alerte par objet,
 * la clé porte son type — une séance, une inscription, une commande.
 */
export const inscrireAlertePaiementRefuse = (db: D1Database, objetType: 'seance' | 'inscription' | 'commande_oracle', objetId: string, maintenant: number) =>
  inscrireOrdre(db, {
    sorte: 'notification.florent', modeleCle: null, objetType, objetId,
    prevuLe: maintenant, cleUnicite: `paiement_refuse:${objetType}:${objetId}`,
  }, maintenant);

/** L'alerte d'une réservation. Rejouée, l'inscription ne double rien. `prevuLe` : par carte, plus tard. */
export const inscrireNotificationReservation = (db: D1Database, seanceId: string, maintenant: number, prevuLe = maintenant) =>
  inscrireAlerte(db, 'reservation', seanceId, maintenant, undefined, prevuLe);

/** L'alerte d'une inscription à un stage faite sur le site ; `condition` : celle du lot qui l'écrit. */
export const inscrireAlerteInscription = (db: D1Database, inscriptionId: string, maintenant: number, prevuLe: number, condition?: string) =>
  inscrireAlerte(db, 'inscription', inscriptionId, maintenant, condition, prevuLe);

/** L'alerte d'un questionnaire reçu ; `condition` : celle du lot qui l'écrit (`?5` porte son identifiant). */
export const inscrireAlerteQuestionnaire = (db: D1Database, questionnaireId: string, maintenant: number, condition?: string) =>
  inscrireAlerte(db, 'questionnaire', questionnaireId, maintenant, condition);

/** L'alerte d'un message en échec, seulement s'il l'est bien (`?5` : l'ordre). */
export const inscrireAlerteEchec = (db: D1Database, ordreId: string, maintenant: number) =>
  inscrireAlerte(db, 'echec', ordreId, maintenant, "EXISTS (SELECT 1 FROM ordres WHERE id = ?5 AND etat = 'echec')");

/**
 * L'alerte d'un paiement en ligne abouti (§14.6.6) ; `condition` : celle du lot
 * qui le confirme — l'alerte n'existe que si le passage à `reussi` a eu lieu.
 */
export const inscrireAlertePaiement = (db: D1Database, paiementId: string, maintenant: number, condition = '1') =>
  inscrireAlerte(db, 'paiement', paiementId, maintenant, `(${condition}) AND NOT ${gesteEnAttente}`);

/**
 * L'alerte d'une annulation, par la personne ou par Florent : depuis le
 * 17/12/2026, Florent est prévenu de ses propres gestes aussi (« pour
 * l'instant, faire simple »). La clé porte la révision : annuler, rétablir,
 * annuler encore fait deux alertes, pas une clé déjà prise.
 */
export const cleAlerteAnnulation = (seanceId: string, revision: number) => `annulation:${seanceId}:${revision}`;

/**
 * L'alerte d'un rendez-vous avancé par la personne (§14.6.8). La clé porte la
 * révision de la séance : une même personne peut avancer deux fois, sur deux
 * créneaux. `condition` : celle du lot qui déplace (`?5` porte la séance).
 */
export const cleAlerteAvance = (seanceId: string, revision: number) => `avance:${seanceId}:${revision}`;
export const inscrireAlerteAvance = (db: D1Database, seanceId: string, revision: number, maintenant: number, condition?: string) =>
  inscrireOrdre(db, {
    sorte: 'notification.florent', modeleCle: null, objetType: 'seance', objetId: seanceId,
    prevuLe: maintenant, cleUnicite: cleAlerteAvance(seanceId, revision),
  }, maintenant, condition);

/** Où l'alerte se compose : l'environnement, et l'origine de sa console. */
export const lieuDesAlertes = (env: Env): Lieu => ({ recette: env.ENVIRONNEMENT !== 'production', origine: origineConsole(env) });

const qui = (prenom: unknown, nom: unknown) => `${prenom ?? ''} ${nom ?? ''}`.replace(/\s+/g, ' ').trim();

const identiteRecue = (brute: unknown): { prenom?: string; nom?: string } => {
  try { return JSON.parse(String(brute ?? '{}')); } catch { return {}; }
};

/**
 * Où l'alerte se compose : en recette, l'objet porte « [Recette] » ; le bouton
 * ouvre la console de l'environnement, sur l'objet concerné.
 */
export type Lieu = { recette: boolean; origine: string };

/**
 * Une alerte composée : l'objet et la phrase (ce que la notification affiche),
 * le texte complet et le HTML de l'e-mail, l'adresse qu'ouvre le bouton.
 */
export type Composee = { titre: string; texte: string; texteComplet: string; html: string; lien: string };

const habiller = (a: Alerte, ou: Lieu): Composee => {
  const c = composerAlerte(a, ou.recette);
  return { titre: c.objet, texte: c.phrase, texteComplet: c.texte, html: c.html, lien: a.bouton?.adresse ?? `${ou.origine}/` };
};

const MODE: Record<string, string> = { visio: 'en visio', appel: 'par téléphone', sur_place: 'sur place' };
const lien = (ou: Lieu, ancre: string) => `${ou.origine}/#${ancre}`;

/**
 * Le règlement d'une réservation ou d'une inscription, en une ligne (16/12/2026) :
 * payé ou non, et comment. Le paiement n'a plus d'alerte à lui quand il suit le geste.
 */
const reglementEnClair = (r: { mode: unknown; etat: unknown; montant: unknown; especes?: string }): { nom: string; etiquette?: string; valeur: string }[] =>
  Number(r.montant ?? 0) > 0 ? [reglementDit(r)] : [];

const reglementDit = (r: { mode: unknown; etat: unknown; montant: unknown; especes?: string }): { nom: string; etiquette?: string; valeur: string } => {
  const montant = euros(Number(r.montant ?? 0));
  if (r.etat === 'offerte') return { nom: 'Règlement', valeur: 'Offerte' };
  if (r.etat === 'payee' || r.etat === 'confirmee') return { nom: 'Règlement', valeur: `${montant}, payé${r.mode === 'carte' ? ' par carte' : ''}` };
  if (r.mode === 'carte') return { nom: 'Règlement', etiquette: 'Pas encore payé', valeur: `${montant} par carte : le paiement n’a pas abouti, le lien lui est envoyé` };
  if (r.mode === 'virement') return { nom: 'Règlement', valeur: `${montant} par virement, attendu` };
  if (r.mode === 'especes') return { nom: 'Règlement', valeur: `${montant} en espèces, ${r.especes ?? 'le jour même'}` };
  return { nom: 'Règlement', valeur: `${montant}, à payer` };
};

/** Le questionnaire joint au geste : qu'il est là, à relire — rien de ce qu'il dit. */
const questionnaireEnClair = (id: unknown, avec: string) =>
  id ? [{ nom: 'Questionnaire', etiquette: 'À relire', valeur: `reçu avec ${avec}` }] : [];

/**
 * Une réservation, depuis la séance du moment. `null` : la séance n'est plus à
 * annoncer. L'objet dit quoi et quand ; le nom, qui, est dans la phrase. Le
 * règlement et le questionnaire joint y sont : c'est la seule alerte du geste.
 */
export const composerReservation = async (db: D1Database, seanceId: string, ou: Lieu) => {
  const s = await db.prepare(`
    SELECT s.statut, s.debut, s.mode, s.origine, s.client_id, s.identite_recue, s.mode_paiement, s.etat_paiement, s.montant_centimes,
      s.questionnaire_id, t.libelle AS type, c.prenom, c.nom,
      (SELECT COUNT(*) FROM seances a WHERE a.client_id = s.client_id AND a.id <> s.id AND a.statut <> 'annulee') AS autres
    FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id
    WHERE s.id = ?1`).bind(seanceId).first<Record<string, string | number | null>>();
  if (!s || s.statut !== 'prevue') return null;
  const recue = identiteRecue(s.identite_recue);
  const nom = qui(s.prenom ?? recue.prenom, s.nom ?? recue.nom) || 'Quelqu’un';
  const type = String(s.type ?? 'Séance');
  const debut = Number(s.debut);
  const payee = s.etat_paiement === 'payee' && Number(s.montant_centimes) > 0;
  // Posé depuis la console (17/12/2026) : Florent est prévenu de son propre geste aussi.
  const parVous = s.origine === 'console';
  const ce = `${type}, ${quand(debut)}${MODE[String(s.mode)] ? `, ${MODE[String(s.mode)]}` : ''}`;
  return habiller({
    ton: 'marque', titre: parVous ? 'Rendez-vous posé' : payee ? 'Nouvelle réservation, payée' : 'Nouvelle réservation',
    precision: `${type}, ${quandCourt(debut)}`,
    phrase: parVous ? `Vous avez posé un rendez-vous pour ${nom} : ${ce}.` : `${nom} a réservé : ${ce}.`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Pour', valeur: `${type}\n${quand(debut)}${MODE[String(s.mode)] ? `, ${MODE[String(s.mode)]}` : ''}` },
      // Sans fiche, on ne sait pas : la ligne « À rattacher » le dit déjà.
      ...(s.client_id ? [{ nom: 'Première séance', valeur: Number(s.autres) === 0 ? 'oui' : 'non' }] : []),
      ...reglementEnClair({ mode: s.mode_paiement, etat: s.etat_paiement, montant: s.montant_centimes, especes: 'le jour de la séance' }),
      ...questionnaireEnClair(s.questionnaire_id, 'la réservation'),
      ...(s.client_id ? [] : [{ nom: 'À faire', etiquette: 'À rattacher', valeur: 'à une fiche, ou en créer une' }]),
    ],
    bouton: { libelle: 'Ouvrir la séance', adresse: lien(ou, `agenda/${encodeURIComponent(seanceId)}`) },
  }, ou);
};

/**
 * Une inscription à un stage faite sur le site (16/12/2026) : qui, quel stage,
 * le règlement et le questionnaire joint. `null` : elle n'est plus vivante.
 */
export const composerInscription = async (db: D1Database, inscriptionId: string, ou: Lieu) => {
  const i = await db.prepare(`
    SELECT i.statut, i.mode_paiement, i.montant_centimes, i.client_id, i.identite_recue, e.id AS evenement_id, e.nom AS evenement,
      e.debut AS evenement_debut, c.prenom, c.nom, i.questionnaire_id
    FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id LEFT JOIN clients c ON c.id = i.client_id
    WHERE i.id = ?1`).bind(inscriptionId).first<Record<string, string | number | null>>();
  if (!i || !['retenue', 'payee', 'confirmee'].includes(String(i.statut))) return null;
  const recue = identiteRecue(i.identite_recue);
  const nom = qui(i.prenom ?? recue.prenom, i.nom ?? recue.nom) || 'Quelqu’un';
  const payee = i.statut === 'payee' && Number(i.montant_centimes) > 0;
  const stage = String(i.evenement);
  const date = jour(Number(i.evenement_debut));
  return habiller({
    ton: 'marque', titre: payee ? 'Nouvelle inscription, payée' : 'Nouvelle inscription',
    precision: `${stage}, ${jourEtMois(Number(i.evenement_debut))}`,
    phrase: `Inscription de ${nom} : ${stage}, ${date}.`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Pour', valeur: `${stage}\n${date}` },
      ...reglementEnClair({ mode: i.mode_paiement, etat: i.statut, montant: i.montant_centimes, especes: 'sur place' }),
      ...questionnaireEnClair(i.questionnaire_id, 'l’inscription'),
      ...(i.client_id ? [] : [{ nom: 'À faire', etiquette: 'À rattacher', valeur: 'à une fiche, ou en créer une' }]),
    ],
    bouton: { libelle: 'Ouvrir le stage', adresse: lien(ou, `stages/${encodeURIComponent(String(i.evenement_id))}`) },
  }, ou);
};

/** Un questionnaire reçu : qui, et pour quoi — rien de ce qu'il dit. `null` : il n'existe plus (effacé). */
const composerQuestionnaire = async (db: D1Database, questionnaireId: string, ou: Lieu) => {
  const q = await lireQuestionnairePourAlerte(db, questionnaireId);
  const vu = destinataireDepuis(q);
  if (!q || !vu) return null;
  const nom = qui(vu.destinataire?.prenom, vu.destinataire?.nom) || 'Quelqu’un';
  const seance = q.seance_id !== null && q.seance_statut !== 'annulee';
  const pour = seance ? `${q.type ?? 'Séance'}\n${quand(Number(q.seance_debut))}`
    : q.evenement_id !== null ? `${q.evenement}\n${jour(Number(q.evenement_debut))}` : '';
  const avant = seance ? `avant le ${jour(Number(q.seance_debut))}` : q.evenement_id !== null ? `avant le ${jour(Number(q.evenement_debut))}` : '';
  return habiller({
    ton: 'alerte', titre: 'Questionnaire de santé reçu',
    precision: nom,
    phrase: `${nom} vient de l’envoyer. Il est à relire${seance ? ' avant la séance' : q.evenement_id !== null ? ' avant le stage' : ''}.`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Pour', valeur: pour },
      { nom: 'À faire', etiquette: 'À relire', valeur: avant },
    ],
    bouton: { libelle: 'Ouvrir le questionnaire', adresse: lien(ou, `clients/questionnaire/${encodeURIComponent(questionnaireId)}`) },
    note: 'Aucune réponse de santé n’est écrite dans cet e-mail.',
  }, ou);
};

/**
 * Un paiement en ligne abouti : qui, pour quoi, combien. Payé après que la
 * place a été rendue, le titre le dit : Florent rembourse ou réinscrit.
 */
const composerPaiement = async (db: D1Database, paiementId: string, ou: Lieu) => {
  const p = await db.prepare(`
    SELECT p.statut, p.montant_centimes, p.prestataire, p.seance_id, s.debut, t.libelle AS type,
      i.statut AS inscription_statut, e.id AS evenement_id, e.nom AS evenement, e.debut AS evenement_debut,
      COALESCE(cs.prenom, ci.prenom, json_extract(s.identite_recue, '$.prenom'), json_extract(i.identite_recue, '$.prenom')) AS prenom,
      COALESCE(cs.nom, ci.nom, json_extract(s.identite_recue, '$.nom'), json_extract(i.identite_recue, '$.nom')) AS nom
    FROM paiements p
    LEFT JOIN seances s ON s.id = p.seance_id LEFT JOIN clients cs ON cs.id = s.client_id LEFT JOIN types_seance t ON t.id = s.type_seance_id
    LEFT JOIN inscriptions i ON i.id = p.inscription_id LEFT JOIN clients ci ON ci.id = i.client_id
    LEFT JOIN evenements e ON e.id = i.evenement_id
    WHERE p.id = ?1`).bind(paiementId).first<Record<string, string | number | null>>();
  if (!p || p.statut !== 'reussi') return null;
  const montant = euros(Number(p.montant_centimes));
  const nom = qui(p.prenom, p.nom) || 'Quelqu’un';
  const tardif = p.evenement !== null && !['payee', 'confirmee'].includes(String(p.inscription_statut));
  const pour = p.evenement !== null ? `${p.evenement}\n${jour(Number(p.evenement_debut))}`
    : p.debut !== null ? `${p.type ?? 'Séance'}\n${quand(Number(p.debut))}` : '';
  const ancre = p.evenement_id !== null ? `stages/${encodeURIComponent(String(p.evenement_id))}`
    : p.seance_id !== null ? `agenda/${encodeURIComponent(String(p.seance_id))}` : 'paiements';
  return habiller({
    ton: tardif ? 'alerte' : 'succes', titre: tardif ? 'Paiement arrivé après la place rendue' : 'Paiement reçu',
    precision: `${montant}, ${nom}`,
    phrase: `${nom} a payé ${montant} en ligne.${tardif ? ' Sa place n’était plus gardée.' : ''}`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Pour', valeur: pour },
      { nom: 'Montant', valeur: montant },
      ...(tardif ? [{ nom: 'À faire', etiquette: 'À régler', valeur: 'rembourser, ou réinscrire' }] : []),
    ],
    bouton: { libelle: p.evenement_id !== null ? 'Ouvrir le stage' : p.seance_id !== null ? 'Ouvrir la séance' : 'Ouvrir les paiements', adresse: lien(ou, ancre) },
  }, ou);
};

/**
 * Une commande de l'Oracle payée (lot 7) : qui, combien, où l'envoyer. Ce que
 * l'ancien e-mail d'alerte disait à Florent. `null` : la commande n'est plus payée.
 */
export const composerCommande = async (db: D1Database, commandeId: string, ou: Lieu) => {
  const c = await db.prepare('SELECT * FROM achats WHERE id = ?1').bind(commandeId).first<CommandeLue>();
  if (!c || (c.statut !== 'payee' && c.statut !== 'expediee')) return null;
  const montant = euros(Number(c.montant_centimes));
  const nom = qui(c.prenom, c.nom) || 'Quelqu’un';
  // Annulée dans Gestion pendant que la personne payait : la commande est revenue, Florent tranche.
  const revenue = c.annulee_le !== null;
  const exemplaires = Number(c.quantite) > 1 ? `${c.quantite} exemplaires` : 'un exemplaire';
  return habiller({
    ton: revenue ? 'alerte' : 'succes', titre: revenue ? 'Commande de l’Oracle payée après son annulation' : 'Commande de l’Oracle',
    precision: `${montant}, ${nom}`,
    phrase: `${nom} a commandé ${exemplaires} de l’Oracle et payé ${montant}.${revenue ? ' Vous aviez annulé cette commande : payée, elle est revenue « à expédier ».' : ''}`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'E-mail', valeur: c.email },
      { nom: 'Quantité', valeur: String(c.quantite) },
      { nom: 'Livraison', valeur: adresseDeLivraison(c) },
      { nom: 'Montant', valeur: montant },
      { nom: 'À faire', etiquette: 'À expédier', valeur: `finaliser la facture dans Qonto, puis l’envoyer${revenue ? ' ; ou rembourser dans Stancer' : ''}` },
    ],
    bouton: { libelle: 'Ouvrir la commande', adresse: lien(ou, `oracle/${encodeURIComponent(commandeId)}`) },
  }, ou);
};

/** Ce qu'une alerte dit d'un objet : qui, pour quoi, où l'ouvrir. `null` : il n'existe plus. */
const decrireObjet = async (db: D1Database, objetType: string, objetId: string, ou: Lieu) => {
  if (objetType === 'commande_oracle') {
    const c = await db.prepare('SELECT prenom, nom, quantite FROM achats WHERE id = ?1').bind(objetId).first<Record<string, string | number | null>>();
    if (!c) return null;
    return { nom: qui(c.prenom, c.nom), pour: `L’Oracle de mes ressources × ${c.quantite}`, bouton: { libelle: 'Ouvrir la commande', adresse: lien(ou, `oracle/${encodeURIComponent(objetId)}`) } };
  }
  if (objetType === 'inscription') {
    const i = await db.prepare(`
      SELECT e.id AS evenement_id, e.nom AS evenement, e.debut, COALESCE(c.prenom, json_extract(i.identite_recue, '$.prenom')) AS prenom,
        COALESCE(c.nom, json_extract(i.identite_recue, '$.nom')) AS nom
      FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id LEFT JOIN clients c ON c.id = i.client_id WHERE i.id = ?1`)
      .bind(objetId).first<Record<string, string | number | null>>();
    if (!i) return null;
    return {
      nom: qui(i.prenom, i.nom), pour: `${i.evenement}\n${jour(Number(i.debut))}`, debut: Number(i.debut),
      bouton: { libelle: 'Ouvrir le stage', adresse: lien(ou, `stages/${encodeURIComponent(String(i.evenement_id))}`) },
    };
  }
  const s = await db.prepare(`
    SELECT s.debut, s.statut, t.libelle AS type, COALESCE(c.prenom, json_extract(s.identite_recue, '$.prenom')) AS prenom,
      COALESCE(c.nom, json_extract(s.identite_recue, '$.nom')) AS nom
    FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id WHERE s.id = ?1`)
    .bind(objetId).first<Record<string, string | number | null>>();
  if (!s || s.statut === 'annulee') return null;
  return {
    nom: qui(s.prenom, s.nom), pour: `${s.type ?? 'Séance'}\n${quand(Number(s.debut))}`, debut: Number(s.debut),
    bouton: { libelle: 'Ouvrir la séance', adresse: lien(ou, `agenda/${encodeURIComponent(objetId)}`) },
  };
};

/**
 * Lot 5 du 13/12/2026 : inscrire l'alerte de la veille pour chaque séance ou
 * inscription qui commence dans les deux jours sans son questionnaire de santé.
 * Elle part la veille, à l'heure des rappels — au plus tôt une heure après
 * l'inscription : une réservation du jour pour le lendemain laisse le temps de
 * remplir le questionnaire du parcours. Rejouée, rien ne double (clé
 * `questionnaire_manquant:<type>:<objet>`). Deux instructions.
 */
export const inscrireLesAlertesQuestionnaire = async (db: D1Database, maintenant: number): Promise<number> => {
  const [objets, heure] = await Promise.all([
    objetsSansQuestionnaire(db, maintenant, 2 * 24 * 3_600_000, 50),
    db.prepare("SELECT valeur FROM reglages WHERE cle = 'rappel_heure'").first<{ valeur: number }>(),
  ]);
  if (!objets.length) return 0;
  const res = await db.batch(objets.map((o) => inscrireOrdre(db, {
    sorte: 'notification.florent', modeleCle: null, objetType: o.objet_type, objetId: o.objet_id,
    prevuLe: Math.max(instantDuRappel(Number(o.debut), 1, Number(heure?.valeur ?? 8)), maintenant + 3_600_000),
    cleUnicite: `questionnaire_manquant:${o.objet_type}:${o.objet_id}`,
  }, maintenant)));
  return res.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
};

/**
 * Lot 6 du 13/12/2026 : l'agenda Google n'a pas pu suivre une séance — écrite,
 * déplacée, ou retirée après une annulation. `null` si le passage l'a reprise
 * depuis (la séance n'est plus en échec d'agenda).
 */
export const composerAgenda = async (db: D1Database, seanceId: string, ou: Lieu) => {
  const s = await db.prepare('SELECT statut, agenda_etat FROM seances WHERE id = ?1').bind(seanceId).first<{ statut: string; agenda_etat: string }>();
  if (!s || s.agenda_etat !== 'echec') return null;
  const annulee = s.statut === 'annulee';
  const o = annulee
    ? await db.prepare(`SELECT t.libelle AS type, s.debut, COALESCE(c.prenom, json_extract(s.identite_recue, '$.prenom')) AS prenom,
        COALESCE(c.nom, json_extract(s.identite_recue, '$.nom')) AS nom
        FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id WHERE s.id = ?1`)
      .bind(seanceId).first<Record<string, string | number | null>>().then((l) => l && {
        nom: qui(l.prenom, l.nom), pour: `${l.type ?? 'Séance'}\n${quand(Number(l.debut))}`,
        bouton: { libelle: 'Ouvrir la séance', adresse: lien(ou, `agenda/${encodeURIComponent(seanceId)}`) },
      })
    : await decrireObjet(db, 'seance', seanceId, ou);
  if (!o) return null;
  return habiller({
    ton: 'erreur', titre: annulee ? 'Un rendez-vous annulé est resté dans l’agenda' : 'Un rendez-vous n’a pas pu être écrit dans l’agenda',
    precision: o.nom || 'Séance',
    phrase: annulee
      ? `Le rendez-vous annulé${o.nom ? ` de ${o.nom}` : ''} n’a pas pu être retiré de votre agenda Google.`
      : `Le rendez-vous${o.nom ? ` de ${o.nom}` : ''} n’a pas pu être écrit ou mis à jour dans votre agenda Google.`,
    faits: [
      { nom: 'Personne', valeur: o.nom },
      { nom: 'Rendez-vous', valeur: o.pour },
      { nom: 'À faire', etiquette: 'À vérifier', valeur: annulee ? 'le retirer de l’agenda à la main' : 'vérifier l’agenda ; Gestion réessaie à chaque passage' },
    ],
    bouton: o.bouton,
  }, ou);
};

/**
 * Une séance à venir effacée à la main dans Google Agenda (25/12/2026). `null` si
 * elle y est revenue, ou si la séance n'est plus prévue.
 */
export const composerAgendaEfface = async (db: D1Database, seanceId: string, ou: Lieu) => {
  const vaut = await db.prepare(`SELECT 1 FROM seances s JOIN alertes a ON a.objet_id = s.id AND a.objet_type = 'seance' AND a.sorte = 'a_revoir'
    WHERE s.id = ?1 AND s.statut = 'prevue' AND a.resolue_le IS NULL`).bind(seanceId).first();
  const o = vaut ? await decrireObjet(db, 'seance', seanceId, ou) : null;
  if (!o) return null;
  return habiller({
    ton: 'alerte', titre: 'Un rendez-vous a été effacé de votre agenda',
    precision: o.nom || 'Séance',
    phrase: `Le rendez-vous${o.nom ? ` de ${o.nom}` : ''} n’est plus dans votre agenda Google. Il est toujours prévu dans Gestion.`,
    faits: [
      { nom: 'Personne', valeur: o.nom },
      { nom: 'Rendez-vous', valeur: o.pour },
      { nom: 'À faire', etiquette: 'À décider', valeur: 'annuler la séance, ou la remettre dans l’agenda' },
    ],
    bouton: o.bouton,
  }, ou);
};

/**
 * Stancer a refusé de créer le paiement (13/12/2026) : la personne a vu « le
 * paiement est momentanément indisponible ». Florent l'appelle, ou encaisse autrement.
 */
const composerPaiementRefuse = async (db: D1Database, objetType: string, objetId: string, ou: Lieu) => {
  const o = await decrireObjet(db, objetType, objetId, ou);
  if (!o) return null;
  const nom = o.nom || 'Quelqu’un';
  return habiller({
    ton: 'erreur', titre: 'Un paiement par carte n’a pas pu s’ouvrir',
    precision: nom,
    phrase: `Stancer a refusé de créer le paiement de ${nom}. La personne a vu « Le paiement est momentanément indisponible ».`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Pour', valeur: o.pour },
      { nom: 'Raison', valeur: 'Stancer refuse une donnée du paiement (le nom ou l’adresse e-mail, trop longs ou invalides)' },
      { nom: 'À faire', etiquette: 'À contacter', valeur: 'l’appeler, et proposer le virement ou un autre moyen de paiement' },
    ],
    bouton: o.bouton,
  }, ou);
};

/**
 * Le questionnaire de santé demandé n'est toujours pas arrivé, la veille de
 * la séance ou du stage (13/12/2026). Rien de santé : seulement qu'il manque.
 */
const composerQuestionnaireManquant = async (db: D1Database, objetType: string, objetId: string, ou: Lieu, maintenant: number) => {
  // Arrivé depuis, ou la séance annulée, déplacée hors du lendemain… : l'alerte n'a plus lieu d'être.
  if (!await questionnaireManqueEncore(db, objetType, objetId, maintenant)) return null;
  const o = await decrireObjet(db, objetType, objetId, ou);
  if (!o) return null;
  const nom = o.nom || 'Quelqu’un';
  return habiller({
    ton: 'alerte', titre: 'Questionnaire de santé manquant',
    precision: nom,
    phrase: `Le questionnaire de santé de ${nom} n’est pas arrivé, et ${objetType === 'inscription' ? 'le stage a lieu' : 'la séance a lieu'} demain.`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Pour', valeur: o.pour },
      { nom: 'À faire', etiquette: 'À contacter', valeur: 'lui demander de le remplir, ou le remplir ensemble' },
    ],
    bouton: o.bouton,
  }, ou);
};

/**
 * À J-2, un virement choisi qui n'est pas marqué reçu (16/12/2026) : Florent regarde le
 * compte. `null` — l'alerte s'annule — si la séance est réglée, a changé de règlement,
 * de date (sa révision) ou de statut entre-temps.
 */
export const composerVirementAttendu = async (db: D1Database, seanceId: string, revision: number, ou: Lieu, maintenant: number) => {
  const s = await db.prepare(`
    SELECT s.revision, s.statut, s.debut, s.mode_paiement, s.etat_paiement, s.montant_centimes,
      EXISTS (SELECT 1 FROM paiements p WHERE p.seance_id = s.id AND p.statut = 'reussi') AS paiement_reussi
    FROM seances s WHERE s.id = ?1`).bind(seanceId).first<Record<string, string | number | null>>();
  if (!s || s.statut !== 'prevue' || Number(s.revision) !== revision || Number(s.debut) <= maintenant) return null;
  if (s.mode_paiement !== 'virement' || s.etat_paiement !== 'a_payer' || Number(s.paiement_reussi) === 1) return null;
  const o = await decrireObjet(db, 'seance', seanceId, ou);
  if (!o) return null;
  const nom = o.nom || 'Quelqu’un';
  return habiller({
    ton: 'alerte', titre: 'Virement à vérifier',
    precision: nom,
    phrase: `${nom} a choisi de régler sa séance par virement, et elle a lieu ${jour(Number(s.debut))}. Le virement est-il arrivé ?`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Pour', valeur: o.pour },
      { nom: 'Montant', valeur: euros(Number(s.montant_centimes)) },
      { nom: 'À faire', etiquette: 'À vérifier', valeur: 'regarder le compte ; reçu, marquer la séance « payée » ; sinon, la contacter' },
    ],
    bouton: o.bouton,
  }, ou);
};

/** Un message parti en échec : lequel, pour qui. `null` : l'ordre n'est plus en échec. */
export const composerEchec = async (db: D1Database, ordreId: string, ou: Lieu) => {
  const o = await db.prepare(`
    SELECT o.etat, o.sorte, o.modele_cle, o.objet_type, o.objet_id, o.motif, o.resultat, e.id AS evenement_id,
      COALESCE(cs.prenom, ci.prenom, json_extract(s.identite_recue, '$.prenom'), json_extract(i.identite_recue, '$.prenom')) AS prenom,
      COALESCE(cs.nom, ci.nom, json_extract(s.identite_recue, '$.nom'), json_extract(i.identite_recue, '$.nom')) AS nom
    FROM ordres o
    LEFT JOIN seances s ON o.objet_type = 'seance' AND s.id = o.objet_id LEFT JOIN clients cs ON cs.id = s.client_id
    LEFT JOIN inscriptions i ON o.objet_type = 'inscription' AND i.id = o.objet_id LEFT JOIN clients ci ON ci.id = i.client_id
    LEFT JOIN evenements e ON e.id = i.evenement_id
    WHERE o.id = ?1`).bind(ordreId).first<Record<string, string | null>>();
  if (!o || o.etat !== 'echec') return null;
  if (o.sorte === 'conversion.importer' || o.sorte === 'conversion.retirer') {
    const importer = o.sorte === 'conversion.importer';
    const nomC = qui(o.prenom, o.nom);
    return habiller({
      ton: 'erreur', titre: importer ? 'Une conversion Google Ads n’est pas importée' : 'Une conversion Google Ads n’est pas retirée',
      precision: nomC || 'premier rendez-vous',
      phrase: importer
        ? `Le premier rendez-vous${nomC ? ` de ${nomC}` : ''}, venu d’une annonce, n’a pas pu être importé dans Google Ads.`
        : `La conversion du rendez-vous annulé${nomC ? ` de ${nomC}` : ''} n’a pas pu être retirée de Google Ads.`,
      faits: [
        { nom: 'Personne', valeur: nomC },
        { nom: 'Numéro de commande', valeur: String(o.objet_id) },
        { nom: 'Raison', valeur: raisonDEchec(o.motif) },
        { nom: 'À faire', etiquette: 'À vérifier', valeur: importer ? 'l’importer à la main dans Google Ads' : 'la retirer à la main dans Google Ads' },
      ],
      bouton: { libelle: 'Ouvrir la séance', adresse: lien(ou, `agenda/${encodeURIComponent(String(o.objet_id))}`) },
    }, ou);
  }
  if (o.sorte === 'facture.qonto.creer') {
    // Lot 4 du 13/12/2026 : une facture que le passage n'a pas pu créer. La raison est celle
    // de Qonto quand il l'a dite (gardée sur l'ordre), sinon le code.
    let raison = raisonDEchec(o.motif);
    try { raison = (JSON.parse(o.resultat ?? 'null') as { raison?: string } | null)?.raison ?? raison; } catch { /* le code suffit */ }
    const commande = o.objet_type === 'commande_oracle'
      ? await db.prepare('SELECT prenom, nom, facturation_nom FROM achats WHERE id = ?1').bind(o.objet_id).first<{ prenom: string; nom: string; facturation_nom: string | null }>()
      : null;
    const nomF = commande ? (commande.facturation_nom?.trim() || qui(commande.prenom, commande.nom)) : qui(o.prenom, o.nom);
    const quoi = o.objet_type === 'commande_oracle' ? 'Commande de l’Oracle' : o.objet_type === 'inscription' ? 'Inscription à un stage' : 'Séance';
    const ancre = o.objet_type === 'commande_oracle' ? `oracle/${encodeURIComponent(String(o.objet_id))}`
      : o.objet_type === 'seance' ? `agenda/${encodeURIComponent(String(o.objet_id))}`
        : o.evenement_id ? `stages/${encodeURIComponent(o.evenement_id)}` : 'aujourdhui';
    return habiller({
      ton: 'erreur', titre: 'Une facture n’a pas pu être créée',
      precision: `${quoi}${nomF ? `, ${nomF}` : ''}`,
      phrase: `La facture brouillon${nomF ? ` de ${nomF}` : ''} n’a pas pu être créée dans Qonto.`,
      faits: [
        { nom: 'Personne', valeur: nomF },
        { nom: 'Pour', valeur: quoi },
        { nom: 'Raison', valeur: raison },
        { nom: 'À faire', etiquette: 'À vérifier', valeur: 'corriger ce que Qonto demande, puis « Créer la facture » à la main' },
      ],
      bouton: { libelle: o.objet_type === 'commande_oracle' ? 'Ouvrir la commande' : o.objet_type === 'seance' ? 'Ouvrir la séance' : 'Ouvrir le stage', adresse: lien(ou, ancre) },
    }, ou);
  }
  const canal = o.sorte === 'message.sms' ? 'SMS' : 'E-mail';
  const libelle = messageDe(o.modele_cle ?? '')?.libelle ?? (o.modele_cle === 'evenement_infos' ? 'Infos pratiques' : 'Message');
  const nom = qui(o.prenom, o.nom);
  const ancre = o.objet_type === 'seance' ? `agenda/${encodeURIComponent(String(o.objet_id))}`
    : o.evenement_id ? `stages/${encodeURIComponent(o.evenement_id)}` : 'aujourdhui';
  return habiller({
    ton: 'erreur', titre: 'Un message n’est pas parti',
    precision: `${canal} « ${libelle} »${nom ? `, ${nom}` : ''}`,
    phrase: `${canal === 'SMS' ? 'Le SMS' : 'L’e-mail'} « ${libelle} »${nom ? ` pour ${nom}` : ''} n’a pas pu partir.`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Message', valeur: `${canal} · ${libelle}` },
      { nom: 'Raison', valeur: raisonDEchec(o.motif) },
      { nom: 'À faire', etiquette: 'À vérifier', valeur: 'prévenir la personne autrement' },
    ],
    bouton: { libelle: o.objet_type === 'seance' ? 'Ouvrir la séance' : o.evenement_id ? 'Ouvrir le stage' : 'Ouvrir « Aujourd’hui »', adresse: lien(ou, ancre) },
  }, ou);
};

/** Le délai des conditions que la personne accepte : en deçà, la séance est due. */
const DELAI_SANS_FRAIS_MS = 48 * 3_600_000;

/**
 * Une annulation par la personne : qui, quel rendez-vous, quand elle l'a
 * annulé, et de quel côté des 48 h. `null` : la séance n'est plus annulée.
 */
export const composerAnnulation = async (db: D1Database, seanceId: string, ou: Lieu) => {
  const s = await db.prepare(`
    SELECT s.statut, s.client_id, s.identite_recue, t.libelle AS type, c.prenom, c.nom, m.ancien_debut, m.par, m.created_at AS annulee_le
    FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id
    LEFT JOIN seances_mouvements m ON m.id = (
      SELECT id FROM seances_mouvements WHERE seance_id = s.id AND nature = 'annulee' ORDER BY created_at DESC, id DESC LIMIT 1)
    WHERE s.id = ?1`).bind(seanceId).first<Record<string, string | number | null>>();
  if (!s || s.statut !== 'annulee' || s.ancien_debut === null) return null;
  const recue = identiteRecue(s.identite_recue);
  const nom = qui(s.prenom ?? recue.prenom, s.nom ?? recue.nom) || 'Quelqu’un';
  const type = String(s.type ?? 'Séance');
  const debut = Number(s.ancien_debut);
  const tard = debut - Number(s.annulee_le) < DELAI_SANS_FRAIS_MS;
  // Annulée depuis la console : Florent sait déjà pourquoi, les 48 h ne décident rien.
  const parVous = s.par !== 'personne';
  return habiller({
    ton: 'erreur', titre: 'Annulation',
    precision: `${type}, ${quandCourt(debut)}`,
    phrase: parVous
      ? `Vous avez annulé le rendez-vous de ${nom}, le ${jourEtMois(Number(s.annulee_le))}.`
      : `${nom} a annulé son rendez-vous, le ${jourEtMois(Number(s.annulee_le))}, à ${tard ? 'moins' : 'plus'} de 48 h.`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Pour', valeur: `${type}\n${quand(debut)}` },
      ...(!parVous && tard ? [{ nom: 'À faire', etiquette: 'À décider', valeur: 'séance due, sauf force majeure' }] : []),
    ],
    bouton: s.client_id
      ? { libelle: 'Ouvrir la fiche', adresse: lien(ou, `clients/${encodeURIComponent(String(s.client_id))}`) }
      : { libelle: 'Ouvrir la séance', adresse: lien(ou, `agenda/${encodeURIComponent(seanceId)}`) },
  }, ou);
};

/**
 * Un rendez-vous avancé par la personne, sur un créneau libéré (§14.6.8) :
 * qui, le nouveau rendez-vous, l'ancien. `null` : la séance a bougé depuis
 * (annulée, déplacée encore) — l'alerte n'apprendrait plus rien de juste.
 */
export const composerAvance = async (db: D1Database, seanceId: string, revision: number, ou: Lieu) => {
  const s = await db.prepare(`
    SELECT s.statut, s.debut, s.revision, s.mode, s.identite_recue, t.libelle AS type, c.prenom, c.nom, m.ancien_debut, m.par
    FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id
    LEFT JOIN seances_mouvements m ON m.id = (
      SELECT id FROM seances_mouvements WHERE seance_id = s.id AND nature = 'deplacee' AND revision = ?2 ORDER BY created_at DESC, id DESC LIMIT 1)
    WHERE s.id = ?1`).bind(seanceId, revision).first<Record<string, string | number | null>>();
  if (!s || s.statut !== 'prevue' || Number(s.revision) !== revision || s.ancien_debut === null) return null;
  const recue = identiteRecue(s.identite_recue);
  const nom = qui(s.prenom ?? recue.prenom, s.nom ?? recue.nom) || 'Quelqu’un';
  const type = String(s.type ?? 'Séance');
  const debut = Number(s.debut);
  const ancien = Number(s.ancien_debut);
  // Déplacé depuis la console (17/12/2026) : la même alerte, dite à Florent comme son geste.
  const parVous = s.par !== 'personne';
  return habiller({
    ton: 'marque', titre: parVous ? 'Rendez-vous déplacé' : 'Rendez-vous avancé',
    precision: `${nom}, ${quandCourt(debut)}`,
    phrase: parVous
      ? `Vous avez déplacé le rendez-vous de ${nom} : du ${quand(ancien)} au ${quand(debut)}.`
      : `${nom} a pris un créneau libéré : son rendez-vous passe du ${quand(ancien)} au ${quand(debut)}.`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Nouveau', valeur: `${type}\n${quand(debut)}${MODE[String(s.mode)] ? `, ${MODE[String(s.mode)]}` : ''}` },
      { nom: 'Avant', valeur: quand(ancien) },
    ],
    bouton: { libelle: 'Ouvrir la séance', adresse: lien(ou, `agenda/${encodeURIComponent(seanceId)}`) },
  }, ou);
};

/** Les motifs d'échec, en clair : des codes, jamais un texte venu de dehors. */
const RAISONS_ECHEC: Record<string, string> = {
  sans_confirmation: 'l’envoi n’a jamais été confirmé',
  sans_destinataire: 'pas d’adresse ou de numéro lisible',
  message_coupe: 'message coupé après sa remise',
  objet_absent: 'la séance ou l’inscription n’existe plus',
  trop_de_tentatives: 'le service n’a pas répondu, plusieurs essais de suite',
  issue_inconnue: 'remis sans réponse : on ne sait pas s’il est parti',
};

/**
 * Les motifs de la remise directe (§14.6.9) portent le service et le statut
 * (`refus_gmail_400`, `delai_brevo`) : la raison se lit par leur préfixe, et
 * garde le motif entre parenthèses — c'est lui que Florent cherchera.
 */
const raisonDEchec = (motif: string | null): string => {
  const m = motif ?? '';
  if (RAISONS_ECHEC[m]) return RAISONS_ECHEC[m];
  if (m.startsWith('refus_')) return `le service a refusé le message (${m})`;
  if (m.startsWith('delai_')) return `le service n’a pas répondu à temps : on ne sait pas s’il est parti (${m})`;
  return m;
};

const evenementDe = (cleUnicite: string): Evenement | null => {
  const e = cleUnicite.split(':')[0];
  return e === 'reservation' || e === 'inscription' || e === 'questionnaire' || e === 'echec' || e === 'paiement' || e === 'annulation' || e === 'avance'
    || e === 'commande' || e === 'paiement_refuse' || e === 'questionnaire_manquant' || e === 'agenda' || e === 'virement_attendu' ? e : null;
};

type Candidat = { id: string; objet_id: string; cle_unicite: string; etat: 'prevu' | 'en_cours'; tentatives: number; prevu_le: number };

/** `aucun_canal` : ni Gmail, ni clés VAPID — rien ne peut partir, les alertes se périment. */
export type BilanNotifications = { examines: number; remises: number; annulees: number; attente?: 'aucun_canal' };

/** Les canaux du passage, ouverts une fois : un jeton Google, les clés VAPID. */
type Canaux = {
  email: { envoyer: (c: Composee) => Promise<Issue> } | null;
  vapid: ReturnType<typeof clesVapid>;
};

/**
 * L'e-mail de Florent : au compte Google connecté en production, au
 * détournement ailleurs — sans détournement valide, pas d'e-mail.
 */
const ouvrirLesCanaux = async (env: Env): Promise<Canaux> => {
  const vapid = clesVapid(env);
  // L'adresse réglée pour les alertes passe avant tout (17/12/2026) : c'est celle
  // de Florent, jamais celle d'une personne, et la recette peut donc y écrire.
  const reglee = env.ALERTES_EMAIL?.trim() ?? '';
  const propre = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/.test(reglee) ? reglee : null;
  const destination = propre ? { detournement: propre } : destinationDesRemises(env, 'email');
  const gmail = typeof destination === 'string' ? null : await ouvrirGmail(env);
  if (typeof destination === 'string' || !gmail || typeof gmail === 'string') return { email: null, vapid };
  const adresse = destination.detournement ?? gmail.compte;
  if (!adresse) return { email: null, vapid };
  const a = { nom: '', email: adresse };
  return {
    email: { envoyer: (c) => gmail.envoyer({ a, objet: c.titre, html: c.html, texte: c.texteComplet }) },
    vapid,
  };
};

/**
 * Remettre les alertes dues : les `prevu` (une alerte repart, au passage
 * suivant, si le service n'a pas répondu, dans la limite des tentatives). Une
 * alerte périmée, coupée par son réglage, ou dont l'objet n'est plus à
 * annoncer est annulée. Une alerte prise et jamais écrite (le Worker
 * interrompu) n'est pas renvoyée : on ne sait pas si elle est partie.
 * `seulement` restreint à une seule clé — la remise immédiate.
 *
 * Requêtes : deux lectures, puis, par ordre, la composition, la prise, la
 * liste des appareils et l'écriture de l'issue. Appels : un jeton Google par
 * passage (s'il y a une alerte), puis un e-mail et cinq appareils au plus par
 * alerte. Le service n'est appelé qu'après avoir pris l'ordre par une mise à
 * jour conditionnelle : deux remises simultanées (la suite et le passage)
 * n'appellent qu'une fois.
 */
export const releverLesNotifications = async (
  env: Env, maintenant: number, limite = 5, seulement?: string,
): Promise<BilanNotifications> => {
  const bilan: BilanNotifications = { examines: 0, remises: 0, annulees: 0 };
  const db = baseClients(env);
  const lieu = lieuDesAlertes(env);

  const [reglages, dus] = await db.batch([
    db.prepare("SELECT cle, valeur FROM reglages WHERE cle LIKE 'alerte\\_%' ESCAPE '\\' OR cle = 'ordre_tentatives_max'"),
    db.prepare(`
      SELECT id, objet_id, cle_unicite, etat, tentatives, prevu_le FROM ordres
      WHERE sorte = 'notification.florent' AND (?3 IS NULL OR cle_unicite = ?3) AND (
        (etat = 'prevu' AND prevu_le <= ?1)
        OR (etat = 'en_cours'
          AND confie_le <= ?1 - COALESCE((SELECT valeur FROM reglages WHERE cle = 'ordre_relance_min'), 15) * ${MINUTE})
      )
      ORDER BY prevu_le, id LIMIT ?2`).bind(maintenant, limite, seulement ?? null),
  ]);
  const candidats = (dus.results ?? []) as Candidat[];
  if (!candidats.length) return bilan;
  const masques = Object.fromEntries((reglages.results as { cle: string; valeur: number }[]).map((r) => [r.cle, Number(r.valeur)]));
  const tentativesMax = masques.ordre_tentatives_max ?? 5;
  const canaux = await ouvrirLesCanaux(env);
  if (!canaux.email && !canaux.vapid) return { ...bilan, attente: 'aucun_canal' };

  const ecrire = (o: Candidat, etat: 'fait' | 'echec' | 'annule' | 'prevu', motif: string | null, resultat: string | null = null) =>
    db.prepare(`
      UPDATE ordres SET etat = ?2, motif = ?3, resultat = COALESCE(?4, resultat),
        termine_le = CASE WHEN ?2 = 'prevu' THEN NULL ELSE ?5 END, updated_at = ?5
      WHERE id = ?1 AND etat = 'en_cours' AND tentatives = ?6`).bind(o.id, etat, motif, resultat, maintenant, o.tentatives + 1).run();

  for (const o of candidats) {
    bilan.examines += 1;
    // Prise et jamais écrite : on ne sait pas si elle est partie. Pas d'alerte sur l'alerte.
    if (o.etat === 'en_cours') {
      await db.prepare(`
        UPDATE ordres SET etat = 'echec', motif = 'issue_inconnue', termine_le = ?2, updated_at = ?2
        WHERE id = ?1 AND etat = 'en_cours' AND tentatives = ?3`).bind(o.id, maintenant, o.tentatives).run();
      continue;
    }
    const evenement = evenementDe(o.cle_unicite);
    // Un réglage absent vaut « les deux » : c'était le comportement d'avant les réglages.
    const masque = evenement ? (masques[`alerte_${evenement}`] ?? 3) : 0;
    const parEmail = (masque & 1) === 1 && canaux.email;
    const surAppareils = (masque & 2) === 2 && canaux.vapid;
    let motif: string | null = null;
    let message: Composee | null = null;
    if (!evenement) motif = 'evenement_inconnu';
    else if (maintenant - Number(o.prevu_le) > PEREMPTION_MS) motif = 'perimee';
    else if ((masque & 3) === 0) motif = 'alerte_coupee';
    // Le canal voulu n'est pas prêt : l'alerte attend, et se périmera s'il ne l'est jamais.
    else if (!parEmail && !surAppareils) continue;
    else {
      message = evenement === 'reservation' ? await composerReservation(db, o.objet_id, lieu)
        : evenement === 'inscription' ? await composerInscription(db, o.objet_id, lieu)
        : evenement === 'questionnaire' ? await composerQuestionnaire(db, o.objet_id, lieu)
          : evenement === 'paiement' ? await composerPaiement(db, o.objet_id, lieu)
            : evenement === 'annulation' ? await composerAnnulation(db, o.objet_id, lieu)
              : evenement === 'avance' ? await composerAvance(db, o.objet_id, Number(o.cle_unicite.split(':')[2]), lieu)
                : evenement === 'commande' ? await composerCommande(db, o.objet_id, lieu)
                  : evenement === 'paiement_refuse' ? await composerPaiementRefuse(db, o.cle_unicite.split(':')[1], o.objet_id, lieu)
                    : evenement === 'questionnaire_manquant' ? await composerQuestionnaireManquant(db, o.cle_unicite.split(':')[1], o.objet_id, lieu, maintenant)
                      : evenement === 'agenda' ? await (o.cle_unicite.split(':')[2]?.startsWith('efface-') ? composerAgendaEfface : composerAgenda)(db, o.objet_id, lieu)
                      : evenement === 'virement_attendu' ? await composerVirementAttendu(db, o.objet_id, Number(o.cle_unicite.split(':')[2]), lieu, maintenant)
                      : await composerEchec(db, o.objet_id, lieu);
      if (!message) motif = 'objet_change';
    }
    if (!message) {
      // Une alerte qui n'a plus lieu d'être ne se représente pas.
      await db.prepare(`
        UPDATE ordres SET etat = 'annule', motif = ?2, termine_le = ?3, updated_at = ?3
        WHERE id = ?1 AND etat = 'prevu' AND tentatives = ?4`)
        .bind(o.id, motif === 'objet_change' && evenement === 'reservation' ? 'seance_changee' : motif, maintenant, o.tentatives).run();
      bilan.annulees += 1;
      continue;
    }
    const prise = await db.prepare(`
      UPDATE ordres SET etat = 'en_cours', tentatives = tentatives + 1, confie_le = ?2,
        premiere_remise_le = COALESCE(premiere_remise_le, ?2), updated_at = ?2
      WHERE id = ?1 AND etat = 'prevu' AND tentatives = ?3`).bind(o.id, maintenant, o.tentatives).run();
    if (prise.meta.changes !== 1) continue;

    // Les notifications partent une fois, à la première tentative : une reprise
    // pour l'e-mail ne les redouble pas (§14.6.9). Seules, elles se reprennent.
    const email = parEmail ? await canaux.email!.envoyer(message) : null;
    const appareils = surAppareils && (!parEmail || o.tentatives === 0)
      ? await notifierLesAppareils(db, canaux.vapid!, { titre: message.titre, texte: message.texte, lien: message.lien }, maintenant)
      : null;
    const resultat = JSON.stringify({
      ...(email?.issue === 'fait' ? { identifiant_externe: email.identifiant ?? null } : {}),
      ...(appareils ? { appareils: appareils.atteints } : {}),
    });
    // Demandée par e-mail : son issue fait celle de l'alerte. Seulement sur les appareils : un atteint suffit.
    const remise = email ? email.issue === 'fait' : (appareils?.atteints ?? 0) > 0;
    if (remise) {
      await ecrire(o, 'fait', null, resultat);
      bilan.remises += 1;
    } else if (!email && appareils?.abonnes === 0) {
      // Seulement les appareils, et aucun n'est abonné : rien à quoi la remettre.
      await ecrire(o, 'annule', 'aucun_appareil');
      bilan.annulees += 1;
    } else {
      const motifEmail = email && 'motif' in email ? email.motif : null;
      const reessayer = email ? email.issue === 'passagere' || email.issue === 'acces' : !!appareils?.passagere;
      if (reessayer && o.tentatives + 1 < tentativesMax) await ecrire(o, 'prevu', motifEmail ?? 'appareils_injoignables', resultat);
      else await ecrire(o, 'echec', reessayer ? 'trop_de_tentatives' : motifEmail ?? 'appareils_refuses', resultat);
    }
  }
  return bilan;
};

/**
 * Après une réservation du site : inscrire l'alerte, et la remettre tout de suite —
 * sauf par carte : elle attend l'issue du paiement, pour tout dire en une fois.
 */
export const notifierReservation = async (env: Env, seanceId: string, maintenant: number) => {
  const db = baseClients(env);
  const s = await db.prepare('SELECT mode_paiement, etat_paiement FROM seances WHERE id = ?1').bind(seanceId)
    .first<{ mode_paiement: string | null; etat_paiement: string }>();
  const carte = s?.mode_paiement === 'carte' && s.etat_paiement === 'a_payer';
  await inscrireNotificationReservation(db, seanceId, maintenant, carte ? maintenant + ATTENTE_CONFIRMATION_CARTE_MS : maintenant).run();
  if (carte) return { examines: 0, remises: 0, annulees: 0 } satisfies BilanNotifications;
  return releverLesNotifications(env, maintenant, 1, `reservation:${seanceId}`);
};

/** Après un paiement abouti : l'alerte du geste qui l'attendait part tout de suite (une instruction de lecture). */
export const notifierApresPaiement = async (env: Env, paiementId: string, maintenant: number) => {
  const db = baseClients(env);
  const p = await db.prepare('SELECT seance_id, inscription_id FROM paiements WHERE id = ?1').bind(paiementId)
    .first<{ seance_id: string | null; inscription_id: string | null }>();
  const cle = p?.seance_id ? `reservation:${p.seance_id}` : p?.inscription_id ? `inscription:${p.inscription_id}` : null;
  return cle ? releverLesNotifications(env, maintenant, 1, cle) : null;
};

/**
 * Après un geste de Florent dans la console — poser, déplacer, annuler — son
 * alerte, tout de suite (17/12/2026 : « que ça vienne de moi ou du client, je
 * veux les recevoir, pour l'instant »). Une lecture, une écriture, puis la remise.
 */
export const notifierGesteConsole = async (env: Env, seanceId: string, geste: 'pose' | 'deplacement' | 'annulation', maintenant: number) => {
  const db = baseClients(env);
  const s = await db.prepare('SELECT revision FROM seances WHERE id = ?1').bind(seanceId).first<{ revision: number }>();
  if (!s) return null;
  const revision = Number(s.revision);
  const cle = geste === 'pose' ? `reservation:${seanceId}`
    : geste === 'deplacement' ? cleAlerteAvance(seanceId, revision) : cleAlerteAnnulation(seanceId, revision);
  await inscrireOrdre(db, {
    sorte: 'notification.florent', modeleCle: null, objetType: 'seance', objetId: seanceId, prevuLe: maintenant, cleUnicite: cle,
  }, maintenant).run();
  return releverLesNotifications(env, maintenant, 1, cle);
};

/** Après une inscription du site sans carte à attendre : l'alerte, tout de suite. */
export const notifierInscription = (env: Env, inscriptionId: string, maintenant: number) =>
  releverLesNotifications(env, maintenant, 1, `inscription:${inscriptionId}`);
