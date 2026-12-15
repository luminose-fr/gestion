/**
 * Garder un créneau ou une place quinze minutes (Florent, 15/12/2026) — contrat
 * `blocage.ts`, migration 0030.
 *
 * Au premier écran, avant toute identité : le site demande à garder ce que la
 * personne vient de choisir. **Rien ne part** — ni agenda, ni alerte, ni message —
 * et rien de la personne n'est écrit. Un créneau déjà pris ou gardé par un
 * autre : `creneau_pris` ; un stage sans place : `journee_complete`. Au-delà de
 * `blocages_max_simultanes` blocages vivants, toutes personnes confondues :
 * `trop_de_demandes`, et l'alerte de la borne — un robot ne peut pas fermer
 * l'agenda ; la porte, elle, limite chaque adresse.
 *
 * Deux allers-retours : la lecture (groupée), puis un lot — qui efface les
 * blocages échus, libère celui que la personne remplace, et décide.
 */
import { invalide, refuser, valider, blocageCreneau, blocagePlace, type Reponse } from '@luminose/contrat';
import { verifierCreneau, instantDepuisIso, isoDeParis, jourDeParis } from '@luminose/pratique';
import type { Env } from '../../env';
import { newId } from '../../db';
import { baseClients, clientsReliee } from '../base';
import { alerteBorne } from '../alertes';
import { ouvrirAgenda } from '../agenda';
import { placesOccupees } from '../decisions';
import { DUREE_DE_BLOCAGE_MS, tirerJetonDeBlocage, sansCreneauBloque, placesBloquees } from '../blocages';
import { lirePourCalculer } from './reservation';

const MINUTE = 60_000;
const TOLERANCE_MIN = 15;
const BORNE = 'blocages_max_simultanes';
const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";

const exigerLaBase = (env: Env) => {
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  return baseClients(env);
};

/** Sous la borne des blocages vivants : une condition SQL. */
const sousLaBorne = (maintenant: number) => `(SELECT COUNT(*) FROM blocages WHERE expire_le > ${Math.trunc(maintenant)})
  < COALESCE((SELECT valeur FROM reglages WHERE cle = '${BORNE}'), 20)`;

/** Les deux premières instructions de chaque lot : le ménage, et le choix d'avant rendu. */
const menage = (db: D1Database, maintenant: number, remplace: string | null) => [
  db.prepare('DELETE FROM blocages WHERE expire_le <= ?1').bind(maintenant),
  db.prepare('DELETE FROM blocages WHERE jeton = ?1').bind(remplace),
];

/** Pourquoi rien n'a été écrit : la borne, sinon ce que la personne a choisi. */
const refusApres = async (db: D1Database, maintenant: number, motif: 'creneau_pris' | 'journee_complete'): Promise<Reponse> => {
  const n = await db.prepare(`SELECT ${sousLaBorne(maintenant)} AS sous`).first<{ sous: number }>();
  if (n && Number(n.sous) !== 1) {
    await alerteBorne(db, BORNE, maintenant).run();
    return refuser('trop_de_demandes');
  }
  return refuser(motif);
};

/** `POST /v1/reservation/blocage` : garder un créneau. */
export const bloquerCreneau = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(blocageCreneau, envoi);
  if (!v.valide) return v.refus;
  const r = v.donnees;
  const debut = instantDepuisIso(r.debut);
  if (debut === null) return invalide(['debut']);
  const db = exigerLaBase(env);
  const remplace = r.remplace ?? null;

  // Le choix d'avant ne gêne pas celui-ci : la lecture l'ignore, le lot le rend.
  const jour = jourDeParis(debut);
  const lu = await lirePourCalculer(db, r.type, jour, jour, maintenant, remplace);
  if (!lu.ouverte) return refuser('ferme');
  if (!lu.type || !lu.ligne) return refuser('hors_fenetre');
  const fin = debut + (lu.type.dureeMin + lu.type.margeApresMin) * MINUTE;
  const agenda = await ouvrirAgenda(env);
  const occupations = agenda ? [...lu.occupations, ...await agenda.occupe(debut, fin)] : lu.occupations;
  const verdict = verifierCreneau({ type: lu.type, horaires: lu.horaires, occupations, maintenant, debut, toleranceMin: TOLERANCE_MIN });
  if (verdict !== 'libre') return refuser(verdict);

  const jeton = tirerJetonDeBlocage();
  const jusqua = maintenant + DUREE_DE_BLOCAGE_MS;
  const [, , pose] = await db.batch([
    ...menage(db, maintenant, remplace),
    db.prepare(`
      INSERT INTO blocages (id, jeton, type_seance_id, debut, occupe_jusqua, evenement_id, expire_le, created_at, updated_at)
      SELECT ?1, ?2, ?3, ?4, ?5, NULL, ?6, ?7, ?7
      WHERE ${sousLaBorne(maintenant)}
        AND NOT EXISTS (SELECT 1 FROM seances s WHERE s.statut = 'prevue' AND s.debut < ?5 AND s.occupe_jusqua > ?4)
        AND ${sansCreneauBloque(debut, fin, maintenant, "''")}`)
      .bind(newId(), jeton, lu.ligne.id, debut, fin, jusqua, maintenant),
  ]);
  if (pose.meta.changes !== 1) return refusApres(db, maintenant, 'creneau_pris');
  return { ok: true, blocage: jeton, jusqua: isoDeParis(jusqua) };
};

/** `POST /v1/inscriptions/blocage` : garder une place d'un stage ouvert à l'inscription sur le site. */
export const bloquerPlace = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(blocagePlace, envoi);
  if (!v.valide) return v.refus;
  const r = v.donnees;
  const db = exigerLaBase(env);
  const remplace = r.remplace ?? null;

  const [reglage] = await db.batch([db.prepare(INTERRUPTEUR)]);
  if (Number((reglage.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) !== 1) return refuser('ferme');

  const jeton = tirerJetonDeBlocage();
  const jusqua = maintenant + DUREE_DE_BLOCAGE_MS;
  const [, , pose, existe] = await db.batch([
    ...menage(db, maintenant, remplace),
    db.prepare(`
      INSERT INTO blocages (id, jeton, type_seance_id, debut, occupe_jusqua, evenement_id, expire_le, created_at, updated_at)
      SELECT ?1, ?2, NULL, NULL, NULL, e.id, ?4, ?5, ?5 FROM evenements e
      WHERE e.id = ?3 AND e.deleted_at IS NULL AND e.places_totales IS NOT NULL AND e.url_inscription IS NULL AND e.debut > ?5
        AND ${sousLaBorne(maintenant)}
        AND ${placesOccupees('e', '?5')} + ${placesBloquees('e', '?5')} < e.places_totales`)
      .bind(newId(), jeton, r.evenement, jusqua, maintenant),
    db.prepare(`SELECT 1 AS la FROM evenements e WHERE e.id = ?1 AND e.deleted_at IS NULL AND e.places_totales IS NOT NULL
      AND e.url_inscription IS NULL AND e.debut > ?2`).bind(r.evenement, maintenant),
  ]);
  if (pose.meta.changes !== 1) {
    if (!existe.results?.length) return invalide(['evenement']);
    return refusApres(db, maintenant, 'journee_complete');
  }
  return { ok: true, blocage: jeton, jusqua: isoDeParis(jusqua) };
};
