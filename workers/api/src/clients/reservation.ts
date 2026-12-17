/**
 * Les réglages de la réservation (SPEC §15.3) : les types, la semaine type,
 * les dates d'exception, les réglages. Des tables sans personne : la
 * suppression y est logique, et une semaine ou une date se remplace en un lot.
 */
import { newId } from '../db';

type Brut = Record<string, unknown>;

/** Les clés de `reglages` que la console peut changer. Une phase qui en ajoute les ajoute ici. */
export const REGLAGES_CONNUS = [
  // `retenue_virement_h` n'en est plus (17/12/2026) : depuis le 03/12, une place gardée pour un
  // virement ne se rend plus, et ce délai ne réglait plus rien. Sa ligne reste en base, ignorée.
  'rappel_email_avant_h', 'rappel_sms_avant_h', 'retenue_carte_h',
  'liste_attente_creneau_min_h', 'liste_attente_seance_min_h', 'liste_attente_personnes_max',
  // Phase S2a : les bornes de la porte publique et des ordres. L'interrupteur
  // (`porte_publique_ouverte`) n'en est pas : il a sa route, et sa confirmation.
  'commandes_questionnaire_max_jour', 'commandes_reservation_max_jour', 'emails_max_jour', 'recus_garde_h', 'ordre_relance_min', 'ordre_tentatives_max',
  // Les SMS et les alertes de Florent (§14.6.3, §14.6.4) : l'heure des rappels,
  // la borne des SMS, et un masque par évènement (1 e-mail, 2 iPhone, 3 les deux).
  'rappel_heure', 'sms_max_jour', 'alerte_reservation', 'alerte_annulation', 'alerte_questionnaire', 'alerte_echec',
  // Lot 07 : le rappel de paiement, J-n à l'heure des rappels.
  'rappel_paiement_avant_h',
  // Lot 5 du 13/12/2026 : le rappel du questionnaire de santé, J-3 par défaut ; 0 le coupe.
  'rappel_questionnaire_avant_h',
  // Le paiement en ligne (§14.6.6) : la borne des inscriptions du site, l'alerte d'un paiement reçu.
  'commandes_inscription_max_jour', 'alerte_paiement',
  // Un créneau libéré (§14.6.8) : l'alerte d'un rendez-vous avancé par la personne.
  'alerte_avance',
  // Une inscription vaut sans paiement (03/12/2026) : le rappel, « À contacter », la borne
  // des inscriptions non payées venues du site sur un même stage.
  'relance_inscription_h', 'relance_avant_stage_h', 'a_contacter_inscription_h', 'a_contacter_avant_stage_h',
  'retenues_site_max_evenement',
  // La lettre d'information, inscrite dans Brevo par gestion (§14.6.9) : le numéro de la liste.
  'newsletter_liste_brevo',
  'conversion_valeur_centimes',
  // L'Oracle (§14.6.9, lot 7) : le prix d'un exemplaire port compris, la part du port ; l'alerte d'une commande.
  'oracle_prix_centimes', 'oracle_port_centimes', 'alerte_commande',
  // 13/12/2026 : un paiement que Stancer refuse de créer ; la veille, un questionnaire manquant.
  'alerte_paiement_refuse', 'alerte_questionnaire_manquant',
  // Lot 6 : l'agenda Google qui n'a pas pu suivre une séance. Absent, il vaut 3 (e-mail et appareils).
  'alerte_agenda',
  // 16/12/2026 : le règlement choisi d'une séance — le rappel du virement (J-4), l'alerte de J-2.
  'rappel_virement_avant_h', 'alerte_virement_attendu',
  // 16/12/2026 : un geste, une alerte — l'inscription à un stage a la sienne.
  'alerte_inscription',
  // 17/12/2026 : les créneaux que le site garde en même temps, réglables dans Limites.
  'blocages_max_simultanes',
] as const;
export type CleReglage = (typeof REGLAGES_CONNUS)[number];

/** Les types, la semaine, les dates à venir et les réglages : une lecture groupée de quatre instructions. */
export const lireReservation = async (db: D1Database, aPartirDu: string) => {
  const [types, semaine, dates, reglages] = await db.batch([
    db.prepare(`
      SELECT id, cle, libelle, nature, duree_min, marge_apres_min, pas_min, lieu, montant_centimes, etat_paiement_defaut,
        questionnaire_requis, conditions_annulation, liste_attente_proposee, fenetre_debut_h, fenetre_fin_h,
        reservable_en_ligne, actif, ordre
      FROM types_seance WHERE deleted_at IS NULL ORDER BY ordre, cle`),
    db.prepare('SELECT id, jour, debut, fin FROM horaires WHERE deleted_at IS NULL ORDER BY jour, debut'),
    db.prepare(`
      SELECT id, date, debut, fin FROM horaires_dates
      WHERE deleted_at IS NULL AND date >= ?1 ORDER BY date, debut`).bind(aPartirDu),
    db.prepare('SELECT cle, valeur FROM reglages ORDER BY cle'),
  ]);
  return {
    types: types.results as Brut[], semaine: semaine.results as Brut[],
    dates: dates.results as Brut[], reglages: reglages.results as Brut[],
  };
};

export type ChampsType = Partial<{
  libelle: string; etatPaiementDefaut: 'a_payer' | 'offerte'; questionnaireRequis: boolean; listeAttenteProposee: boolean; dureeMin: number; margeApresMin: number; pasMin: number; lieu: 'sur_place' | 'visio' | 'visio_ou_appel';
  montantCentimes: number; fenetreDebutH: number; fenetreFinH: number;
  reservableEnLigne: boolean; actif: boolean; ordre: number;
}>;

const COLONNES_TYPE: Record<keyof ChampsType, string> = {
  libelle: 'libelle', etatPaiementDefaut: 'etat_paiement_defaut', questionnaireRequis: 'questionnaire_requis', listeAttenteProposee: 'liste_attente_proposee', dureeMin: 'duree_min', margeApresMin: 'marge_apres_min', pasMin: 'pas_min', lieu: 'lieu',
  montantCentimes: 'montant_centimes', fenetreDebutH: 'fenetre_debut_h', fenetreFinH: 'fenetre_fin_h',
  reservableEnLigne: 'reservable_en_ligne', actif: 'actif', ordre: 'ordre',
};

/** La clé d'un type ne change pas : elle n'est pas dans la liste. */
export const modifierType = async (db: D1Database, id: string, champs: ChampsType, maintenant: number): Promise<boolean> => {
  const sets: string[] = [];
  const valeurs: unknown[] = [id, maintenant];
  for (const [cle, colonne] of Object.entries(COLONNES_TYPE)) {
    const v = champs[cle as keyof ChampsType];
    if (v === undefined) continue;
    valeurs.push(typeof v === 'boolean' ? (v ? 1 : 0) : v);
    sets.push(`${colonne} = ?${valeurs.length}`);
  }
  const r = await db.prepare(`UPDATE types_seance SET ${[...sets, 'updated_at = ?2'].join(', ')} WHERE id = ?1 AND deleted_at IS NULL`)
    .bind(...valeurs).run();
  return r.meta.changes === 1;
};

/**
 * L'ordre des types, en un lot (retours du 28/11, §2.6 : on glisse une ligne).
 * Le rang suit la liste reçue, de 10 en 10 ; un type absent de la liste garde le sien.
 */
export const ordonnerTypes = async (db: D1Database, ids: string[], maintenant: number) => {
  if (ids.length === 0) return;
  await db.batch(ids.map((id, i) => db.prepare('UPDATE types_seance SET ordre = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL')
    .bind(id, (i + 1) * 10, maintenant)));
};

export type PlageJour = { jour: number; debut: string; fin: string };

/** Remplace la semaine type en un lot : l'ancienne est retirée (logiquement), la nouvelle posée. */
export const remplacerSemaine = async (db: D1Database, plages: PlageJour[], maintenant: number) => {
  await db.batch([
    db.prepare('UPDATE horaires SET deleted_at = ?1, updated_at = ?1 WHERE deleted_at IS NULL').bind(maintenant),
    ...plages.map((p) => db.prepare(`
      INSERT INTO horaires (id, jour, debut, fin, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)`)
      .bind(newId(), p.jour, p.debut, p.fin, maintenant)),
  ]);
};

/**
 * Les plages d'une date, en un lot. Une liste vide ferme la journée : une
 * ligne sans plage (`debut` et `fin` vides), comme le schéma le prévoit.
 */
export const poserDate = async (db: D1Database, date: string, plages: { debut: string; fin: string }[], maintenant: number) => {
  const lignes = plages.length === 0 ? [{ debut: null, fin: null }] : plages;
  await db.batch([
    db.prepare('UPDATE horaires_dates SET deleted_at = ?2, updated_at = ?2 WHERE date = ?1 AND deleted_at IS NULL').bind(date, maintenant),
    ...lignes.map((p) => db.prepare(`
      INSERT INTO horaires_dates (id, date, debut, fin, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)`)
      .bind(newId(), date, p.debut, p.fin, maintenant)),
  ]);
};

/** Retirer l'exception rend la date à la semaine type. */
export const retirerDate = async (db: D1Database, date: string, maintenant: number): Promise<boolean> => {
  const r = await db.prepare('UPDATE horaires_dates SET deleted_at = ?2, updated_at = ?2 WHERE date = ?1 AND deleted_at IS NULL')
    .bind(date, maintenant).run();
  return r.meta.changes > 0;
};

/** Les réglages, par clé connue, en un lot. */
export const modifierReglages = async (db: D1Database, valeurs: Partial<Record<CleReglage, number>>, maintenant: number) => {
  const entrees = Object.entries(valeurs).filter(([, v]) => v !== undefined);
  if (entrees.length === 0) return;
  await db.batch(entrees.map(([cle, v]) =>
    db.prepare('UPDATE reglages SET valeur = ?2, updated_at = ?3 WHERE cle = ?1').bind(cle, v, maintenant)));
};
