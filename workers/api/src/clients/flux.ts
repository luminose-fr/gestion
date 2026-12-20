/**
 * L'état du Flux (vue « Flux » de Réglages, 15/12/2026) : ce qui empêche un
 * automatisme de partir, et les signalements à regarder.
 *
 * **Ce qui bloque** se lit à la source, pas dans une copie : l'interrupteur des
 * messages aux clients, l'état de chaque canal (les fonctions de la remise
 * elle-même), les coordonnées bancaires de la mise en page, les textes communs
 * absents, la borne du jour de chaque canal (le compte que fait la prise d'un
 * ordre). L'écran en tire ses lignes « N envois attendent ».
 *
 * **Les signalements** sont les alertes internes encore ouvertes, qui ne se
 * voyaient qu'en nombre : une sorte, une date, et l'objet à ouvrir (une
 * séance, un stage, une commande) — jamais un nom. « Marquer comme vu » les résout.
 *
 * Requêtes : une lecture groupée de six instructions, plus les deux lectures
 * des canaux (configuration de Google, clé de Brevo et mise en page).
 */
import { lireMiseEnPage, type SorteSignalement } from '@luminose/pratique';
import type { Env } from '../env';
import { CLE_MISE_EN_PAGE, MESSAGES } from './messages';
import { ENVOIS_OUVERTS, raisonsDesCanaux } from './ordres';

const JOUR = 24 * 3_600_000;

/** Les alertes que le Flux montre, et que « Marquer comme vu » peut résoudre. Les autres vivent dans Aujourd'hui. */
export const SIGNALEMENTS: readonly SorteSignalement[] = [
  'ecart_fiche', 'second_questionnaire', 'site_echec', 'canal_en_attente', 'borne_atteinte',
  'modele_absent', 'paiement_tardif', 'paiement_ecart', 'conversion_non_importee',
];
const LISTE_SQL = SIGNALEMENTS.map((s) => `'${s}'`).join(', ');

export type Signalement = {
  id: string; sorte: SorteSignalement; le: number;
  /** La typologie de l'objet, quand elle se déduit (un paiement de séance, de stage ou de commande). */
  typologie: 'rdv' | 'stages' | 'ventes' | null;
  /** Ce que « Voir » ouvre : une séance, un stage, la liste des commandes. */
  voir: { espace: 'seance' | 'stage' | 'oracle'; id: string | null } | null;
  /** Pour un canal, une borne ou un texte : lequel (`sms`, `emails_max_jour`, `seance_rappel`). */
  quoi: string | null;
};

export type EtatDuFlux = {
  envoisOuverts: boolean;
  canaux: { email: string | null; sms: string | null };
  /** Les coordonnées bancaires sont saisies dans la mise en page. */
  iban: boolean;
  /** La borne du jour est atteinte. */
  limites: { email: boolean; sms: boolean };
  /** Les messages communs sans texte d'e-mail (et pas coupés pour tous). */
  textesAbsents: string[];
  /** Les messages aux clients échus et pas partis, par canal. */
  enAttente: { email: number; sms: number };
  signalements: Signalement[];
};

type Ligne = Record<string, string | number | null>;

export const etatDuFlux = async (env: Env, db: D1Database, maintenant: number): Promise<EtatDuFlux> => {
  const borne = (sorte: string, reglage: string) => `(SELECT COUNT(*) FROM ordres WHERE sorte = '${sorte}' AND premiere_remise_le > ?1 - ${JOUR})
    >= COALESCE((SELECT valeur FROM reglages WHERE cle = '${reglage}'), 0)`;
  const [compteurs, page, communs, coupes, alertes] = await db.batch([
    db.prepare(`SELECT
        (SELECT valeur FROM reglages WHERE cle = '${ENVOIS_OUVERTS}') AS ouverts,
        ${borne('message.email', 'emails_max_jour')} AS limite_email,
        ${borne('message.sms', 'sms_max_jour')} AS limite_sms,
        (SELECT COUNT(*) FROM ordres WHERE sorte = 'message.email' AND etat = 'prevu' AND prevu_le <= ?1) AS attente_email,
        (SELECT COUNT(*) FROM ordres WHERE sorte = 'message.sms' AND etat = 'prevu' AND prevu_le <= ?1) AS attente_sms`).bind(maintenant),
    db.prepare(`SELECT corps FROM messages_modeles WHERE cle = ?1 AND canal = 'email' AND cible = 'commun' AND deleted_at IS NULL
      ORDER BY version DESC LIMIT 1`).bind(CLE_MISE_EN_PAGE),
    db.prepare("SELECT DISTINCT cle FROM messages_modeles WHERE canal = 'email' AND cible = 'commun' AND deleted_at IS NULL AND trim(corps) <> ''"),
    db.prepare("SELECT cle FROM messages_etats WHERE cible = 'commun' AND etat = 'off'"),
    // Une séance se retrouve par son questionnaire (`seances.questionnaire_id`), sans lire la table du questionnaire.
    db.prepare(`
      SELECT a.id, a.sorte, a.objet_type, a.objet_id, a.created_at,
        CASE a.objet_type
          WHEN 'seance' THEN a.objet_id
          WHEN 'questionnaire' THEN (SELECT s.id FROM seances s WHERE s.questionnaire_id = a.objet_id LIMIT 1)
          WHEN 'paiement' THEN (SELECT p.seance_id FROM paiements p WHERE p.id = a.objet_id)
        END AS seance,
        CASE a.objet_type
          WHEN 'evenement' THEN a.objet_id
          WHEN 'paiement' THEN (SELECT i.evenement_id FROM paiements p JOIN inscriptions i ON i.id = p.inscription_id WHERE p.id = a.objet_id)
        END AS stage
      FROM alertes a WHERE a.resolue_le IS NULL AND a.sorte IN (${LISTE_SQL})
      ORDER BY a.created_at DESC LIMIT 50`),
  ]);
  const c = (compteurs.results?.[0] ?? {}) as Ligne;
  const avecTexte = new Set((communs.results as { cle: string }[]).map((x) => x.cle));
  const coupesPourTous = new Set((coupes.results as { cle: string }[]).map((x) => x.cle));
  const canaux = await raisonsDesCanaux(env);
  return {
    envoisOuverts: Number(c.ouverts ?? 0) === 1,
    canaux,
    iban: !!lireMiseEnPage((page.results?.[0] as { corps?: string } | undefined)?.corps).iban,
    limites: { email: Number(c.limite_email) === 1, sms: Number(c.limite_sms) === 1 },
    textesAbsents: MESSAGES.filter((m) => (m.canaux as readonly string[]).includes('email') && !avecTexte.has(m.cle) && !coupesPourTous.has(m.cle)).map((m) => m.cle),
    enAttente: { email: Number(c.attente_email ?? 0), sms: Number(c.attente_sms ?? 0) },
    signalements: (alertes.results as Ligne[]).map((a) => {
      const seance = a.seance ? String(a.seance) : null;
      const stage = a.stage ? String(a.stage) : null;
      const oracle = a.objet_type === 'commande_oracle';
      return {
        id: String(a.id), sorte: a.sorte as SorteSignalement, le: Number(a.created_at),
        typologie: oracle ? 'ventes' : stage ? 'stages' : seance ? 'rdv' : null,
        voir: seance ? { espace: 'seance', id: seance } : stage ? { espace: 'stage', id: stage } : oracle ? { espace: 'oracle', id: String(a.objet_id) } : null,
        quoi: a.objet_type === 'canal' || a.objet_type === 'reglage' || a.objet_type === 'modele' ? String(a.objet_id) : null,
      } satisfies Signalement;
    }),
  };
};

/** « Marquer comme vu » : une alerte du Flux, et elle seule, se résout. `false` : rien à résoudre. */
export const marquerVu = async (db: D1Database, id: string, maintenant: number): Promise<boolean> => {
  const r = await db.prepare(`UPDATE alertes SET resolue_le = ?2, updated_at = ?2 WHERE id = ?1 AND resolue_le IS NULL AND sorte IN (${LISTE_SQL})`)
    .bind(id, maintenant).run();
  return r.meta.changes === 1;
};
