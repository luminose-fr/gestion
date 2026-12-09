/**
 * Les alertes de Florent (contrat §4.1, ordre `notification.florent` ; SPEC
 * §14.6.4) : ce qui arrive sans lui, il l'apprend par e-mail, sur son iPhone,
 * ou les deux — à chaque évènement son réglage (demandes du 29/11 et du
 * 01/12/2026).
 *
 *   - `reservation:<séance>` — une réservation faite sur le site ;
 *   - `questionnaire:<questionnaire>` — un questionnaire de santé reçu ;
 *   - `echec:<ordre>` — un e-mail ou un SMS qui n'est pas parti ;
 *   - `paiement:<paiement>` — un paiement en ligne abouti (§14.6.6) ;
 *   - `avance:<séance>:<révision>` — un rendez-vous avancé par la personne, sur
 *     un créneau libéré (§14.6.8).
 *
 * Le masque `alerte_<évènement>` (1 e-mail, 2 iPhone, 3 les deux, 0 rien) se lit
 * **au départ** : un réglage changé vaut pour les alertes encore en attente.
 * Make reçoit les canaux voulus et route : la notification par l'application
 * Make, l'e-mail par le Gmail de Florent. L'adresse n'est pas dans l'ordre :
 * elle est dans le scénario, et ce n'est jamais celle d'un client.
 *
 * Un ordre comme les autres : inscrit sans texte, composé au départ depuis
 * l'objet du moment, remis à Make avec le secret de gestion, confirmé par la
 * porte de service. Deux différences avec les messages aux clients, qui
 * tiennent à l'usage :
 *
 *   - **la remise d'une réservation part tout de suite**, dans la suite de la
 *     réservation ; les autres attendent le passage de cinq minutes, qui est
 *     aussi le filet ;
 *   - **une alerte se périme** : passé `PEREMPTION_MS`, elle est annulée plutôt
 *     que remise. Le jour où le webhook sera posé quelque part, il ne doit pas
 *     déverser l'arriéré.
 *
 * Le texte (gabarit des alertes, brief du 06/12/2026) : l'objet porte
 * l'essentiel, pour tout lire sans ouvrir ; deux à quatre faits ; un bouton
 * qui ouvre l'objet concerné. Un nom complet (décision de Florent du 06/12),
 * un type de séance, une date. **Jamais de donnée de santé** (contrat §4.1) — d'un questionnaire, seulement qu'il est arrivé :
 * un écran verrouillé se lit, un e-mail se transfère.
 */
import type { Env } from '../env';
import { baseClients } from './base';
import { inscrireOrdre, EN_TETE_SECRET_MAKE } from './ordres';
import { composerAlerte, type Alerte } from '@luminose/pratique';
import { euros, jour, jourEtMois, quand, quandCourt } from './messages-seances';
import { destinataireDepuis, lireQuestionnairePourAlerte } from './sensible';
import { messageDe } from './messages';
import { origineConsole } from '../environnement';

const MINUTE = 60_000;
const DELAI_REMISE_MS = 10_000;
/** Au-delà, l'alerte n'apprend plus rien à Florent : la console l'a déjà dit. */
export const PEREMPTION_MS = 2 * 3_600_000;

export type Evenement = 'reservation' | 'questionnaire' | 'echec' | 'paiement' | 'annulation' | 'avance';

/**
 * Ce que Make reçoit (contrat §4.1) : l'objet (`titre`), une phrase (`texte`)
 * — les deux que la notification de l'iPhone affiche —, le HTML de l'e-mail
 * (gabarit des alertes, 06/12/2026) et les canaux voulus.
 */
export type NotificationFlorent = {
  ordre: string; type: 'notification.florent'; titre: string; texte: string; html: string;
  canaux: { email: boolean; iphone: boolean };
};

const OBJETS: Record<Evenement, string> = { reservation: 'seance', questionnaire: 'questionnaire', echec: 'ordre', paiement: 'paiement', annulation: 'seance', avance: 'seance' };

const inscrireAlerte = (db: D1Database, evenement: Evenement, objetId: string, maintenant: number, condition?: string) =>
  inscrireOrdre(db, {
    sorte: 'notification.florent', modeleCle: null, objetType: OBJETS[evenement], objetId,
    prevuLe: maintenant, cleUnicite: `${evenement}:${objetId}`,
  }, maintenant, condition);

/** L'alerte d'une réservation. Rejouée, l'inscription ne double rien. */
export const inscrireNotificationReservation = (db: D1Database, seanceId: string, maintenant: number) =>
  inscrireAlerte(db, 'reservation', seanceId, maintenant);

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
export const inscrireAlertePaiement = (db: D1Database, paiementId: string, maintenant: number, condition?: string) =>
  inscrireAlerte(db, 'paiement', paiementId, maintenant, condition);

/**
 * L'alerte d'une annulation faite par la personne (textes du 06/12, §9). Aucun
 * chemin ne l'inscrit encore : aujourd'hui, seule la console annule, et Florent
 * ne s'alerte pas de son propre geste. Elle attend la page du site qui laissera
 * la personne annuler ; le réglage `alerte_annulation` l'attend aussi.
 */
export const inscrireAlerteAnnulation = (db: D1Database, seanceId: string, maintenant: number) =>
  inscrireAlerte(db, 'annulation', seanceId, maintenant, "EXISTS (SELECT 1 FROM seances WHERE id = ?5 AND statut = 'annulee')");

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

type Configuration = { webhook: string; secret: string; recette: boolean; origine: string };

/**
 * Sans webhook ni secret, rien ne part et rien ne casse : l'ordre se périme.
 * C'est l'état de la production tant que Florent n'en a pas décidé autrement.
 */
export const configurationDesNotifications = (env: Env): Configuration | null => {
  const webhook = env.MAKE_WEBHOOK_NOTIFICATION_FLORENT?.trim();
  const secret = env.MAKE_SECRET?.trim();
  if (!webhook || !/^https:\/\//.test(webhook) || !secret) return null;
  return { webhook, secret, recette: env.ENVIRONNEMENT !== 'production', origine: origineConsole(env) };
};

const qui = (prenom: unknown, nom: unknown) => `${prenom ?? ''} ${nom ?? ''}`.replace(/\s+/g, ' ').trim();

const identiteRecue = (brute: unknown): { prenom?: string; nom?: string } => {
  try { return JSON.parse(String(brute ?? '{}')); } catch { return {}; }
};

/**
 * Où l'alerte se compose : en recette, l'objet porte « [Recette] » ; le bouton
 * ouvre la console de l'environnement, sur l'objet concerné.
 */
export type Lieu = { recette: boolean; origine: string };

/** Ce que Make reçoit d'une alerte composée : l'objet, la phrase (pour l'iPhone), le HTML. */
type Composee = { titre: string; texte: string; html: string };

const habiller = (a: Alerte, ou: Lieu): Composee => {
  const c = composerAlerte(a, ou.recette);
  return { titre: c.objet, texte: c.phrase, html: c.html };
};

const MODE: Record<string, string> = { visio: 'en visio', appel: 'par téléphone', sur_place: 'sur place' };
const lien = (ou: Lieu, ancre: string) => `${ou.origine}/#${ancre}`;

/**
 * Une réservation, depuis la séance du moment. `null` : la séance n'est plus à
 * annoncer. L'objet dit quoi et quand ; le nom, qui, est dans la phrase.
 */
export const composerReservation = async (db: D1Database, seanceId: string, ou: Lieu) => {
  const s = await db.prepare(`
    SELECT s.statut, s.debut, s.mode, s.client_id, s.identite_recue, t.libelle AS type, c.prenom, c.nom,
      (SELECT COUNT(*) FROM seances a WHERE a.client_id = s.client_id AND a.id <> s.id AND a.statut <> 'annulee') AS autres
    FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id
    WHERE s.id = ?1`).bind(seanceId).first<Record<string, string | number | null>>();
  if (!s || s.statut !== 'prevue') return null;
  const recue = identiteRecue(s.identite_recue);
  const nom = qui(s.prenom ?? recue.prenom, s.nom ?? recue.nom) || 'Quelqu’un';
  const type = String(s.type ?? 'Séance');
  const debut = Number(s.debut);
  return habiller({
    titre: 'Nouvelle réservation',
    precision: `${type}, ${quandCourt(debut)}`,
    phrase: `${nom} a réservé : ${type}, ${quand(debut)}${MODE[String(s.mode)] ? `, ${MODE[String(s.mode)]}` : ''}.`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Pour', valeur: `${type}\n${quand(debut)}${MODE[String(s.mode)] ? `, ${MODE[String(s.mode)]}` : ''}` },
      // Sans fiche, on ne sait pas : la ligne « À rattacher » le dit déjà.
      ...(s.client_id ? [{ nom: 'Première séance', valeur: Number(s.autres) === 0 ? 'oui' : 'non' }] : []),
      ...(s.client_id ? [] : [{ nom: 'À faire', etiquette: 'À rattacher', valeur: 'à une fiche, ou en créer une' }]),
    ],
    bouton: { libelle: 'Ouvrir la séance', adresse: lien(ou, `agenda/${encodeURIComponent(seanceId)}`) },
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
    titre: 'Questionnaire de santé reçu',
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
    titre: tardif ? 'Paiement arrivé après la place rendue' : 'Paiement reçu',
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

/** Un message parti en échec : lequel, pour qui. `null` : l'ordre n'est plus en échec. */
const composerEchec = async (db: D1Database, ordreId: string, ou: Lieu) => {
  const o = await db.prepare(`
    SELECT o.etat, o.sorte, o.modele_cle, o.objet_type, o.objet_id, o.motif, e.id AS evenement_id,
      COALESCE(cs.prenom, ci.prenom, json_extract(s.identite_recue, '$.prenom'), json_extract(i.identite_recue, '$.prenom')) AS prenom,
      COALESCE(cs.nom, ci.nom, json_extract(s.identite_recue, '$.nom'), json_extract(i.identite_recue, '$.nom')) AS nom
    FROM ordres o
    LEFT JOIN seances s ON o.objet_type = 'seance' AND s.id = o.objet_id LEFT JOIN clients cs ON cs.id = s.client_id
    LEFT JOIN inscriptions i ON o.objet_type = 'inscription' AND i.id = o.objet_id LEFT JOIN clients ci ON ci.id = i.client_id
    LEFT JOIN evenements e ON e.id = i.evenement_id
    WHERE o.id = ?1`).bind(ordreId).first<Record<string, string | null>>();
  if (!o || o.etat !== 'echec') return null;
  const canal = o.sorte === 'message.sms' ? 'SMS' : 'E-mail';
  const libelle = messageDe(o.modele_cle ?? '')?.libelle ?? (o.modele_cle === 'evenement_infos' ? 'Infos pratiques' : 'Message');
  const nom = qui(o.prenom, o.nom);
  const ancre = o.objet_type === 'seance' ? `agenda/${encodeURIComponent(String(o.objet_id))}`
    : o.evenement_id ? `stages/${encodeURIComponent(o.evenement_id)}` : 'aujourdhui';
  return habiller({
    titre: 'Un message n’est pas parti',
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
    SELECT s.statut, s.client_id, s.identite_recue, t.libelle AS type, c.prenom, c.nom, m.ancien_debut, m.created_at AS annulee_le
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
  return habiller({
    titre: 'Annulation',
    precision: `${type}, ${quandCourt(debut)}`,
    phrase: `${nom} a annulé son rendez-vous, le ${jourEtMois(Number(s.annulee_le))}, à ${tard ? 'moins' : 'plus'} de 48 h.`,
    faits: [
      { nom: 'Personne', valeur: nom },
      { nom: 'Pour', valeur: `${type}\n${quand(debut)}` },
      ...(tard ? [{ nom: 'À faire', etiquette: 'À décider', valeur: 'séance due, sauf force majeure' }] : []),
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
  if (!s || s.statut !== 'prevue' || Number(s.revision) !== revision || s.par !== 'personne' || s.ancien_debut === null) return null;
  const recue = identiteRecue(s.identite_recue);
  const nom = qui(s.prenom ?? recue.prenom, s.nom ?? recue.nom) || 'Quelqu’un';
  const type = String(s.type ?? 'Séance');
  const debut = Number(s.debut);
  const ancien = Number(s.ancien_debut);
  return habiller({
    titre: 'Rendez-vous avancé',
    precision: `${nom}, ${quandCourt(debut)}`,
    phrase: `${nom} a pris un créneau libéré : son rendez-vous passe du ${quand(ancien)} au ${quand(debut)}.`,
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
  sans_confirmation: 'Make n’a jamais confirmé l’envoi',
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
  return e === 'reservation' || e === 'questionnaire' || e === 'echec' || e === 'paiement' || e === 'annulation' || e === 'avance' ? e : null;
};

type Candidat = { id: string; objet_id: string; cle_unicite: string; etat: 'prevu' | 'en_cours'; tentatives: number; prevu_le: number };

export type BilanNotifications = { examines: number; remises: number; annulees: number; attente?: 'configuration_absente' };

/**
 * Remettre les alertes dues : les `prevu`, et les `en_cours` non
 * confirmées depuis `ordre_relance_min` sous `ordre_tentatives_max`. Une
 * alerte périmée, coupée par son réglage, ou dont l'objet n'est plus à
 * annoncer est annulée. `seulement` restreint à une seule clé — la remise
 * immédiate.
 *
 * Requêtes : deux lectures, puis deux au plus par ordre. Make n'est appelé
 * qu'après avoir pris l'ordre par une mise à jour conditionnelle : deux
 * remises simultanées (la suite et le passage) n'appellent qu'une fois.
 */
export const releverLesNotifications = async (
  env: Env, maintenant: number, limite = 5, seulement?: string,
): Promise<BilanNotifications> => {
  const bilan: BilanNotifications = { examines: 0, remises: 0, annulees: 0 };
  const configuration = configurationDesNotifications(env);
  if (!configuration) return { ...bilan, attente: 'configuration_absente' };
  const db = baseClients(env);

  const [reglages, dus] = await db.batch([
    db.prepare("SELECT cle, valeur FROM reglages WHERE cle LIKE 'alerte\\_%' ESCAPE '\\'"),
    db.prepare(`
      SELECT id, objet_id, cle_unicite, etat, tentatives, prevu_le FROM ordres
      WHERE sorte = 'notification.florent' AND (?3 IS NULL OR cle_unicite = ?3) AND (
        (etat = 'prevu' AND prevu_le <= ?1)
        OR (etat = 'en_cours'
          AND confie_le <= ?1 - COALESCE((SELECT valeur FROM reglages WHERE cle = 'ordre_relance_min'), 15) * ${MINUTE}
          AND tentatives < COALESCE((SELECT valeur FROM reglages WHERE cle = 'ordre_tentatives_max'), 5))
      )
      ORDER BY prevu_le, id LIMIT ?2`).bind(maintenant, limite, seulement ?? null),
  ]);
  const masques = Object.fromEntries((reglages.results as { cle: string; valeur: number }[]).map((r) => [r.cle, Number(r.valeur)]));

  for (const o of (dus.results ?? []) as Candidat[]) {
    bilan.examines += 1;
    const evenement = evenementDe(o.cle_unicite);
    // Un réglage absent vaut « les deux » : c'était le comportement d'avant les réglages.
    const masque = evenement ? (masques[`alerte_${evenement}`] ?? 3) : 0;
    let motif: string | null = null;
    let message: Composee | null = null;
    if (!evenement) motif = 'evenement_inconnu';
    else if (maintenant - Number(o.prevu_le) > PEREMPTION_MS) motif = 'perimee';
    else if ((masque & 3) === 0) motif = 'alerte_coupee';
    else {
      message = evenement === 'reservation' ? await composerReservation(db, o.objet_id, configuration)
        : evenement === 'questionnaire' ? await composerQuestionnaire(db, o.objet_id, configuration)
          : evenement === 'paiement' ? await composerPaiement(db, o.objet_id, configuration)
            : evenement === 'annulation' ? await composerAnnulation(db, o.objet_id, configuration)
              : evenement === 'avance' ? await composerAvance(db, o.objet_id, Number(o.cle_unicite.split(':')[2]), configuration)
                : await composerEchec(db, o.objet_id, configuration);
      if (!message) motif = 'objet_change';
    }
    if (!message) {
      // Une alerte qui n'a plus lieu d'être ne se représente pas. Une alerte
      // déjà remise et jamais confirmée non plus : sans alerte sur l'alerte —
      // la console dit la même chose.
      await db.prepare(`
        UPDATE ordres SET etat = 'annule', motif = ?2, termine_le = ?3, updated_at = ?3
        WHERE id = ?1 AND etat = ?4 AND tentatives = ?5`)
        .bind(o.id, motif === 'objet_change' && evenement === 'reservation' ? 'seance_changee' : motif, maintenant, o.etat, o.tentatives).run();
      bilan.annulees += 1;
      continue;
    }
    const prise = await db.prepare(`
      UPDATE ordres SET etat = 'en_cours', tentatives = tentatives + 1, confie_le = ?2,
        premiere_remise_le = COALESCE(premiere_remise_le, ?2), updated_at = ?2
      WHERE id = ?1 AND etat = ?3 AND tentatives = ?4`).bind(o.id, maintenant, o.etat, o.tentatives).run();
    if (prise.meta.changes !== 1) continue;

    const corps: NotificationFlorent = {
      ordre: o.id, type: 'notification.florent', ...message,
      canaux: { email: (masque & 1) === 1, iphone: (masque & 2) === 2 },
    };
    try {
      await fetch(configuration.webhook, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [EN_TETE_SECRET_MAKE]: configuration.secret },
        body: JSON.stringify(corps),
        signal: AbortSignal.timeout(DELAI_REMISE_MS),
      });
    } catch {
      console.warn('incident: remise_make_echouee');
    }
    bilan.remises += 1;
  }
  return bilan;
};

/** Après une réservation du site : inscrire l'alerte, et la remettre tout de suite. */
export const notifierReservation = async (env: Env, seanceId: string, maintenant: number) => {
  const db = baseClients(env);
  await inscrireNotificationReservation(db, seanceId, maintenant).run();
  return releverLesNotifications(env, maintenant, 1, `reservation:${seanceId}`);
};
