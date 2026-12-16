/**
 * Le recalcul des rappels déjà programmés (vue Flux, 15/12/2026).
 *
 * Un rappel de séance s'inscrit à l'avance, à son instant (J-n à l'heure des
 * rappels). Quand Florent change un délai ou l'heure dans le Flux, les rappels
 * prévus et pas encore partis suivent la nouvelle règle à l'enregistrement —
 * la même règle qu'à l'inscription (`rappelsDeLaSeance`), il n'y en a qu'une :
 *
 * - **déplacé** : un rappel prévu prend son nouvel instant ;
 * - **annulé** (motif `rappel_recalcule`) : le délai est coupé, ou la condition
 *   ne vaut plus ; remis en place si le délai revient ;
 * - **ajouté** : un rappel qui n'existait pas (un délai qui était coupé), s'il
 *   reste le temps de le faire partir, comme à l'inscription ;
 * - **rattrapé** : un rappel prévu dont le nouvel instant est déjà passé (un
 *   délai allongé) part à la prochaine heure des rappels, s'il en reste une
 *   avant la séance. Plutôt qu'un rappel perdu, un rappel un peu tardif.
 *
 * Ne bouge jamais : un rappel parti, en cours de remise, ou en reprise après un
 * échec (`tentatives > 0`) ; ceux d'une révision précédente (ils tombent seuls
 * à la remise) ; les séances reprises de Notion.
 *
 * Requêtes : une lecture groupée de trois instructions, une écriture groupée de
 * trois — quel que soit le nombre de séances, les rappels voyagent en JSON
 * (`json_each`). Pas de N+1.
 */
import { instantDuRappel } from '@luminose/pratique';
import {
  lireReglagesDesRappels, rappelsDeLaSeance, reglagesDesRappels, type SeanceDesRappels,
} from './messages-seances';

const HEURE = 3_600_000;
export const MOTIF_RECALCUL = 'rappel_recalcule';
const MODELES = ['seance_rappel', 'seance_paiement_rappel', 'questionnaire_rappel'];

type OrdreLu = { cle_unicite: string; etat: string; prevu_le: number; tentatives: number; motif: string | null };
export type BilanRecalcul = { deplaces: number; annules: number; ajoutes: number };

/** Le prochain instant à l'heure des rappels, au moins une heure après maintenant et avant la séance ; sinon `null`. */
const rattrapage = (debut: number, heure: number, maintenant: number): number | null => {
  for (let j = Math.ceil((debut - maintenant) / (24 * HEURE)) + 1; j >= 0; j -= 1) {
    const t = instantDuRappel(debut, j, heure);
    if (t > maintenant + HEURE && t < debut) return t;
  }
  return null;
};

export const recalculerRappels = async (db: D1Database, maintenant: number): Promise<BilanRecalcul> => {
  const futures = `SELECT id FROM seances WHERE statut = 'prevue' AND debut > ?1 AND origine <> 'import'`;
  const [reglage, lues, ordresLus] = await db.batch([
    lireReglagesDesRappels(db),
    db.prepare(`SELECT s.id, s.revision, s.debut, s.montant_centimes, s.etat_paiement, s.mode_paiement, s.questionnaire_id, t.questionnaire_requis
      FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id
      WHERE s.statut = 'prevue' AND s.debut > ?1 AND s.origine <> 'import'`).bind(maintenant),
    db.prepare(`SELECT cle_unicite, etat, prevu_le, tentatives, motif FROM ordres
      WHERE objet_type = 'seance' AND modele_cle IN (${MODELES.map((m) => `'${m}'`).join(', ')}) AND objet_id IN (${futures})`).bind(maintenant),
  ]);
  const r = reglagesDesRappels(reglage.results as { cle: string; valeur: number }[]);
  const existants = new Map((ordresLus.results as OrdreLu[]).map((o) => [o.cle_unicite, o]));
  const modifiable = (o: OrdreLu) => (o.etat === 'prevu' && Number(o.tentatives) === 0) || (o.etat === 'annule' && o.motif === MOTIF_RECALCUL);

  const ajouts: { cle: string; sorte: string; modele: string; seance: string; prevuLe: number }[] = [];
  const deplacements: { cle: string; prevuLe: number }[] = [];
  const annulations: string[] = [];
  for (const s of lues.results as SeanceDesRappels[]) {
    for (const x of rappelsDeLaSeance(s, r, maintenant)) {
      const o = existants.get(x.cle);
      // Un rappel déjà inscrit dont le nouvel instant est passé : rattrapé, plutôt que perdu.
      const voulu = x.prevuLe ?? (x.instant !== null && o && modifiable(o) ? rattrapage(Number(s.debut), r.rappel_heure, maintenant) : null);
      if (!o) {
        if (voulu !== null) ajouts.push({ cle: x.cle, sorte: x.canal === 'sms' ? 'message.sms' : 'message.email', modele: x.modele, seance: s.id, prevuLe: voulu });
      } else if (!modifiable(o)) {
        continue;
      } else if (voulu === null) {
        if (o.etat === 'prevu') annulations.push(x.cle);
      } else if (o.etat !== 'prevu' || Number(o.prevu_le) !== voulu) {
        deplacements.push({ cle: x.cle, prevuLe: voulu });
      }
    }
  }
  if (!ajouts.length && !deplacements.length && !annulations.length) return { deplaces: 0, annules: 0, ajoutes: 0 };

  const [ajoutes, deplaces, annules] = await db.batch([
    db.prepare(`
      INSERT INTO ordres (id, sorte, modele_cle, objet_type, objet_id, prevu_le, etat, cle_unicite, tentatives, created_at, updated_at)
      SELECT lower(hex(randomblob(16))), json_extract(value, '$.sorte'), json_extract(value, '$.modele'), 'seance', json_extract(value, '$.seance'),
        json_extract(value, '$.prevuLe'), 'prevu', json_extract(value, '$.cle'), 0, ?2, ?2
      FROM json_each(?1) WHERE 1
      ON CONFLICT DO NOTHING`).bind(JSON.stringify(ajouts), maintenant),
    // L'état observé à la lecture fait partie de la condition : un rappel parti entre-temps ne bouge plus.
    db.prepare(`
      UPDATE ordres SET
        prevu_le = (SELECT json_extract(value, '$.prevuLe') FROM json_each(?1) WHERE json_extract(value, '$.cle') = ordres.cle_unicite),
        motif = CASE WHEN etat = 'annule' THEN NULL ELSE motif END,
        termine_le = CASE WHEN etat = 'annule' THEN NULL ELSE termine_le END,
        etat = 'prevu', updated_at = ?2
      WHERE cle_unicite IN (SELECT json_extract(value, '$.cle') FROM json_each(?1))
        AND ((etat = 'prevu' AND tentatives = 0) OR (etat = 'annule' AND motif = ?3))`).bind(JSON.stringify(deplacements), maintenant, MOTIF_RECALCUL),
    db.prepare(`
      UPDATE ordres SET etat = 'annule', motif = ?3, termine_le = ?2, updated_at = ?2
      WHERE cle_unicite IN (SELECT value FROM json_each(?1)) AND etat = 'prevu' AND tentatives = 0`).bind(JSON.stringify(annulations), maintenant, MOTIF_RECALCUL),
  ]);
  return { ajoutes: ajoutes.meta.changes ?? 0, deplaces: deplaces.meta.changes ?? 0, annules: annules.meta.changes ?? 0 };
};
