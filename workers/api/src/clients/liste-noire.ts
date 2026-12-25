/**
 * La liste noire (retours de Florent du 28/11 et du 16/12/2026) : une personne
 * qui a manqué une séance sans la régler ne peut plus réserver en ligne tant
 * qu'elle n'a pas régularisé, et sa fiche le dit en rouge. Florent peut forcer
 * la liste, la lever, ou revenir à la règle, avec un motif
 * (migration 0032). La règle vit ICI, en un fragment SQL : la porte de
 * réservation et la fiche la lisent toutes deux, et ne peuvent pas diverger.
 */

/** Une absence restée à payer, pour la séance d'alias `s`. À 0 € (le suivi d'intégration), rien n'est dû. */
export const absenceNonRegleeSql = (s: string) =>
  `${s}.statut = 'absent' AND ${s}.etat_paiement IN ('a_payer', 'attente_especes') AND ${s}.montant_centimes > 0`;

/** 1 si la fiche d'alias `c` est sur la liste noire : forcée, ou une absence non réglée après la dernière levée. */
export const surListeNoireSql = (c: string) => `(${c}.liste_noire_forcee = 1 OR EXISTS (
  SELECT 1 FROM seances ln WHERE ln.client_id = ${c}.id AND ${absenceNonRegleeSql('ln')}
    AND (${c}.liste_noire_levee_le IS NULL OR ln.debut > ${c}.liste_noire_levee_le)))`;

export type GesteListeNoire = 'forcer' | 'lever' | 'regle';

/**
 * Un geste de Florent sur la liste noire d'une fiche, en une instruction.
 * `forcer` : sur la liste ; `lever` : les absences non réglées d'aujourd'hui ne
 * comptent plus ; `regle` : retour à la règle seule, le motif s'efface.
 * `false` : la fiche n'existe pas.
 */
export const changerListeNoire = async (
  db: D1Database, clientId: string, geste: GesteListeNoire, motif: string | null, maintenant: number,
): Promise<boolean> => {
  const [forcee, leveeLe, m] = geste === 'forcer' ? [1, null, motif] : geste === 'lever' ? [0, maintenant, motif] : [0, null, null];
  const r = await db.prepare(`UPDATE clients SET liste_noire_forcee = ?2, liste_noire_levee_le = ?3, liste_noire_motif = ?4, updated_at = ?5 WHERE id = ?1`)
    .bind(clientId, forcee, leveeLe, m, maintenant).run();
  return r.meta.changes === 1;
};

/** Changer le seul motif, sans toucher à l'état. */
export const changerMotifListeNoire = async (db: D1Database, clientId: string, motif: string | null, maintenant: number) =>
  (await db.prepare('UPDATE clients SET liste_noire_motif = ?2, updated_at = ?3 WHERE id = ?1').bind(clientId, motif, maintenant).run()).meta.changes === 1;
