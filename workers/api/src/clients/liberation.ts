/**
 * Un créneau s'est libéré (SPEC §14.6.8 ; parcours de Florent du 06/12/2026).
 *
 * **Libérer** (`libererApresMouvement`) : une séance vient d'être annulée ou
 * déplacée — par Florent dans la console, ou par la personne qui avance son
 * rendez-vous. L'intervalle qu'elle occupait devient un créneau, et toutes les
 * personnes concernées sont prévenues **en même temps** : liste d'attente
 * cochée, même type et même durée de rendez-vous, rendez-vous plus tardif
 * (`quiPrevenir`, `@luminose/pratique` — la règle vit là, et nulle part
 * ailleurs). Un ordre par séance, clé `creneau_libere:<créneau>:<séance>:<révision>` :
 * une seule proposition par créneau et par personne, et une libération rejouée
 * ne double rien. Le créneau porte l'identifiant du mouvement qui l'a rendu.
 *
 * **Composer, au départ** (`messageDeCreneau`) : le créneau est-il encore
 * libre, et le rendez-vous toujours le même ? Sinon l'ordre s'annule — un
 * créneau pris ne se propose plus. Le bouton mène à la page du site
 * (`<PAGE_CRENEAU>#creneau=<jeton>`), le jeton n'ouvrant que ce rendez-vous,
 * vers ce créneau, à cette révision de la séance.
 *
 * **La cascade** : la personne qui avance son rendez-vous rend le sien ; c'est
 * un mouvement comme un autre, et il se libère de la même façon.
 *
 * L'agenda Google n'est pas relu : le créneau sortait d'une séance de gestion,
 * dont l'évènement part avec elle. Les autres séances, elles, sont relues dans
 * l'instruction qui décide (portes/creneau-libere.ts).
 */
import { quiPrevenir, type SeanceEnAttente } from '@luminose/pratique';
import type { Env } from '../env';
import { inscrireOrdre } from './ordres';
import { secretDesPortes, signerJeton } from './jetons';
import { lieuDuRendezVous, quand, jour, type MessageDeSeance } from './messages-seances';

/** La clé du message « Un créneau s'est libéré plus tôt ». Sa famille, `creneau_*`, choisit l'encadré des faits. */
export const MESSAGE_CRENEAU = 'creneau_libere';

const HEURE = 3_600_000;
const MINUTE = 60_000;
/** Au-delà, la lecture des séances en attente s'arrête : le plafond (8 personnes) est bien en deçà. */
const SEANCES_LUES_MAX = 200;

/** Les seuils de la liste d'attente (§14.7.1), lus dans `reglages`. Absents : 48, 48, 8. */
export const REGLAGES_ATTENTE = `SELECT cle, valeur FROM reglages
  WHERE cle IN ('liste_attente_creneau_min_h', 'liste_attente_seance_min_h', 'liste_attente_personnes_max')`;

export const lireSeuils = (r: D1Result) => {
  const v = Object.fromEntries((r.results as { cle: string; valeur: number }[]).map((x) => [x.cle, Number(x.valeur)]));
  return {
    creneauMinH: v.liste_attente_creneau_min_h ?? 48,
    seanceMinH: v.liste_attente_seance_min_h ?? 48,
    personnesMax: v.liste_attente_personnes_max ?? 8,
  };
};

/** La clé d'un ordre de proposition. Les identifiants sont des UUID : pas de « : » dedans. */
export const cleProposition = (creneauId: string, seanceId: string, revision: number) =>
  `${MESSAGE_CRENEAU}:${creneauId}:${seanceId}:${revision}`;

export const lireCleProposition = (cle: string) => {
  const m = /^creneau_libere:([^:]+):([^:]+):(\d+)$/.exec(cle);
  return m ? { creneauId: m[1], seanceId: m[2], revision: Number(m[3]) } : null;
};

/**
 * Personne d'autre que la séance `s` n'occupe l'intervalle qu'elle prendrait en
 * commençant au début du créneau `c` — sa durée, marge comprise, telle qu'elle
 * l'occupe aujourd'hui. Une expression SQL.
 */
export const libreSurLeCreneau = (c: string, s: string) => `NOT EXISTS (
  SELECT 1 FROM seances autre
  WHERE autre.statut = 'prevue' AND autre.id <> ${s}.id
    AND autre.debut < ${c}.debut + (${s}.occupe_jusqua - ${s}.debut) AND autre.occupe_jusqua > ${c}.debut
)`;

/** Le rendez-vous tient dans le créneau rendu : il ne déborde pas sur ce qui suit. */
export const tientDansLeCreneau = (c: string, s: string) => `${c}.debut + (${s}.occupe_jusqua - ${s}.debut) <= ${c}.fin`;

// ─── Libérer ────────────────────────────────────────────────────────────────

/**
 * Après une annulation ou un déplacement de la séance : le créneau qu'elle
 * rend, et les propositions — dans un lot, le créneau d'abord, chaque ordre
 * sous la condition qu'il existe et ne soit pas pris. Rend le nombre de
 * personnes prévenues.
 *
 * Requêtes : une lecture groupée (le dernier mouvement, la séance, les seuils),
 * une lecture des séances en attente, puis un lot d'écriture — quel que soit
 * le nombre de personnes, bornées par le plafond.
 */
export const libererApresMouvement = async (db: D1Database, seanceId: string, maintenant: number): Promise<number> => {
  const [mouvements, seances, reglages] = await db.batch([
    db.prepare(`SELECT id, nature, ancien_debut FROM seances_mouvements WHERE seance_id = ?1
      ORDER BY created_at DESC, rowid DESC LIMIT 1`).bind(seanceId),
    db.prepare('SELECT id, debut, occupe_jusqua, duree_min, type_seance_id FROM seances WHERE id = ?1').bind(seanceId),
    db.prepare(REGLAGES_ATTENTE),
  ]);
  const m = mouvements.results?.[0] as { id: string; nature: string; ancien_debut: number | null } | undefined;
  const s = seances.results?.[0] as { id: string; debut: number; occupe_jusqua: number; duree_min: number; type_seance_id: string | null } | undefined;
  if (!m || !s || (m.nature !== 'annulee' && m.nature !== 'deplacee') || m.ancien_debut === null) return 0;
  const occupation = Number(s.occupe_jusqua) - Number(s.debut);
  // Une annulation garde le début ; un déplacement le dit dans son mouvement.
  const debut = Number(m.ancien_debut);
  const fin = debut + occupation;
  const seuils = lireSeuils(reglages);
  // Un créneau trop proche n'est proposé à personne : inutile de lire plus loin.
  if (debut < maintenant + seuils.creneauMinH * HEURE) return 0;

  // Les séances qui pourraient le prendre — et si le créneau est encore libre : un
  // déplacement d'une demi-heure ne rend qu'une partie de l'intervalle.
  const [candidates, libre] = await db.batch([
    db.prepare(`
      SELECT s.id, s.client_id, s.debut, s.occupe_jusqua, s.created_at, s.liste_attente, s.statut, s.type_seance_id, s.duree_min
      FROM seances s
      WHERE s.statut = 'prevue' AND s.liste_attente = 1 AND s.debut > ?1 AND s.id <> ?2
        AND s.type_seance_id IS ?3 AND s.duree_min = ?4
      ORDER BY s.created_at, s.id LIMIT ${SEANCES_LUES_MAX}`).bind(debut, seanceId, s.type_seance_id, Number(s.duree_min)),
    db.prepare(`SELECT NOT EXISTS (SELECT 1 FROM seances autre WHERE autre.statut = 'prevue' AND autre.debut < ?2 AND autre.occupe_jusqua > ?1) AS libre`)
      .bind(debut, fin),
  ]);
  if (Number((libre.results?.[0] as { libre?: number } | undefined)?.libre ?? 0) !== 1) return 0;

  const lues = candidates.results as { id: string; client_id: string | null; debut: number; occupe_jusqua: number; created_at: number;
    liste_attente: number; statut: string; type_seance_id: string | null; duree_min: number }[];
  const enAttente: SeanceEnAttente[] = lues.map((c) => ({
    id: c.id, personne: c.client_id, debut: Number(c.debut), occupationMin: (Number(c.occupe_jusqua) - Number(c.debut)) / MINUTE,
    reserveeLe: Number(c.created_at), listeAttente: Number(c.liste_attente) === 1, statut: c.statut,
    typeSeance: c.type_seance_id, dureeSeanceMin: Number(c.duree_min),
  }));
  const ids = quiPrevenir({
    creneau: { debut, dureeMin: occupation / MINUTE, typeSeance: s.type_seance_id, dureeSeanceMin: Number(s.duree_min) },
    seances: enAttente, reglages: seuils, maintenant,
  });
  if (!ids.length) return 0;

  const revisions = new Map((await db.prepare(`SELECT id, revision FROM seances WHERE id IN (SELECT value FROM json_each(?1))`)
    .bind(JSON.stringify(ids)).all<{ id: string; revision: number }>()).results.map((r) => [r.id, Number(r.revision)]));
  const creneauId = m.id;
  const lot: D1PreparedStatement[] = [
    db.prepare(`
      INSERT INTO creneaux_liberes (id, debut, fin, type_seance_id, duree_min, source_seance_id, created_at, updated_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7) ON CONFLICT (id) DO NOTHING`)
      .bind(creneauId, debut, fin, s.type_seance_id, Number(s.duree_min), seanceId, maintenant),
  ];
  for (const id of ids) {
    if (!revisions.has(id)) continue;
    // Tous en même temps : le même instant pour chacun, le passage les remet ensemble.
    lot.push(inscrireOrdre(db, {
      sorte: 'message.email', modeleCle: MESSAGE_CRENEAU, objetType: 'seance', objetId: id, prevuLe: maintenant,
      cleUnicite: cleProposition(creneauId, id, revisions.get(id)!),
    }, maintenant, `EXISTS (SELECT 1 FROM creneaux_liberes WHERE id = '${creneauId.replace(/'/g, '')}' AND pris_par IS NULL)`));
  }
  const res = await db.batch(lot);
  return res.slice(1).reduce((n, r) => n + (r.meta.changes ?? 0), 0);
};

// ─── Composer, au départ ────────────────────────────────────────────────────

/** Le lien du bouton : la page du site, le jeton après le « # ». `null` : cet environnement n'en fabrique pas. */
export const lienDeCreneau = async (
  env: Pick<Env, 'PAGE_CRENEAU' | 'PORTES_SECRET'>, creneauId: string, seanceId: string, revision: number, echeance: number,
): Promise<string | null> => {
  const page = env.PAGE_CRENEAU?.trim();
  if (!page || !/^https?:\/\//.test(page) || !secretDesPortes(env)) return null;
  const jeton = await signerJeton(env, { usage: 'creneau', objet: `${creneauId}:${seanceId}`, echeance, version: revision });
  return `${page.replace(/#.*$/, '')}#creneau=${jeton}`;
};

/**
 * La proposition a-t-elle encore lieu d'être, et que dit-elle ? Un
 * aller-retour. Elle s'annule si le créneau est pris, trop proche, ou n'est
 * plus libre ; si le rendez-vous a changé depuis ; si l'environnement ne sait
 * pas fabriquer le lien (un e-mail sans son bouton ne sert à rien).
 */
export const messageDeCreneau = async (env: Env, db: D1Database, cleUnicite: string, maintenant: number): Promise<MessageDeSeance> => {
  const c = lireCleProposition(cleUnicite);
  if (!c) return { annuler: 'objet_absent' };
  const l = await db.prepare(`
    SELECT cr.debut AS propose, cr.pris_par, s.id, s.statut, s.revision, s.debut, s.mode, s.visio_url, s.identite_recue,
      t.libelle AS type, cl.prenom, cl.nom, cl.email, cl.telephone,
      (${tientDansLeCreneau('cr', 's')}) AND ${libreSurLeCreneau('cr', 's')} AS libre,
      COALESCE((SELECT valeur FROM reglages WHERE cle = 'liste_attente_creneau_min_h'), 48) AS min_h
    FROM creneaux_liberes cr JOIN seances s ON s.id = ?2
    LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients cl ON cl.id = s.client_id
    WHERE cr.id = ?1`).bind(c.creneauId, c.seanceId).first<Record<string, string | number | null>>();
  if (!l) return { annuler: 'objet_absent' };
  if (l.statut !== 'prevue' || Number(l.revision) !== c.revision) return { annuler: 'seance_changee' };
  if (l.pris_par !== null || Number(l.libre) !== 1) return { annuler: 'creneau_pris' };
  if (Number(l.propose) < maintenant + Number(l.min_h) * HEURE) return { annuler: 'creneau_passe' };

  const lien = await lienDeCreneau(env, c.creneauId, c.seanceId, c.revision, Number(l.debut));
  if (!lien) return { annuler: 'lien_absent' };

  let recue: { prenom?: string; nom?: string; email?: string; telephone?: string } = {};
  try { recue = JSON.parse(String(l.identite_recue ?? '{}')); } catch { /* sans identité reçue */ }
  const prenom = (l.prenom ?? recue.prenom ?? '').toString().trim();
  if (!prenom) return { destinataire: { prenom: '', nom: '', email: null, telephone: null }, valeurs: {} };
  const debut = Number(l.debut);
  const propose = Number(l.propose);
  const telephone = (l.telephone ?? recue.telephone ?? '').toString().trim() || null;
  return {
    destinataire: {
      prenom, nom: (l.nom ?? recue.nom ?? '').toString(),
      email: (l.email ?? recue.email ?? '').toString().trim() || null, telephone,
    },
    valeurs: {
      prenom,
      seance: String(l.type ?? 'Séance'),
      jour: jour(debut),
      quand: quand(debut),
      quand_propose: quand(propose),
      lieu: lieuDuRendezVous(l.mode, l.visio_url, telephone),
      lien_deplacement: lien,
      // L'encadré des faits de la famille « créneau libéré » (courriel.ts).
      rendez_vous_actuel: quand(debut),
      creneau_libere: quand(propose),
    },
  };
};
