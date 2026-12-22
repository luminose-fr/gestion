/**
 * Changer de règlement après la réservation (Florent, 21 et 22/12/2026).
 *
 * Réservée « par carte », une séance se règle sur le récapitulatif du site, qui garde un
 * retour vers « Votre règlement » : la personne peut encore choisir les espèces. La
 * réservation est déjà enregistrée : on ne la refait pas, on change son règlement.
 *
 *   - `changerReglementSeance` — `POST /v1/paiement-seance/reglement` : le jeton du
 *     paiement de la séance (celui de sa page), et les espèces, pour une séance en présence.
 *
 * Seul un règlement « carte » encore dû change : ni une séance payée, ni une annulée. Ce
 * qui attendait l'issue du paiement par carte — l'e-mail de confirmation de la séance,
 * l'alerte de Florent — part tout de suite, et se compose au départ avec le nouveau
 * règlement. Le rappel de paiement n'a plus lieu d'être : des espèces ne se rappellent pas.
 *
 * Rien n'est rendu que le règlement retenu.
 */
import {
  refuser, invalide, valider, reglementSeance as schemaSeance, type Reponse,
} from '@luminose/contrat';
import type { Env } from '../../env';
import { baseClients, clientsReliee } from '../base';
import { verifierJeton } from '../jetons';
import { cle, inscrireMessagesSeance } from '../messages-seances';
import { releverLesNotifications } from '../notifications';

type Reception = { reponse: Reponse; suite: () => Promise<void> };
const RIEN = async () => {};
const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";
/** Aucun paiement abouti pour cet objet : un règlement par carte déjà fait ne se change plus. */
const SANS_PAIEMENT = (colonne: string, id: string) =>
  `NOT EXISTS (SELECT 1 FROM paiements p WHERE p.${colonne} = ${id} AND p.statut = 'reussi')`;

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
  const [reglage, lues] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`
      SELECT s.id, s.statut, s.etat_paiement, s.mode_paiement, s.revision, s.debut, s.liens_version, COALESCE(s.mode, t.lieu) AS lieu
      FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id WHERE s.id = ?1`).bind(id),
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
  if (s.mode_paiement !== 'carte' || s.etat_paiement !== 'a_payer') return { reponse: refuser('lien_invalide'), suite: RIEN };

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
