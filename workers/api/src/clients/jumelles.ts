/**
 * Deux fiches pour la même personne ? (Florent, 25/12/2026)
 *
 * La clé d'une fiche est l'e-mail, le prénom et le nom (§14.4). Quand le second
 * parent réserve pour le même enfant avec sa propre adresse, une deuxième fiche
 * naît, et rien ne le disait. Même prénom, même nom, même téléphone : la fiche
 * que la porte vient de créer ouvre l'alerte `a_rapprocher` sur elle-même, et
 * Florent décide. Rien n'est réuni d'office, et la réponse au site ne change
 * pas : la porte n'apprend rien sur personne (règle 4).
 */
import { ouvrirAlerte } from './alertes';
import { chiffresDuTelephone } from './fiches';

/** Une autre fiche du même prénom et du même nom que `n`, sans accents. */
const HOMONYME = `v.nom_recherche = n.nom_recherche AND v.id <> n.id`;

/**
 * Après la réponse au site : la fiche `id`, si l'envoi l'a créée, a-t-elle une
 * jumelle ? Le téléphone se compare en chiffres (« +33 6… » et « 06… » se valent),
 * ce que SQL ne sait pas faire ; sans téléphone, rien ne se compare. Deux
 * instructions au plus.
 */
export const signalerFicheJumelle = async (db: D1Database, id: string, maintenant: number): Promise<void> => {
  const { results } = await db.prepare(`
    SELECT n.telephone AS neuf, v.telephone AS voisin FROM clients n JOIN clients v ON ${HOMONYME}
    WHERE n.id = ?1 LIMIT 20`).bind(id).all<{ neuf: string | null; voisin: string | null }>();
  const jumelle = results.some((r) => {
    const neuf = chiffresDuTelephone(r.neuf);
    return neuf !== '' && neuf === chiffresDuTelephone(r.voisin);
  });
  if (jumelle) await ouvrirAlerte(db, { sorte: 'a_rapprocher', objetType: 'client', objetId: id }, maintenant).run();
};

/** Les fiches signalées qui ont encore une homonyme : effacée ou renommée, la ligne n'a plus lieu d'être. */
export const fichesJumellesSql = (limite: number) => `
  SELECT n.id, n.prenom, n.nom, a.created_at AS depuis FROM alertes a JOIN clients n ON n.id = a.objet_id
  WHERE a.sorte = 'a_rapprocher' AND a.objet_type = 'client' AND a.resolue_le IS NULL
    AND EXISTS (SELECT 1 FROM clients v WHERE ${HOMONYME})
  ORDER BY a.created_at, n.id LIMIT ${limite}`;

export type FicheDeJumelle = { id: string; prenom: string; nom: string; email: string | null; telephone: string | null; creeeLe: number };
export type Jumelles = { id: string; prenom: string; nom: string; fiches: FicheDeJumelle[] };

/** L'écran Rattacher : chaque fiche signalée avec ses homonymes, la plus ancienne d'abord. Une instruction. */
export const lireJumelles = async (db: D1Database): Promise<Jumelles[]> => {
  const { results } = await db.prepare(`
    SELECT n.id AS signalee, n.prenom AS signalee_prenom, n.nom AS signalee_nom,
      f.id, f.prenom, f.nom, f.email, f.telephone, f.created_at
    FROM (${fichesJumellesSql(100)}) j JOIN clients n ON n.id = j.id JOIN clients f ON f.nom_recherche = n.nom_recherche
    ORDER BY j.depuis, n.id, f.created_at, f.id LIMIT 300`).all<Record<string, string | number | null>>();
  const groupes = new Map<string, Jumelles>();
  for (const r of results) {
    const id = String(r.signalee);
    if (!groupes.has(id)) groupes.set(id, { id, prenom: String(r.signalee_prenom), nom: String(r.signalee_nom), fiches: [] });
    groupes.get(id)!.fiches.push({
      id: String(r.id), prenom: String(r.prenom), nom: String(r.nom), email: (r.email as string) ?? null,
      telephone: (r.telephone as string) ?? null, creeeLe: Number(r.created_at),
    });
  }
  return [...groupes.values()];
};

/** « Marquer comme vu » : la ligne sort, les deux fiches restent telles quelles. `false` : rien à marquer. */
export const marquerJumellesVues = async (db: D1Database, id: string, maintenant: number): Promise<boolean> => {
  const r = await db.prepare(`UPDATE alertes SET resolue_le = ?2, updated_at = ?2
    WHERE sorte = 'a_rapprocher' AND objet_type = 'client' AND objet_id = ?1 AND resolue_le IS NULL`).bind(id, maintenant).run();
  return r.meta.changes > 0;
};
