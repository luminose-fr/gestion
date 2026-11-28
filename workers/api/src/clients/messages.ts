/**
 * Les modèles des e-mails qui partent seuls (retours du 28/11/2026 ; Réglages
 * › Pratique › Messages) : ce que la console en lit, et ce qu'elle y écrit.
 *
 * Un modèle ne s'écrase jamais : une modification crée une version, et la
 * remise à Make lit la plus récente (`ordres.ts`). L'écriture porte la version
 * lue : si quelqu'un a enregistré entre-temps, elle est refusée (409) plutôt
 * que d'effacer en silence. Un modèle ne porte personne : aucune donnée de
 * client ici.
 */
import { newId } from '../db';

/** Les messages que gestion sait envoyer, dans l'ordre où ils arrivent dans une relation. */
export const MESSAGES = [
  {
    cle: 'seance_confirmation', libelle: 'Confirmation d’un rendez-vous',
    quand: 'Dès qu’un rendez-vous est réservé sur le site ou posé dans la console, une fois l’agenda écrit.',
    variables: ['prenom', 'seance', 'quand', 'lieu', 'questionnaire', 'enregistrement'],
  },
  {
    cle: 'seance_rappel', libelle: 'Rappel avant le rendez-vous',
    quand: 'Au délai réglé dans Règles, avant la séance.',
    variables: ['prenom', 'seance', 'quand', 'lieu', 'questionnaire'],
  },
  {
    cle: 'seance_annulation', libelle: 'Annulation d’un rendez-vous',
    quand: 'Quand un rendez-vous est annulé.',
    variables: ['prenom', 'seance', 'quand', 'lieu'],
  },
  {
    cle: 'questionnaire_accuse', libelle: 'Accusé de réception du questionnaire',
    quand: 'Quand le site reçoit un questionnaire de santé.',
    variables: ['prenom'],
  },
] as const;

export type CleMessage = (typeof MESSAGES)[number]['cle'];
export const CLES_MESSAGES = MESSAGES.map((m) => m.cle) as [CleMessage, ...CleMessage[]];

type Ligne = { cle: string; version: number; objet: string | null; corps: string; updated_at: number };

/** La version courante de chaque message, en une instruction. Un message jamais écrit rend `null`. */
export const lireMessages = async (db: D1Database) => {
  const { results } = await db.prepare(`
    SELECT m.cle, m.version, m.objet, m.corps, m.updated_at FROM messages_modeles m
    WHERE m.canal = 'email' AND m.deleted_at IS NULL
      AND m.version = (SELECT MAX(x.version) FROM messages_modeles x WHERE x.cle = m.cle AND x.canal = 'email' AND x.deleted_at IS NULL)`).all<Ligne>();
  const parCle = new Map(results.map((l) => [l.cle, l]));
  return MESSAGES.map((m) => {
    const l = parCle.get(m.cle);
    return { ...m, variables: [...m.variables], version: l ? Number(l.version) : 0, objet: l?.objet ?? '', corps: l?.corps ?? '', modifieLe: l ? Number(l.updated_at) : null };
  });
};

/**
 * Une nouvelle version, si la version lue est toujours la dernière (0 : jamais
 * écrit). Une instruction : l'insertion ne se fait que sous cette condition.
 */
export const ecrireMessage = async (
  db: D1Database, cle: CleMessage, objet: string, corps: string, versionLue: number, maintenant: number,
): Promise<number | null> => {
  const r = await db.prepare(`
    INSERT INTO messages_modeles (id, cle, canal, version, objet, corps, created_at, updated_at)
    SELECT ?1, ?2, 'email', ?3 + 1, ?4, ?5, ?6, ?6
    WHERE COALESCE((SELECT MAX(version) FROM messages_modeles WHERE cle = ?2 AND canal = 'email'), 0) = ?3`)
    .bind(newId(), cle, versionLue, objet, corps, maintenant).run();
  return r.meta.changes === 1 ? versionLue + 1 : null;
};
