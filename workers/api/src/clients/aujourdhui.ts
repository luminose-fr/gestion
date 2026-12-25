/**
 * L'écran Aujourd'hui (refonte de la console, lot 3 — docs/refonte/01, §3).
 *
 * Une lecture groupée, en UN aller-retour de dix instructions, chacune
 * bornée : son nombre de requêtes ne dépend pas du volume (CLAUDE.md, « Pas
 * de N+1 »).
 *
 * **Règle d'admission d'À traiter.** Une ligne n'y entre que si elle attend un
 * geste de Florent, mène à UN écran où ce geste se fait, et disparaît quand il
 * est fait. D'où, pour l'instant, deux sortes seulement, faites toutes deux
 * dans l'écran de la séance :
 *
 * - « Terminer la séance restée prévue » : une séance passée, encore `prevue` ;
 *   elle sort dès qu'on lui donne un statut.
 * - « Écrire les notes » : une séance réalisée des quatorze derniers jours,
 *   sans notes ; elle sort à la première frappe enregistrée.
 *
 * - « Relire le questionnaire » (lot 8) : reçu, pas relu, pour une séance des
 *   sept prochains jours ; elle sort quand on le marque relu.
 *
 * - « Rattacher la réservation » (lot 8) : une séance reçue sans fiche ; elle
 *   sort quand elle est rattachée, depuis l'écran Rattacher.
 *
 * - « Contacter » (03/12/2026) : une inscription à un stage restée sans
 *   paiement au-delà du délai réglé ; elle mène au stage, où « Marquer
 *   contactée » la fait sortir — comme un paiement, une désinscription.
 *
 * - « Saisir les coordonnées bancaires » (06/12/2026) : le message « Votre
 *   place est gardée, le temps de votre virement » ne part pas sans elles ;
 *   la ligne mène à Réglages › Flux › Mise en page, et sort quand l'IBAN y
 *   est — le message part alors au passage suivant.
 *
 * - « Remettre dans l'agenda, ou annuler » (25/12/2026) : une séance à venir
 *   effacée à la main dans Google Agenda ; elle sort quand la séance est
 *   annulée ou revenue dans l'agenda.
 *
 * - « Deux fiches pour la même personne ? » (25/12/2026) : le site a créé une
 *   fiche du même nom et du même téléphone qu'une autre (jumelles.ts) ; elle
 *   mène à Rattacher, où « Marquer comme vu » la fait sortir.
 *
 * Les autres alertes entreront avec leurs écrans : une ligne qui mène à une
 * impasse apprend à ne plus lire la liste.
 *
 * Des listes : l'état d'une note ou d'un questionnaire, jamais leur contenu
 * (04, §4) — les deux fragments viennent de `sensible.ts`.
 */
import { etatQuestionnaireSql, notesEcritesSql } from './sensible';
import { effaceeDeLAgendaSql } from './alertes';
import { fichesJumellesSql } from './jumelles';
import { MESSAGE_DU_VIREMENT, MOTIF_SANS_COORDONNEES } from './messages';

type Brut = Record<string, unknown>;

/** Le soir, le lendemain matin s'ajoute à la journée. */
export const HEURE_DU_SOIR = 18;
/** Les notes s'attendent deux semaines ; au-delà, la séance n'est plus « à traiter ». */
export const JOURS_DES_NOTES = 14;
/** Une séance restée « prévue » se signale deux mois ; au-delà, c'est de l'historique. */
export const JOURS_DES_SEANCES_PREVUES = 60;
/** Ce que chaque sorte d'À traiter rend au plus. */
export const LIGNES_PAR_SORTE = 30;

const SEANCE = `
  s.id, s.debut, s.duree_min, s.statut, s.etat_paiement, s.mode, s.provenance, s.libelle_importe, s.questionnaire_id,
  t.id AS type_id, t.cle AS type_cle, t.libelle AS type_libelle, t.nature AS type_nature, t.questionnaire_requis,
  c.id AS client_id, c.origine AS client_origine, c.mot_cle_google_ads,
  COALESCE(c.prenom, json_extract(s.identite_recue, '$.prenom')) AS personne_prenom,
  COALESCE(c.nom, json_extract(s.identite_recue, '$.nom')) AS personne_nom`;

const JOINTURES = `
  FROM seances s
  LEFT JOIN clients c ON c.id = s.client_id
  LEFT JOIN types_seance t ON t.id = s.type_seance_id`;

const FIN = `(s.debut + s.duree_min * 60000)`;

/** Un questionnaire non relu se signale une semaine avant sa séance. */
export const JOURS_DU_QUESTIONNAIRE = 7;

export type LectureAujourdhui = {
  journee: Brut[]; prochaine: Brut | null; aClore: Brut[]; notes: Brut[]; aRelire: Brut[]; aRattacher: Brut[]; aContacter: Brut[];
  /** Les messages du virement qui attendent les coordonnées bancaires. */
  virementsEnAttente: Brut[];
  effaceesAgenda: Brut[]; jumelles: Brut[];
};

/**
 * `du`–`au` : la journée affichée (le lendemain midi s'y ajoute le soir, c'est
 * l'appelant qui le décide). `maintenant` sépare le passé de l'avenir.
 */
export const lireAujourdhui = async (db: D1Database, du: number, au: number, maintenant: number): Promise<LectureAujourdhui> => {
  const [journee, prochaine, aClore, notes, aRelire, aRattacher, aContacter, virements, effacees, jumelles] = await db.batch([
    db.prepare(`
      SELECT ${SEANCE}, ${etatQuestionnaireSql('s')} AS questionnaire, ${notesEcritesSql('s')} AS notes_ecrites
      ${JOINTURES}
      WHERE s.debut >= ?1 AND s.debut < ?2 AND s.statut <> 'annulee'
      ORDER BY s.debut, s.id LIMIT 40`).bind(du, au),
    // La prochaine séance : celle qui est en cours, sinon la suivante.
    db.prepare(`
      SELECT ${SEANCE}, ${etatQuestionnaireSql('s')} AS questionnaire
      ${JOINTURES}
      WHERE s.statut = 'prevue' AND ${FIN} > ?1
      ORDER BY s.debut, s.id LIMIT 1`).bind(maintenant),
    db.prepare(`
      SELECT ${SEANCE}
      ${JOINTURES}
      WHERE s.statut = 'prevue' AND ${FIN} <= ?1 AND s.debut >= ?2
      ORDER BY s.debut, s.id LIMIT ${LIGNES_PAR_SORTE}`).bind(maintenant, maintenant - JOURS_DES_SEANCES_PREVUES * 86_400_000),
    db.prepare(`
      SELECT ${SEANCE}
      ${JOINTURES}
      WHERE s.statut = 'realisee' AND ${FIN} <= ?1 AND s.debut >= ?2 AND NOT ${notesEcritesSql('s')}
      ORDER BY s.debut, s.id LIMIT ${LIGNES_PAR_SORTE}`).bind(maintenant, maintenant - JOURS_DES_NOTES * 86_400_000),
    // Un questionnaire reçu et pas relu, pour une séance des sept prochains jours (lot 8 : l'écran existe).
    db.prepare(`
      SELECT ${SEANCE}
      ${JOINTURES}
      WHERE s.statut = 'prevue' AND s.debut >= ?1 AND s.debut < ?2 AND ${etatQuestionnaireSql('s')} = 'non_relu'
      ORDER BY s.debut, s.id LIMIT ${LIGNES_PAR_SORTE}`).bind(maintenant, maintenant + JOURS_DU_QUESTIONNAIRE * 86_400_000),
    // Une réservation reçue sans fiche (« à rapprocher »), tant qu'elle compte encore.
    db.prepare(`
      SELECT ${SEANCE}
      ${JOINTURES}
      WHERE s.client_id IS NULL AND s.statut <> 'annulee' AND s.debut >= ?1
      ORDER BY s.debut, s.id LIMIT ${LIGNES_PAR_SORTE}`).bind(maintenant - JOURS_DES_SEANCES_PREVUES * 86_400_000),
    // Une inscription « À contacter » : retenue, sans paiement, d'un stage à venir.
    db.prepare(`
      SELECT i.id, e.id AS evenement_id, e.nom AS evenement, e.debut, a.created_at AS depuis,
        COALESCE(c.prenom, json_extract(i.identite_recue, '$.prenom')) AS personne_prenom,
        COALESCE(c.nom, json_extract(i.identite_recue, '$.nom')) AS personne_nom
      FROM alertes a JOIN inscriptions i ON i.id = a.objet_id JOIN evenements e ON e.id = i.evenement_id
        LEFT JOIN clients c ON c.id = i.client_id
      WHERE a.sorte = 'a_contacter' AND a.objet_type = 'inscription' AND a.resolue_le IS NULL
        AND i.statut = 'retenue' AND e.deleted_at IS NULL AND e.debut > ?1
      ORDER BY e.debut, i.id LIMIT ${LIGNES_PAR_SORTE}`).bind(maintenant),
    // Un message du virement retenu faute de coordonnées bancaires, pour une inscription
    // qui l'attend toujours (sinon, il s'annulera de lui-même une fois l'IBAN saisi).
    db.prepare(`
      SELECT i.id, e.id AS evenement_id, e.nom AS evenement, e.debut,
        COALESCE(c.prenom, json_extract(i.identite_recue, '$.prenom')) AS personne_prenom,
        COALESCE(c.nom, json_extract(i.identite_recue, '$.nom')) AS personne_nom
      FROM ordres o JOIN inscriptions i ON i.id = o.objet_id JOIN evenements e ON e.id = i.evenement_id
        LEFT JOIN clients c ON c.id = i.client_id
      WHERE o.sorte = 'message.email' AND o.modele_cle = ?2 AND o.etat = 'prevu' AND o.motif = ?3
        AND i.statut = 'retenue' AND e.deleted_at IS NULL AND e.debut > ?1
      ORDER BY e.debut, i.id LIMIT ${LIGNES_PAR_SORTE}`).bind(maintenant, MESSAGE_DU_VIREMENT, MOTIF_SANS_COORDONNEES),
    db.prepare(`
      SELECT ${SEANCE}
      ${JOINTURES}
      WHERE s.statut = 'prevue' AND s.debut > ?1 AND ${effaceeDeLAgendaSql('s')}
      ORDER BY s.debut, s.id LIMIT ${LIGNES_PAR_SORTE}`).bind(maintenant),
    db.prepare(fichesJumellesSql(LIGNES_PAR_SORTE)),
  ]);
  return {
    journee: journee.results as Brut[],
    prochaine: (prochaine.results[0] as Brut | undefined) ?? null,
    aClore: aClore.results as Brut[],
    notes: notes.results as Brut[],
    aRelire: aRelire.results as Brut[],
    aRattacher: aRattacher.results as Brut[],
    aContacter: aContacter.results as Brut[],
    virementsEnAttente: virements.results as Brut[],
    effaceesAgenda: effacees.results as Brut[],
    jumelles: jumelles.results as Brut[],
  };
};

/**
 * D'où vient la personne, en une ligne — pour un entretien préalable
 * seulement (01, §3). La séance d'abord (ce que le site a reçu à la
 * réservation), puis la fiche. Le mot-clé n'arrive du site que par
 * `utm_term` : un clic d'annonce seul ne le donne pas (02, T2).
 */
export const provenanceEnClair = (s: Brut): string | null => {
  let recue: { clic?: { type?: string }; utm?: Record<string, string> } | null = null;
  try { recue = s.provenance ? JSON.parse(String(s.provenance)) : null; } catch { recue = null; }
  const utm = recue?.utm ?? {};
  const motCle = utm.utm_term || (s.mot_cle_google_ads ? String(s.mot_cle_google_ads) : '');
  const google = recue?.clic?.type === 'gclid' || /google/i.test(utm.utm_source ?? '') || /google/i.test(String(s.client_origine ?? ''));
  const source = google ? 'Google Ads' : (utm.utm_source || (s.client_origine ? String(s.client_origine) : ''));
  if (!source && !motCle) return null;
  return [source, motCle ? `mot-clé : ${motCle}` : ''].filter(Boolean).join(' · ');
};
