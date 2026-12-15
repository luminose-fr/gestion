/**
 * Les blocages (Florent, 15/12/2026) : un créneau ou une place de stage gardé
 * quinze minutes, le temps que la personne finisse de s'inscrire (migration 0030).
 *
 * Ici, les fragments SQL que les portes composent dans leurs propres lots : la
 * lecture des créneaux, la décision d'une réservation et celle d'une inscription
 * comptent les blocages vivants des AUTRES — le sien, désigné par son jeton, ne
 * gêne jamais celui qui le tient. Un blocage échu ne compte plus nulle part.
 */
import { MINUTES_DE_BLOCAGE } from '@luminose/contrat';

export const DUREE_DE_BLOCAGE_MS = MINUTES_DE_BLOCAGE * 60_000;

/** Un jeton de blocage : 24 caractères tirés au hasard, sans signification. */
export const tirerJetonDeBlocage = () => {
  const octets = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...octets)).replace(/\+/g, '-').replace(/\//g, '_');
};

/**
 * Les créneaux gardés par d'autres qui chevauchent [`debut`, `fin`[, vivants à
 * `maintenant` : une instruction, de la forme des séances prévues (`debut`,
 * `occupe_jusqua`), pour que le calcul des créneaux les traite pareil.
 */
export const lireCreneauxBloques = (db: D1Database, debut: number, fin: number, maintenant: number, sauf: string | null) =>
  db.prepare(`SELECT debut, occupe_jusqua FROM blocages
    WHERE evenement_id IS NULL AND expire_le > ?3 AND debut < ?2 AND occupe_jusqua > ?1 AND jeton IS NOT ?4`)
    .bind(debut, fin, maintenant, sauf);

/**
 * La condition « aucun créneau gardé par un autre ne chevauche [`debut`, `fin`[ » :
 * des entiers calculés par gestion, écrits tels quels ; le jeton, lui, passe par
 * un paramètre (`saufParam`, `?n`).
 */
export const sansCreneauBloque = (debut: number, fin: number, maintenant: number, saufParam: string) =>
  `NOT EXISTS (SELECT 1 FROM blocages b WHERE b.evenement_id IS NULL AND b.expire_le > ${Math.trunc(maintenant)}
    AND b.debut < ${Math.trunc(fin)} AND b.occupe_jusqua > ${Math.trunc(debut)} AND b.jeton IS NOT ${saufParam})`;

/** Les places d'un stage gardées par d'autres, vivantes à `maintenant` (une expression SQL sur l'évènement `e`). */
export const placesBloquees = (e: string, maintenant: string, saufParam = 'NULL') => `(
  SELECT COUNT(*) FROM blocages b WHERE b.evenement_id = ${e}.id AND b.expire_le > ${maintenant} AND b.jeton IS NOT ${saufParam})`;

/** Le blocage que l'envoi final rend : il ne garde plus rien, une fois l'inscription née (`condition`). */
export const libererBlocage = (db: D1Database, jeton: string | null, condition: string) =>
  db.prepare(`DELETE FROM blocages WHERE jeton = ?1 AND ${condition}`).bind(jeton);
