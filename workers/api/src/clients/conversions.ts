/**
 * La conversion Google Ads d'un premier rendez-vous venu d'une annonce (SPEC
 * §14.6.9, v3.19) : les ordres `conversion.importer` et `conversion.retirer`.
 *
 * Inscrits dans les lots qui décident — la création d'une réservation,
 * l'annulation d'une séance —, remis par le passage, deux au plus à la fois.
 * Hors production, rien ne part chez Google : l'ordre est `fait`, motif
 * `hors_production`, et la séance garde la date, pour que tout le chemin se
 * vérifie en recette.
 */
import type { Env } from '../env';
import { newId } from '../db';
import { baseClients } from './base';
import { ouvrirAlerte } from './alertes';
import { inscrireAlerteEchec } from './notifications';
import { accesGoogleAds, importerConversion, retirerConversion, type Clic } from './google-ads';
import type { Issue } from './remise';

const MINUTE = 60_000;

/**
 * Dans le lot de la réservation, après la séance : l'import, si la séance
 * porte un clic d'annonce et que c'est le premier rendez-vous de la personne —
 * aucune autre séance non annulée sur sa fiche. Une séance que la
 * réservation n'a pas rapprochée d'une fiche compte comme un premier rendez-vous.
 */
export const inscrireImportConversion = (db: D1Database, seanceId: string, maintenant: number) =>
  db.prepare(`
    INSERT INTO ordres (id, sorte, modele_cle, objet_type, objet_id, prevu_le, etat, cle_unicite, tentatives, created_at, updated_at)
    SELECT ?1, 'conversion.importer', NULL, 'seance', s.id, ?3, 'prevu', 'conversion:importer:' || s.id, 0, ?3, ?3
    FROM seances s WHERE s.id = ?2 AND s.clic_annonce IS NOT NULL AND s.statut = 'prevue'
      AND (s.client_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM seances autre WHERE autre.client_id = s.client_id AND autre.id <> s.id AND autre.statut <> 'annulee'))
    ON CONFLICT DO NOTHING`).bind(newId(), seanceId, maintenant);

/**
 * Dans le lot de l'annulation : l'import qui attend s'annule ; l'import fait
 * appelle son retrait. Deux instructions, sans effet sur une séance sans clic.
 */
export const lotConversionAnnulee = (db: D1Database, seanceId: string, maintenant: number) => [
  db.prepare(`
    UPDATE ordres SET etat = 'annule', motif = 'seance_annulee', termine_le = ?2, updated_at = ?2
    WHERE cle_unicite = 'conversion:importer:' || ?1 AND etat = 'prevu'
      AND EXISTS (SELECT 1 FROM seances WHERE id = ?1 AND statut = 'annulee')`).bind(seanceId, maintenant),
  db.prepare(`
    INSERT INTO ordres (id, sorte, modele_cle, objet_type, objet_id, prevu_le, etat, cle_unicite, tentatives, created_at, updated_at)
    SELECT ?3, 'conversion.retirer', NULL, 'seance', ?1, ?2, 'prevu', 'conversion:retirer:' || ?1, 0, ?2, ?2
    WHERE EXISTS (SELECT 1 FROM seances WHERE id = ?1 AND statut = 'annulee')
      AND EXISTS (SELECT 1 FROM ordres WHERE cle_unicite = 'conversion:importer:' || ?1 AND etat = 'fait')
    ON CONFLICT DO NOTHING`).bind(seanceId, maintenant, newId()),
];

type Candidat = {
  id: string; sorte: 'conversion.importer' | 'conversion.retirer'; objet_id: string; etat: 'prevu' | 'en_cours'; tentatives: number;
  clic_annonce: string | null; provenance: string | null; statut: string | null; reservee_le: number | null;
};

export type BilanConversions = { remises: number; enEchec: number; attente?: 'acces_absents' | 'acces_expire' };

const TYPES_DE_CLIC = ['gclid', 'gbraid', 'wbraid'] as const;

/** Le clic de la séance : son identifiant, et son type lu dans la provenance (gclid par défaut). */
const clicDe = (o: Candidat): Clic | null => {
  if (!o.clic_annonce) return null;
  let type: string | undefined;
  try { type = o.provenance ? JSON.parse(o.provenance)?.clic?.type : undefined; } catch { type = undefined; }
  return { type: (TYPES_DE_CLIC as readonly string[]).includes(type ?? '') ? type as Clic['type'] : 'gclid', id: o.clic_annonce };
};

/**
 * Remettre les conversions dues. Requêtes : une lecture, puis par ordre la
 * prise et l'écriture de l'issue. Appels : deux par ordre au plus (le jeton,
 * l'envoi), deux ordres par passage.
 *
 * Les issues : `fait` date la séance ; un refus met l'ordre en échec, ouvre
 * `conversion_non_importee` (l'import) et prévient Florent ; un service
 * passager se reprend dans la limite des tentatives. Une issue inconnue (le
 * délai) se reprend aussi : Google déduplique sur le numéro de commande, un
 * rejeu ne compte pas deux fois. Un accès retiré rend l'ordre à l'attente,
 * sans user ses tentatives.
 */
export const releverLesConversions = async (env: Env, maintenant: number, limite = 2): Promise<BilanConversions> => {
  const bilan: BilanConversions = { remises: 0, enEchec: 0 };
  const db = baseClients(env);
  const production = env.ENVIRONNEMENT === 'production';
  const acces = accesGoogleAds(env);
  if (production && !acces) return { ...bilan, attente: 'acces_absents' };

  const dus = await db.prepare(`
    SELECT o.id, o.sorte, o.objet_id, o.etat, o.tentatives, s.clic_annonce, s.provenance, s.statut, s.created_at AS reservee_le,
      (SELECT valeur FROM reglages WHERE cle = 'conversion_valeur_centimes') AS valeur,
      (SELECT valeur FROM reglages WHERE cle = 'ordre_tentatives_max') AS tentatives_max
    FROM ordres o LEFT JOIN seances s ON s.id = o.objet_id
    WHERE o.sorte IN ('conversion.importer', 'conversion.retirer') AND (
      (o.etat = 'prevu' AND o.prevu_le <= ?1)
      OR (o.etat = 'en_cours' AND o.confie_le <= ?1 - 15 * ${MINUTE}))
    ORDER BY o.prevu_le, o.id LIMIT ?2`).bind(maintenant, limite).all<Candidat & { valeur: number | null; tentatives_max: number | null }>();

  for (const o of dus.results ?? []) {
    const importer = o.sorte === 'conversion.importer';
    const clic = clicDe(o);
    // Prise et jamais écrite : on la reprend comme une issue inconnue (le rejeu est sans effet).
    const prise = await db.prepare(`
      UPDATE ordres SET etat = 'en_cours', tentatives = tentatives + 1, confie_le = ?2,
        premiere_remise_le = COALESCE(premiere_remise_le, ?2), updated_at = ?2
      WHERE id = ?1 AND etat = ?3 AND tentatives = ?4`).bind(o.id, maintenant, o.etat, o.tentatives).run();
    if (prise.meta.changes !== 1) continue;

    let issue: Issue;
    if (!clic || (importer && o.statut === 'annulee')) issue = { issue: 'refus', motif: !clic ? 'clic_absent' : 'seance_annulee' };
    else if (!production) issue = { issue: 'fait' };
    else if (importer) {
      issue = await importerConversion(acces!, {
        clic, instant: Number(o.reservee_le ?? maintenant), valeurCentimes: Number(o.valeur ?? 13000), numeroDeCommande: o.objet_id,
      });
    } else issue = await retirerConversion(acces!, o.objet_id, maintenant);

    const ecrire = (etat: string, motif: string | null, tentatives = o.tentatives + 1) => db.prepare(`
      UPDATE ordres SET etat = ?2, motif = ?3, tentatives = ?5,
        termine_le = CASE WHEN ?2 = 'prevu' THEN NULL ELSE ?4 END, updated_at = ?4
      WHERE id = ?1 AND etat = 'en_cours'`).bind(o.id, etat, motif, maintenant, tentatives);

    if (issue.issue === 'fait') {
      await db.batch([
        ecrire('fait', production ? null : 'hors_production'),
        db.prepare(`UPDATE seances SET ${importer ? 'conversion_importee_le' : 'conversion_retiree_le'} = ?2, updated_at = ?2 WHERE id = ?1`)
          .bind(o.objet_id, maintenant),
      ]);
      bilan.remises += 1;
    } else if (issue.issue === 'acces') {
      await ecrire('prevu', issue.motif, o.tentatives).run();
      bilan.attente = 'acces_expire';
      break;
    } else if ((issue.issue === 'passagere' || issue.issue === 'inconnue') && o.tentatives + 1 < Number(o.tentatives_max ?? 5)) {
      await ecrire('prevu', issue.motif).run();
    } else if (issue.motif === 'seance_annulee') {
      await ecrire('annule', 'seance_annulee').run();
    } else {
      const motif = issue.issue === 'refus' ? issue.motif : 'trop_de_tentatives';
      await db.batch([
        ecrire('echec', motif),
        ...(importer ? [ouvrirAlerte(db, { sorte: 'conversion_non_importee', objetType: 'seance', objetId: o.objet_id }, maintenant)] : []),
        inscrireAlerteEchec(db, o.id, maintenant),
      ]);
      bilan.enEchec += 1;
    }
  }
  return bilan;
};
