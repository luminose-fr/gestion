/**
 * Changer de règlement après la réservation (Florent, 21, 22 et 24/12/2026).
 *
 * Réservée « par carte », une séance se règle sur le récapitulatif du site, qui garde un
 * retour vers « Votre règlement » : la personne peut encore choisir les espèces. La
 * réservation est déjà enregistrée : on ne la refait pas, on change son règlement.
 *
 *   - `changerReglementSeance` — `POST /v1/paiement-seance/reglement` : le jeton du
 *     paiement de la séance (celui de sa page), et les espèces, pour une séance en présence.
 *   - `changerReglementInscription` — `POST /v1/inscriptions/reglement` : la référence de
 *     l'inscription à un stage, et le virement (24/12/2026 : il reste possible pour les stages).
 *
 * Avant de changer, gestion relit chez Stancer la dernière tentative : une carte débitée à
 * l'instant, que le passage n'a pas encore vue, se confirme ici, et la réponse est `recu` —
 * sinon la personne croirait devoir encore payer (essais du 25/12/2026). Stancer muet : le
 * changement se fait quand même, un paiement retrouvé plus tard l'emporte comme avant.
 *
 * Seul un règlement « carte » encore dû change : ni une séance payée ou annulée, ni une
 * inscription réglée. Ce
 * qui attendait l'issue du paiement par carte — l'e-mail de confirmation de la séance,
 * l'alerte de Florent — part tout de suite, et se compose au départ avec le nouveau
 * règlement. Le rappel de paiement n'a plus lieu d'être : des espèces ne se rappellent pas.
 *
 * Rien n'est rendu que le règlement retenu.
 */
import {
  refuser, invalide, valider, reglementSeance as schemaSeance, reglementInscription as schemaInscription, type Reponse,
} from '@luminose/contrat';
import type { Env } from '../../env';
import { baseClients, clientsReliee } from '../base';
import { verifierJeton } from '../jetons';
import { cle, inscrireMessagesSeance } from '../messages-seances';
import { inscrireMessageInscription } from '../messages-inscriptions';
import { releverLesNotifications } from '../notifications';
import { verifierPaiement, facturerApresPaiement, RELECTURE_ECHOUE_H } from '../stancer';

type Reception = { reponse: Reponse; suite: () => Promise<void> };
const RIEN = async () => {};
const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";
/** Aucun paiement abouti pour cet objet : un règlement par carte déjà fait ne se change plus. */
const SANS_PAIEMENT = (colonne: string, id: string) =>
  `NOT EXISTS (SELECT 1 FROM paiements p WHERE p.${colonne} = ${id} AND p.statut = 'reussi')`;

/** La dernière tentative qui peut encore aboutir : prête, ou manquée depuis peu (la même page Stancer accepte une autre carte). */
const TENTATIVE = (colonne: string, id: string) => `
  SELECT p.id, p.reference, p.seance_id FROM paiements p
  WHERE p.${colonne} = ${id} AND p.prestataire = 'stancer'
    AND (p.statut = 'cree' OR (p.statut = 'echoue' AND p.created_at > ?2 - ${RELECTURE_ECHOUE_H * 3_600_000}))
  ORDER BY p.created_at DESC LIMIT 1`;
type Tentative = { id: string; reference: string; seance_id: string | null };

/** Débitée à l'instant ? Rend ce que la relecture a confirmé, ou `null` : rien d'abouti, ou Stancer muet. */
const debiteeALInstant = async (env: Env, db: D1Database, lu: D1Result, maintenant: number) => {
  const t = lu.results?.[0] as Tentative | undefined;
  if (!t) return null;
  try {
    const r = await verifierPaiement(env, db, t, maintenant);
    return r.etat === 'reussi' ? r : null;
  } catch {
    console.warn('incident: verification_stancer');
    return null;
  }
};

const RECU = { ok: true, paiement: 'recu' } as Reponse;

const ouverte = (lu: D1Result) => Number((lu.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) === 1;

/**
 * `POST /v1/paiement-seance/reglement`. Deux allers-retours : la lecture (l'interrupteur,
 * la séance), puis le lot qui change le règlement sous ses conditions et avance ce qui
 * attendait la carte. Après la réponse : les messages recalculés, l'alerte remise.
 */
export const changerReglementSeance = async (env: Env, envoi: unknown, maintenant: number): Promise<Reception> => {
  const v = valider(schemaSeance, envoi);
  if (!v.valide) return { reponse: v.refus, suite: RIEN };
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  const contenu = await verifierJeton(env, v.donnees.jeton, 'paiement', maintenant);
  if (!contenu) return { reponse: refuser('lien_invalide'), suite: RIEN };
  const db = baseClients(env);
  const id = contenu.objet;
  const [reglage, lues, tentative] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`
      SELECT s.id, s.statut, s.etat_paiement, s.mode_paiement, s.revision, s.debut, s.liens_version, COALESCE(s.mode, t.lieu) AS lieu
      FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id WHERE s.id = ?1`).bind(id),
    db.prepare(TENTATIVE('seance_id', '?1')).bind(id, maintenant),
  ]);
  if (!ouverte(reglage)) return { reponse: refuser('ferme'), suite: RIEN };
  const s = lues.results?.[0] as { statut: string; etat_paiement: string; mode_paiement: string | null; revision: number; debut: number; liens_version: number; lieu: string | null } | undefined;
  // Un jeton révoqué, une séance annulée ou passée : le même refus qu'un lien faux.
  if (!s || Number(s.liens_version) !== contenu.version || s.statut !== 'prevue' || Number(s.debut) <= maintenant) {
    return { reponse: refuser('lien_invalide'), suite: RIEN };
  }
  const voulu = v.donnees.paiement;
  // Jamais d'espèces à distance (16/12/2026), comme à la réservation.
  if (s.lieu !== 'sur_place') return { reponse: invalide(['paiement']), suite: RIEN };
  // Déjà fait (un double clic, une page rechargée) : la même réponse, rien ne change.
  const etatVoulu = 'attente_especes';
  if (s.mode_paiement === voulu && s.etat_paiement === etatVoulu) return { reponse: { ok: true, paiement: voulu } as Reponse, suite: RIEN };
  if (s.mode_paiement === 'carte' && s.etat_paiement === 'payee') return { reponse: RECU, suite: RIEN };
  if (s.mode_paiement !== 'carte' || s.etat_paiement !== 'a_payer') return { reponse: refuser('lien_invalide'), suite: RIEN };
  const debitee = await debiteeALInstant(env, db, tentative, maintenant);
  if (debitee) {
    return { reponse: RECU, suite: debitee.seancePayee ? () => facturerApresPaiement(env, db, debitee.seancePayee!) : RIEN };
  }

  const revision = Number(s.revision);
  const change = `EXISTS (SELECT 1 FROM seances WHERE id = ?1 AND mode_paiement = '${voulu}' AND updated_at = ?2)`;
  const [maj] = await db.batch([
    db.prepare(`
      UPDATE seances SET mode_paiement = ?3, etat_paiement = ?4, updated_at = ?2
      WHERE id = ?1 AND statut = 'prevue' AND mode_paiement = 'carte' AND etat_paiement = 'a_payer' AND ${SANS_PAIEMENT('seance_id', '?1')}`)
      .bind(id, maintenant, voulu, etatVoulu),
    // Le rappel de paiement inscrit pour la carte : retiré.
    db.prepare(`DELETE FROM ordres WHERE etat = 'prevu' AND cle_unicite = ?3 AND ${change}`)
      .bind(id, maintenant, cle('seance_paiement_rappel', id, revision)),
    // L'e-mail de confirmation et l'alerte de Florent attendaient l'issue de la carte : maintenant.
    db.prepare(`UPDATE ordres SET prevu_le = ?2, updated_at = ?2 WHERE etat = 'prevu' AND prevu_le > ?2 AND cle_unicite IN (?3, ?4) AND ${change}`)
      .bind(id, maintenant, cle('seance_confirmation', id, revision), `reservation:${id}`),
  ]);
  if (maj.meta.changes !== 1) return { reponse: refuser('lien_invalide'), suite: RIEN };
  return {
    reponse: { ok: true, paiement: voulu } as Reponse,
    suite: async () => {
      await inscrireMessagesSeance(db, id, Date.now());
      try { await releverLesNotifications(env, Date.now(), 1, `reservation:${id}`); } catch { console.error('incident: notification_reservation'); }
    },
  };
};

/**
 * `POST /v1/inscriptions/reglement`. La même chose pour une inscription : passée au
 * virement, elle reçoit le RIB (« paiement en attente »), et l'alerte de Florent part.
 */
export const changerReglementInscription = async (env: Env, envoi: unknown, maintenant: number): Promise<Reception> => {
  const v = valider(schemaInscription, envoi);
  if (!v.valide) return { reponse: v.refus, suite: RIEN };
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  const db = baseClients(env);
  const [reglage, lues, tentative] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`
      SELECT i.id, i.statut, i.mode_paiement, e.debut, e.deleted_at
      FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id WHERE i.reference = ?1`).bind(v.donnees.inscription),
    db.prepare(TENTATIVE('inscription_id', '(SELECT i.id FROM inscriptions i WHERE i.reference = ?1)')).bind(v.donnees.inscription, maintenant),
  ]);
  if (!ouverte(reglage)) return { reponse: refuser('ferme'), suite: RIEN };
  const i = lues.results?.[0] as { id: string; statut: string; mode_paiement: string | null; debut: number; deleted_at: number | null } | undefined;
  if (i && i.mode_paiement === 'carte' && (i.statut === 'payee' || i.statut === 'confirmee')) return { reponse: RECU, suite: RIEN };
  if (!i || i.statut !== 'retenue' || i.deleted_at !== null || Number(i.debut) <= maintenant) return { reponse: refuser('lien_invalide'), suite: RIEN };
  if (i.mode_paiement === 'virement') return { reponse: { ok: true, paiement: 'virement' } as Reponse, suite: RIEN };
  if (i.mode_paiement !== 'carte') return { reponse: refuser('lien_invalide'), suite: RIEN };
  if (await debiteeALInstant(env, db, tentative, maintenant)) return { reponse: RECU, suite: RIEN };

  const change = `EXISTS (SELECT 1 FROM inscriptions WHERE id = ?5 AND mode_paiement = 'virement' AND updated_at = ${Math.trunc(maintenant)})`;
  const [maj] = await db.batch([
    // `retenue_jusqua` : par virement, l'instant du choix (comme à l'inscription).
    db.prepare(`
      UPDATE inscriptions SET mode_paiement = 'virement', retenue_jusqua = ?2, updated_at = ?2
      WHERE id = ?1 AND statut = 'retenue' AND mode_paiement = 'carte' AND ${SANS_PAIEMENT('inscription_id', '?1')}`)
      .bind(i.id, maintenant),
    // Le RIB, et un lien pour payer par carte quand même.
    inscrireMessageInscription(db, 'inscription_paiement_attente', i.id, maintenant, change),
    // L'alerte de Florent attendait l'issue de la carte : maintenant.
    db.prepare(`UPDATE ordres SET prevu_le = ?2, updated_at = ?2 WHERE etat = 'prevu' AND prevu_le > ?2 AND cle_unicite = ?3
      AND EXISTS (SELECT 1 FROM inscriptions WHERE id = ?1 AND mode_paiement = 'virement')`)
      .bind(i.id, maintenant, `inscription:${i.id}`),
  ]);
  if (maj.meta.changes !== 1) return { reponse: refuser('lien_invalide'), suite: RIEN };
  return {
    reponse: { ok: true, paiement: 'virement' } as Reponse,
    suite: async () => {
      try { await releverLesNotifications(env, Date.now(), 1, `inscription:${i.id}`); } catch { console.error('incident: notification_inscription'); }
    },
  };
};
