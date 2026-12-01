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
import { lireMiseEnPage, type MiseEnPage } from '@luminose/pratique';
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

/**
 * La mise en page commune (le gabarit qui habille tous les messages) se range
 * avec eux, sous cette clé : même table, mêmes versions, même refus d'une
 * version périmée. Son corps est du JSON (`MiseEnPage`), relu sans confiance.
 */
export const CLE_MISE_EN_PAGE = 'mise_en_page';

type Ligne = { cle: string; version: number; objet: string | null; corps: string; updated_at: number };

/**
 * Les messages qui peuvent aussi partir par SMS (§14.6.3). Un SMS sans texte ne
 * part pas : c'est ainsi qu'on coupe un canal, sans réglage de plus.
 */
export const MESSAGES_SMS = ['seance_confirmation', 'seance_rappel', 'seance_annulation'] as const satisfies readonly CleMessage[];
export type CleSms = (typeof MESSAGES_SMS)[number];

/**
 * La version courante de chaque message — e-mail et SMS — et de la mise en
 * page, en une instruction. Un message jamais écrit rend une version 0.
 */
export const lireMessages = async (db: D1Database) => {
  const { results } = await db.prepare(`
    SELECT m.cle, m.canal, m.version, m.objet, m.corps, m.updated_at FROM messages_modeles m
    WHERE m.deleted_at IS NULL
      AND m.version = (SELECT MAX(x.version) FROM messages_modeles x WHERE x.cle = m.cle AND x.canal = m.canal AND x.deleted_at IS NULL)`).all<Ligne & { canal: string }>();
  const parCle = new Map(results.filter((l) => l.canal === 'email').map((l) => [l.cle, l]));
  const sms = new Map(results.filter((l) => l.canal === 'sms').map((l) => [l.cle, l]));
  const page = parCle.get(CLE_MISE_EN_PAGE);
  return {
    messages: MESSAGES.map((m) => {
      const l = parCle.get(m.cle);
      return { ...m, variables: [...m.variables], version: l ? Number(l.version) : 0, objet: l?.objet ?? '', corps: l?.corps ?? '', modifieLe: l ? Number(l.updated_at) : null };
    }),
    // Les SMS : le lien du questionnaire n'y est pas proposé (il en ferait deux), ni le lieu.
    sms: MESSAGES_SMS.map((cle) => {
      const l = sms.get(cle);
      const m = MESSAGES.find((x) => x.cle === cle)!;
      return {
        cle, libelle: m.libelle, quand: m.quand, variables: m.variables.filter((v) => v !== 'questionnaire' && v !== 'lieu' && v !== 'enregistrement'),
        version: l ? Number(l.version) : 0, corps: l?.corps ?? '', modifieLe: l ? Number(l.updated_at) : null,
      };
    }),
    miseEnPage: { valeurs: lireMiseEnPage(page?.corps), version: page ? Number(page.version) : 0, modifieLe: page ? Number(page.updated_at) : null },
  };
};

/**
 * Une nouvelle version, si la version lue est toujours la dernière (0 : jamais
 * écrit). Une instruction : l'insertion ne se fait que sous cette condition.
 */
export const ecrireMessage = async (
  db: D1Database, cle: CleMessage | typeof CLE_MISE_EN_PAGE, objet: string | null, corps: string, versionLue: number, maintenant: number,
  canal: 'email' | 'sms' = 'email',
): Promise<number | null> => {
  const r = await db.prepare(`
    INSERT INTO messages_modeles (id, cle, canal, version, objet, corps, created_at, updated_at)
    SELECT ?1, ?2, ?7, ?3 + 1, ?4, ?5, ?6, ?6
    WHERE COALESCE((SELECT MAX(version) FROM messages_modeles WHERE cle = ?2 AND canal = ?7), 0) = ?3`)
    .bind(newId(), cle, versionLue, objet, corps, maintenant, canal).run();
  return r.meta.changes === 1 ? versionLue + 1 : null;
};

/** Une nouvelle version de la mise en page, aux mêmes conditions qu'un message. */
export const ecrireMiseEnPage = (db: D1Database, valeurs: MiseEnPage, versionLue: number, maintenant: number) =>
  ecrireMessage(db, CLE_MISE_EN_PAGE, null, JSON.stringify(valeurs), versionLue, maintenant);
