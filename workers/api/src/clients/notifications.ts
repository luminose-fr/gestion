/**
 * Les alertes de Florent (contrat §4.1, ordre `notification.florent` ; SPEC
 * §14.6.4) : ce qui arrive sans lui, il l'apprend par e-mail, sur son iPhone,
 * ou les deux — à chaque évènement son réglage (demandes du 29/11 et du
 * 01/12/2026).
 *
 *   - `reservation:<séance>` — une réservation faite sur le site ;
 *   - `questionnaire:<questionnaire>` — un questionnaire de santé reçu ;
 *   - `echec:<ordre>` — un e-mail ou un SMS qui n'est pas parti ;
 *   - `paiement:<paiement>` — un paiement en ligne abouti (§14.6.6).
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
 * Le texte : un prénom, un nom, un type de séance, une date. **Jamais de donnée
 * de santé** (contrat §4.1) — d'un questionnaire, seulement qu'il est arrivé :
 * un écran verrouillé se lit, un e-mail se transfère.
 */
import type { Env } from '../env';
import { baseClients } from './base';
import { inscrireOrdre, EN_TETE_SECRET_MAKE } from './ordres';
import { quand } from './messages-seances';
import { lireIdentite, destinataireDepuis } from './sensible';

const MINUTE = 60_000;
const DELAI_REMISE_MS = 10_000;
/** Au-delà, l'alerte n'apprend plus rien à Florent : la console l'a déjà dit. */
export const PEREMPTION_MS = 2 * 3_600_000;

export type Evenement = 'reservation' | 'questionnaire' | 'echec' | 'paiement';

/** Ce que Make reçoit (contrat §4.1) : un titre, un texte court, les canaux voulus. */
export type NotificationFlorent = {
  ordre: string; type: 'notification.florent'; titre: string; texte: string;
  canaux: { email: boolean; iphone: boolean };
};

const OBJETS: Record<Evenement, string> = { reservation: 'seance', questionnaire: 'questionnaire', echec: 'ordre', paiement: 'paiement' };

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

type Configuration = { webhook: string; secret: string; recette: boolean };

/**
 * Sans webhook ni secret, rien ne part et rien ne casse : l'ordre se périme.
 * C'est l'état de la production tant que Florent n'en a pas décidé autrement.
 */
export const configurationDesNotifications = (env: Env): Configuration | null => {
  const webhook = env.MAKE_WEBHOOK_NOTIFICATION_FLORENT?.trim();
  const secret = env.MAKE_SECRET?.trim();
  if (!webhook || !/^https:\/\//.test(webhook) || !secret) return null;
  return { webhook, secret, recette: env.ENVIRONNEMENT !== 'production' };
};

const qui = (prenom: unknown, nom: unknown) => `${prenom ?? ''} ${nom ?? ''}`.replace(/\s+/g, ' ').trim();

const identiteRecue = (brute: unknown): { prenom?: string; nom?: string } => {
  try { return JSON.parse(String(brute ?? '{}')); } catch { return {}; }
};

/** Le texte d'une réservation, depuis la séance du moment. `null` : la séance n'est plus à annoncer. */
export const composerReservation = async (db: D1Database, seanceId: string, recette: boolean) => {
  const s = await db.prepare(`
    SELECT s.statut, s.debut, s.mode, s.identite_recue, t.libelle AS type, c.prenom, c.nom
    FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id
    WHERE s.id = ?1`).bind(seanceId).first<Record<string, string | number | null>>();
  if (!s || s.statut !== 'prevue') return null;
  const recue = identiteRecue(s.identite_recue);
  const mode = s.mode === 'visio' ? ', en visio' : s.mode === 'appel' ? ', par téléphone' : '';
  return {
    titre: `${recette ? '[Recette] ' : ''}Nouvelle réservation`,
    texte: `${qui(s.prenom ?? recue.prenom, s.nom ?? recue.nom) || 'Quelqu’un'} a réservé : ${s.type ?? 'une séance'}, ${quand(Number(s.debut))}${mode}.`,
  };
};

/** Un questionnaire reçu : qui, et rien de ce qu'il dit. `null` : il n'existe plus (effacé). */
const composerQuestionnaire = async (db: D1Database, questionnaireId: string, recette: boolean) => {
  const vu = destinataireDepuis(await lireIdentite(db, questionnaireId).first());
  if (!vu) return null;
  return {
    titre: `${recette ? '[Recette] ' : ''}Questionnaire reçu`,
    texte: `${qui(vu.destinataire?.prenom, vu.destinataire?.nom) || 'Quelqu’un'} a envoyé son questionnaire de santé. Il est à relire dans la console.`,
  };
};

/**
 * Un paiement en ligne abouti : qui, pour quoi, combien. Payé après que la
 * place a été rendue, le titre le dit : Florent rembourse ou réinscrit.
 */
const composerPaiement = async (db: D1Database, paiementId: string, recette: boolean) => {
  const p = await db.prepare(`
    SELECT p.statut, p.montant_centimes, p.prestataire, s.debut, i.statut AS inscription_statut, e.nom AS evenement,
      COALESCE(cs.prenom, ci.prenom, json_extract(s.identite_recue, '$.prenom'), json_extract(i.identite_recue, '$.prenom')) AS prenom,
      COALESCE(cs.nom, ci.nom, json_extract(s.identite_recue, '$.nom'), json_extract(i.identite_recue, '$.nom')) AS nom
    FROM paiements p
    LEFT JOIN seances s ON s.id = p.seance_id LEFT JOIN clients cs ON cs.id = s.client_id
    LEFT JOIN inscriptions i ON i.id = p.inscription_id LEFT JOIN clients ci ON ci.id = i.client_id
    LEFT JOIN evenements e ON e.id = i.evenement_id
    WHERE p.id = ?1`).bind(paiementId).first<Record<string, string | number | null>>();
  if (!p || p.statut !== 'reussi') return null;
  const montant = `${(Number(p.montant_centimes) / 100).toLocaleString('fr-FR', { minimumFractionDigits: Number(p.montant_centimes) % 100 ? 2 : 0 })} €`;
  const pourQuoi = p.evenement ? `« ${p.evenement} »` : p.debut !== null ? `la séance du ${quand(Number(p.debut))}` : 'un paiement';
  const tardif = p.evenement !== null && !['payee', 'confirmee'].includes(String(p.inscription_statut));
  return {
    titre: `${recette ? '[Recette] ' : ''}${tardif ? 'Paiement arrivé après la place rendue' : 'Paiement reçu'}`,
    texte: `${qui(p.prenom, p.nom) || 'Quelqu’un'} a payé ${montant} pour ${pourQuoi}.${tardif ? ' La place n’est plus gardée : à rembourser ou à réinscrire.' : ''}`,
  };
};

const LIBELLES: Record<string, string> = {
  seance_confirmation: 'de confirmation', seance_rappel: 'de rappel', seance_annulation: 'd’annulation',
  questionnaire_accuse: 'd’accusé de réception',
};

/** Un message parti en échec : lequel, pour qui. `null` : l'ordre n'est plus en échec. */
const composerEchec = async (db: D1Database, ordreId: string, recette: boolean) => {
  const o = await db.prepare(`
    SELECT o.etat, o.sorte, o.modele_cle, c.prenom, c.nom, s.identite_recue
    FROM ordres o LEFT JOIN seances s ON o.objet_type = 'seance' AND s.id = o.objet_id LEFT JOIN clients c ON c.id = s.client_id
    WHERE o.id = ?1`).bind(ordreId).first<Record<string, string | null>>();
  if (!o || o.etat !== 'echec') return null;
  const recue = identiteRecue(o.identite_recue);
  const canal = o.sorte === 'message.sms' ? 'Le SMS' : 'L’e-mail';
  const pour = qui(o.prenom ?? recue.prenom, o.nom ?? recue.nom);
  return {
    titre: `${recette ? '[Recette] ' : ''}Un message n’est pas parti`,
    texte: `${canal} ${LIBELLES[o.modele_cle ?? ''] ?? ''}${pour ? ` pour ${pour}` : ''} n’a pas pu partir. Voir « À traiter » dans la console.`
      .replace(/\s+/g, ' '),
  };
};

const evenementDe = (cleUnicite: string): Evenement | null => {
  const e = cleUnicite.split(':')[0];
  return e === 'reservation' || e === 'questionnaire' || e === 'echec' || e === 'paiement' ? e : null;
};

type Candidat = { id: string; objet_id: string; cle_unicite: string; etat: 'prevu' | 'confie_a_make'; tentatives: number; prevu_le: number };

export type BilanNotifications = { examines: number; remises: number; annulees: number; attente?: 'configuration_absente' };

/**
 * Remettre les alertes dues : les `prevu`, et les `confie_a_make` non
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
        OR (etat = 'confie_a_make'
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
    let message: { titre: string; texte: string } | null = null;
    if (!evenement) motif = 'evenement_inconnu';
    else if (maintenant - Number(o.prevu_le) > PEREMPTION_MS) motif = 'perimee';
    else if ((masque & 3) === 0) motif = 'alerte_coupee';
    else {
      message = evenement === 'reservation' ? await composerReservation(db, o.objet_id, configuration.recette)
        : evenement === 'questionnaire' ? await composerQuestionnaire(db, o.objet_id, configuration.recette)
          : evenement === 'paiement' ? await composerPaiement(db, o.objet_id, configuration.recette)
            : await composerEchec(db, o.objet_id, configuration.recette);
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
      UPDATE ordres SET etat = 'confie_a_make', tentatives = tentatives + 1, confie_le = ?2,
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
