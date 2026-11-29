/**
 * Les notifications de Florent (contrat §4.1, ordre `notification.florent`) :
 * une notification sur son iPhone, par Make, à chaque réservation faite sur le
 * site — en plus de l'e-mail (demande de Florent du 29/11/2026).
 *
 * Un ordre comme les autres : inscrit sans texte, composé au départ depuis la
 * séance du moment, remis à Make avec le secret de gestion, confirmé par la
 * porte de service. Deux différences avec les e-mails, qui tiennent à l'usage :
 *
 *   - **la remise part tout de suite**, dans la suite de la réservation : une
 *     notification qui attend le passage de cinq minutes ne sert plus à grand-chose.
 *     Le passage planifié n'est que le filet ;
 *   - **une notification se périme** : passé `PEREMPTION_MS`, elle est annulée
 *     plutôt que remise. Le jour où le webhook sera posé quelque part, il ne
 *     doit pas déverser sur le téléphone l'arriéré de toutes les réservations
 *     d'avant.
 *
 * Le texte : le prénom, le nom, le type de séance, la date. **Jamais de donnée
 * de santé** (contrat §4.1) — ni questionnaire, ni note : un écran verrouillé se lit.
 */
import type { Env } from '../env';
import { baseClients } from './base';
import { inscrireOrdre, EN_TETE_SECRET_MAKE } from './ordres';
import { quand } from './messages-seances';

const MINUTE = 60_000;
const DELAI_REMISE_MS = 10_000;
/** Au-delà, la notification n'apprend plus rien à Florent : la console l'a déjà dit. */
export const PEREMPTION_MS = 2 * 3_600_000;

/** Ce que Make reçoit (contrat §4.1) : un titre, un texte court. */
export type NotificationFlorent = { ordre: string; type: 'notification.florent'; titre: string; texte: string };

const cleReservation = (seanceId: string) => `reservation:${seanceId}`;

/** L'ordre de la notification d'une réservation. Rejouée, l'inscription ne double rien. */
export const inscrireNotificationReservation = (db: D1Database, seanceId: string, maintenant: number) =>
  inscrireOrdre(db, {
    sorte: 'notification.florent', modeleCle: null, objetType: 'seance', objetId: seanceId,
    prevuLe: maintenant, cleUnicite: cleReservation(seanceId),
  }, maintenant);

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

/** Le texte d'une réservation, depuis la séance du moment. `null` : la séance n'est plus à annoncer. */
export const composerReservation = async (db: D1Database, seanceId: string, recette: boolean) => {
  const s = await db.prepare(`
    SELECT s.statut, s.debut, s.mode, s.identite_recue, t.libelle AS type, c.prenom, c.nom
    FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id
    WHERE s.id = ?1`).bind(seanceId).first<Record<string, string | number | null>>();
  if (!s || s.statut !== 'prevue') return null;
  let recue: { prenom?: string; nom?: string } = {};
  try { recue = JSON.parse(String(s.identite_recue ?? '{}')); } catch { /* sans identité reçue */ }
  const qui = `${s.prenom ?? recue.prenom ?? ''} ${s.nom ?? recue.nom ?? ''}`.replace(/\s+/g, ' ').trim() || 'Quelqu’un';
  const mode = s.mode === 'visio' ? ', en visio' : s.mode === 'appel' ? ', par téléphone' : '';
  return {
    titre: `${recette ? '[Recette] ' : ''}Nouvelle réservation`,
    texte: `${qui} a réservé : ${s.type ?? 'une séance'}, ${quand(Number(s.debut))}${mode}.`,
  };
};

type Candidat = { id: string; objet_id: string; cle_unicite: string; etat: 'prevu' | 'confie_a_make'; tentatives: number; prevu_le: number };

export type BilanNotifications = { examines: number; remises: number; annulees: number; attente?: 'configuration_absente' };

/**
 * Remettre les notifications dues : les `prevu`, et les `confie_a_make` non
 * confirmées depuis `ordre_relance_min` sous `ordre_tentatives_max`. Une
 * notification périmée ou dont la séance n'est plus prévue est annulée.
 * `seulement` restreint au seul ordre d'une séance — la remise immédiate.
 *
 * Requêtes : une lecture, puis deux au plus par ordre. Make n'est appelé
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

  const dus = await db.prepare(`
    SELECT id, objet_id, cle_unicite, etat, tentatives, prevu_le FROM ordres
    WHERE sorte = 'notification.florent' AND (?3 IS NULL OR cle_unicite = ?3) AND (
      (etat = 'prevu' AND prevu_le <= ?1)
      OR (etat = 'confie_a_make'
        AND confie_le <= ?1 - COALESCE((SELECT valeur FROM reglages WHERE cle = 'ordre_relance_min'), 15) * ${MINUTE}
        AND tentatives < COALESCE((SELECT valeur FROM reglages WHERE cle = 'ordre_tentatives_max'), 5))
    )
    ORDER BY prevu_le, id LIMIT ?2`).bind(maintenant, limite, seulement ? cleReservation(seulement) : null)
    .all<Candidat>();

  for (const o of dus.results ?? []) {
    bilan.examines += 1;
    const message = maintenant - Number(o.prevu_le) > PEREMPTION_MS
      ? null
      : await composerReservation(db, o.objet_id, configuration.recette);
    if (!message) {
      // Une notification qui n'a plus lieu d'être ne se représente pas. Une
      // notification déjà remise et jamais confirmée non plus : sans alerte —
      // l'e-mail et la console disent la même chose.
      await db.prepare(`
        UPDATE ordres SET etat = 'annule', motif = ?2, termine_le = ?3, updated_at = ?3
        WHERE id = ?1 AND etat = ?4 AND tentatives = ?5`)
        .bind(o.id, maintenant - Number(o.prevu_le) > PEREMPTION_MS ? 'perimee' : 'seance_changee', maintenant, o.etat, o.tentatives).run();
      bilan.annulees += 1;
      continue;
    }
    const prise = await db.prepare(`
      UPDATE ordres SET etat = 'confie_a_make', tentatives = tentatives + 1, confie_le = ?2,
        premiere_remise_le = COALESCE(premiere_remise_le, ?2), updated_at = ?2
      WHERE id = ?1 AND etat = ?3 AND tentatives = ?4`).bind(o.id, maintenant, o.etat, o.tentatives).run();
    if (prise.meta.changes !== 1) continue;

    const corps: NotificationFlorent = { ordre: o.id, type: 'notification.florent', ...message };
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

/** Après une réservation du site : inscrire la notification, et la remettre tout de suite. */
export const notifierReservation = async (env: Env, seanceId: string, maintenant: number) => {
  const db = baseClients(env);
  await inscrireNotificationReservation(db, seanceId, maintenant).run();
  return releverLesNotifications(env, maintenant, 1, seanceId);
};
