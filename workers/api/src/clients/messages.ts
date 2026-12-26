/**
 * Les messages qui partent seuls (Réglages › Messages ; lot 07 de la refonte,
 * 01/12/2026) : ce que la console en lit, ce qu'elle y écrit, et le texte que
 * l'envoi retient.
 *
 * **Un texte commun, des textes adaptés.** Chaque message a un texte commun.
 * Pour chaque type de rendez-vous — ou chaque type de stage, ou un évènement —
 * il est dans l'un de trois états : `commun` (il reçoit le texte commun),
 * `adapte` (il reçoit le sien), `off` (rien ne part). Modifier le texte commun
 * ne touche pas les textes adaptés.
 *
 * Un texte ne s'écrase jamais : une modification crée une version, et l'envoi
 * lit la plus récente. L'écriture porte la version lue : si quelqu'un a
 * enregistré entre-temps, elle est refusée (409) plutôt que d'effacer en
 * silence. Un texte ne porte personne : aucune donnée de client ici.
 */
import { lireMiseEnPage, type MiseEnPage } from '@luminose/pratique';
import { newId } from '../db';

export type Canal = 'email' | 'sms';
export type Groupe = 'rdv' | 'stage' | 'oracle';
export type Etat = 'commun' | 'adapte' | 'off';

/**
 * Les champs qu'un texte peut porter. Leur libellé est celui de l'écran ; la
 * clé est ce qui s'écrit dans le texte (`{{quand}}`).
 */
export const CHAMPS = {
  prenom: 'Prénom',
  seance: 'Type de rendez-vous',
  jour: 'Jour',
  quand: 'Jour et heure',
  lieu: 'Lieu',
  visio: 'Lien de visio',
  montant: 'Montant',
  lien_paiement: 'Lien de paiement',
  coordonnees_bancaires: 'Coordonnées bancaires',
  reglement_sur_place: 'Règlement sur place',
  // Le règlement que la personne a choisi (16/12/2026) : une phrase, selon la carte, le virement, les espèces.
  reglement: 'Règlement choisi',
  mon_telephone: 'Mon téléphone',
  questionnaire: 'Lien du questionnaire',
  enregistrement: 'Phrase sur l’enregistrement',
  evenement: 'Nom de l’évènement',
  dates: 'Dates',
  reste_a_payer: 'Reste à payer',
  // La phrase du paiement reçu ; vide quand rien n'a été payé (un stage gratuit) : sa ligne disparaît.
  paiement_recu: 'Paiement reçu (phrase)',
  // L'entretien d'avant un premier breathwork (26/12/2026) ; vide pour qui en a déjà fait avec
  // Florent, et pour un stage sans questionnaire de santé : sa ligne disparaît.
  entretien_prealable: 'Entretien préalable (phrase)',
  // Seul sur sa ligne, l'encadré des faits du message : quoi, quand, où, combien (06/12/2026).
  faits: 'Les faits (encadré)',
  // Un créneau libéré (§14.6.8) : le créneau proposé, et le bouton qui mène à la page.
  quand_propose: 'Créneau libéré (jour et heure)',
  lien_deplacement: 'Lien pour prendre le créneau',
  // L'Oracle (§14.6.9, lot 7) : où le jeu part, et combien d'exemplaires.
  adresse_livraison: 'Adresse de livraison',
  quantite: 'Quantité',
  commande: 'Commande (jeu et quantité)',
} as const;
export type Champ = keyof typeof CHAMPS;

const RDV: Champ[] = ['prenom', 'faits', 'seance', 'jour', 'quand', 'lieu', 'visio', 'montant', 'reglement', 'lien_paiement', 'coordonnees_bancaires', 'reglement_sur_place', 'mon_telephone'];
const STAGE: Champ[] = ['prenom', 'faits', 'evenement', 'dates', 'lieu', 'montant', 'paiement_recu', 'reste_a_payer', 'lien_paiement', 'coordonnees_bancaires', 'mon_telephone'];

/**
 * Les messages, dans l'ordre où ils arrivent dans une relation. Volontairement
 * courte (Florent, 01/12/2026) : pas de message « lien de paiement » à part,
 * il est dans la confirmation. Le rappel du questionnaire est venu le 13/12/2026
 * (lot 5) : une fois, s'il manque encore à J-3.
 */
export const MESSAGES = [
  {
    cle: 'seance_confirmation', groupe: 'rdv', libelle: 'Confirmation', canaux: ['email', 'sms'],
    quand: 'à la réservation, sur le site ou dans la console, une fois l’agenda écrit',
    variables: [...RDV, 'questionnaire', 'enregistrement'],
  },
  {
    cle: 'seance_paiement_rappel', groupe: 'rdv', libelle: 'Rappel de paiement', canaux: ['email'],
    quand: 'avant la séance, seulement si elle n’est ni payée, ni en attente d’un règlement en espèces',
    variables: RDV,
  },
  {
    cle: 'seance_rappel', groupe: 'rdv', libelle: 'Rappel', canaux: ['email', 'sms'],
    quand: 'avant la séance, au délai réglé dans le Flux',
    variables: [...RDV, 'questionnaire'],
  },
  {
    cle: 'questionnaire_rappel', groupe: 'rdv', libelle: 'Rappel du questionnaire', canaux: ['email'],
    quand: 'avant la séance, au délai réglé dans le Flux, seulement si le questionnaire de santé demandé n’est pas arrivé ; une seule fois',
    variables: ['prenom', 'faits', 'seance', 'jour', 'quand', 'lieu', 'questionnaire', 'mon_telephone'],
  },
  {
    cle: 'questionnaire_accuse', groupe: 'rdv', libelle: 'Questionnaire reçu', canaux: ['email'],
    quand: 'à la réception du questionnaire de santé, sans les réponses',
    variables: ['prenom', 'mon_telephone'],
  },
  {
    cle: 'seance_deplacement', groupe: 'rdv', libelle: 'Déplacement', canaux: ['email', 'sms'],
    quand: 'quand vous changez le jour ou l’heure, si « Prévenir la personne » est cochée',
    variables: RDV,
  },
  {
    cle: 'creneau_libere', groupe: 'rdv', libelle: 'Créneau libéré', canaux: ['email'],
    quand: 'quand un créneau se libère avant un rendez-vous en liste d’attente : à toutes les personnes concernées en même temps',
    variables: ['prenom', 'faits', 'seance', 'quand', 'quand_propose', 'lieu', 'lien_deplacement', 'mon_telephone'],
  },
  {
    cle: 'seance_avancee', groupe: 'rdv', libelle: 'Rendez-vous avancé', canaux: ['email', 'sms'],
    quand: 'quand la personne avance elle-même son rendez-vous sur un créneau libéré',
    variables: RDV,
  },
  {
    cle: 'seance_annulation', groupe: 'rdv', libelle: 'Annulation', canaux: ['email', 'sms'],
    quand: 'quand vous annulez le rendez-vous, si « Prévenir la personne » est cochée',
    variables: RDV,
  },
  {
    cle: 'inscription_confirmation', groupe: 'stage', libelle: 'Confirmation d’inscription', canaux: ['email'],
    quand: 'quand le paiement est reçu, ou à l’inscription si le stage est gratuit',
    variables: [...STAGE, 'entretien_prealable'],
  },
  {
    cle: 'inscription_paiement_attente', groupe: 'stage', libelle: 'Paiement en attente', canaux: ['email'],
    quand: 'inscription par virement : les coordonnées bancaires, et le lien pour payer par carte',
    variables: STAGE,
  },
  {
    cle: 'inscription_paiement_carte', groupe: 'stage', libelle: 'Paiement par carte non abouti', canaux: ['email'],
    quand: 'paiement par carte commencé sur le site et non abouti : le lien de paiement',
    variables: STAGE,
  },
  {
    cle: 'inscription_relance', groupe: 'stage', libelle: 'Rappel de paiement', canaux: ['email'],
    quand: 'inscription toujours pas payée, au délai réglé dans le Flux',
    variables: STAGE,
  },
  {
    cle: 'inscription_annulation', groupe: 'stage', libelle: 'Annulation', canaux: ['email'],
    quand: 'quand l’inscription est annulée',
    variables: STAGE,
  },
  {
    cle: 'oracle_confirmation', groupe: 'oracle', libelle: 'Confirmation de commande', canaux: ['email'],
    quand: 'quand le paiement d’une commande de l’Oracle est reçu',
    variables: ['prenom', 'faits', 'commande', 'montant', 'quantite', 'adresse_livraison', 'mon_telephone'],
  },
] as const satisfies readonly { cle: string; groupe: Groupe; libelle: string; canaux: readonly Canal[]; quand: string; variables: readonly Champ[] }[];

export type CleMessage = (typeof MESSAGES)[number]['cle'];
export const CLES_MESSAGES = MESSAGES.map((m) => m.cle) as [CleMessage, ...CleMessage[]];
export const messageDe = (cle: string) => MESSAGES.find((m) => m.cle === cle);

/**
 * Les infos pratiques d'un stage (« Écrire aux inscrits ») : écrites à la main,
 * une à deux semaines avant (Florent, 25/11 et 25/12/2026), rangées comme un texte de
 * l'évènement. Ce n'est pas un message qui part seul : il n'est pas dans la liste.
 */
export const CLE_INFOS = 'evenement_infos';

/**
 * La mise en page commune (le gabarit qui habille tous les messages) se range
 * avec eux, sous cette clé : même table, mêmes versions, même refus d'une
 * version périmée. Son corps est du JSON (`MiseEnPage`), relu sans confiance.
 */
export const CLE_MISE_EN_PAGE = 'mise_en_page';

/**
 * Le message qui donne les coordonnées bancaires (« Votre place est gardée, le
 * temps de votre virement ») : sans elles, il ne part pas (garde-fou du
 * 06/12/2026) ; l'ordre attend, marqué de ce motif, et « À traiter » le dit.
 */
export const MESSAGE_DU_VIREMENT = 'inscription_paiement_attente';
export const MOTIF_SANS_COORDONNEES = 'coordonnees_bancaires_absentes';

/** `commun`, `type:<id>`, `format:<type d'évènement>`, `evenement:<id>`. */
export const CIBLE = /^(commun|type:[\w-]{1,64}|format:[\w-]{1,64}|evenement:[\w-]{1,64})$/;

/**
 * Les stages n'ont qu'une colonne dans Réglages › Messages, le texte commun,
 * quel que soit leur type (Florent, 01/12/2026) : aucun type de stage n'a son
 * texte. Un stage précis peut avoir le sien. La résolution sait encore lire un
 * texte de type de stage (`format:`), si l'on y revenait.
 */
export const FORMATS: readonly { valeur: string; libelle: string }[] = [];

type Ligne = { cle: string; canal: Canal; cible: string; version: number; objet: string | null; corps: string; updated_at: number };

/** La version courante de chaque (message, canal, cible), et ce qui l'entoure. Une lecture groupée de quatre instructions. */
export const lireMessages = async (db: D1Database) => {
  const [textes, etats, types, reglages] = await db.batch([
    db.prepare(`
      SELECT m.cle, m.canal, m.cible, m.version, m.objet, m.corps, m.updated_at FROM messages_modeles m
      WHERE m.deleted_at IS NULL AND m.cle <> ?1 AND m.cible NOT LIKE 'evenement:%'
        AND m.version = (SELECT MAX(x.version) FROM messages_modeles x
          WHERE x.cle = m.cle AND x.canal = m.canal AND x.cible = m.cible AND x.deleted_at IS NULL)`).bind(CLE_INFOS),
    db.prepare("SELECT cle, cible, etat FROM messages_etats WHERE cible NOT LIKE 'evenement:%'"),
    db.prepare(`SELECT id, libelle, lieu, montant_centimes, etat_paiement_defaut, questionnaire_requis
      FROM types_seance WHERE deleted_at IS NULL AND actif = 1 ORDER BY ordre, cle`),
    db.prepare(`SELECT cle, valeur FROM reglages WHERE cle IN ('rappel_email_avant_h', 'rappel_sms_avant_h', 'rappel_heure', 'rappel_paiement_avant_h', 'rappel_questionnaire_avant_h', 'rappel_virement_avant_h')`),
  ]);
  const lignes = textes.results as Ligne[];
  const page = lignes.find((l) => l.cle === CLE_MISE_EN_PAGE && l.canal === 'email' && l.cible === 'commun');
  return {
    messages: MESSAGES.map((m) => ({ ...m, canaux: [...m.canaux], variables: [...m.variables] })),
    champs: CHAMPS,
    textes: lignes.filter((l) => l.cle !== CLE_MISE_EN_PAGE).map((l) => ({
      cle: l.cle, canal: l.canal, cible: l.cible, version: Number(l.version), objet: l.objet ?? '', corps: l.corps, modifieLe: Number(l.updated_at),
    })),
    etats: (etats.results as { cle: string; cible: string; etat: Etat }[]),
    types: (types.results as Record<string, unknown>[]).map((t) => ({
      id: String(t.id), libelle: String(t.libelle), lieu: String(t.lieu), montantCentimes: Number(t.montant_centimes),
      offert: Number(t.montant_centimes) === 0 || t.etat_paiement_defaut === 'offerte', questionnaire: Number(t.questionnaire_requis) === 1,
    })),
    formats: FORMATS.map((f) => ({ ...f })),
    reglages: Object.fromEntries((reglages.results as { cle: string; valeur: number }[]).map((r) => [r.cle, Number(r.valeur)])),
    miseEnPage: { valeurs: lireMiseEnPage(page?.corps), version: page ? Number(page.version) : 0, modifieLe: page ? Number(page.updated_at) : null },
  };
};

/** Les versions d'un texte, de la plus récente à la plus ancienne. Une instruction. */
export const lireVersions = async (db: D1Database, cle: string, canal: Canal, cible: string) => {
  const { results } = await db.prepare(`
    SELECT version, objet, corps, updated_at FROM messages_modeles
    WHERE cle = ?1 AND canal = ?2 AND cible = ?3 AND deleted_at IS NULL ORDER BY version DESC LIMIT 50`)
    .bind(cle, canal, cible).all<{ version: number; objet: string | null; corps: string; updated_at: number }>();
  return results.map((r) => ({ version: Number(r.version), objet: r.objet ?? '', corps: r.corps, modifieLe: Number(r.updated_at) }));
};

const changerEtatInstruction = (db: D1Database, cle: string, cible: string, etat: Etat, maintenant: number, condition = '1') =>
  db.prepare(`
    INSERT INTO messages_etats (cle, cible, etat, created_at, updated_at) SELECT ?1, ?2, ?3, ?4, ?4 WHERE ${condition}
    ON CONFLICT (cle, cible) DO UPDATE SET etat = excluded.etat, updated_at = excluded.updated_at`).bind(cle, cible, etat, maintenant);

/**
 * Une nouvelle version, si la version lue est toujours la dernière (0 : jamais
 * écrit). Écrire le texte d'un type le rend `adapte` pour ce type, dans le
 * même lot, et seulement si l'écriture a eu lieu : un texte adapté écrit mais
 * pas suivi ne servirait à rien.
 */
export const ecrireMessage = async (
  db: D1Database, cle: string, objet: string | null, corps: string, versionLue: number, maintenant: number,
  canal: Canal = 'email', cible = 'commun',
): Promise<number | null> => {
  const id = newId();
  const [r] = await db.batch([
    db.prepare(`
      INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
      SELECT ?1, ?2, ?7, ?8, ?3 + 1, ?4, ?5, ?6, ?6
      WHERE COALESCE((SELECT MAX(version) FROM messages_modeles WHERE cle = ?2 AND canal = ?7 AND cible = ?8), 0) = ?3`)
      .bind(id, cle, versionLue, objet, corps, maintenant, canal, cible),
    ...(cible === 'commun' || cle === CLE_INFOS || cle === CLE_MISE_EN_PAGE ? [] : [changerEtatInstruction(db, cle, cible, 'adapte', maintenant,
      `EXISTS (SELECT 1 FROM messages_modeles WHERE id = '${id}')`)]),
  ]);
  return r.meta.changes === 1 ? versionLue + 1 : null;
};

/**
 * L'état d'un message pour une cible. `commun` sur un texte adapté le
 * « supprime » : le type reçoit de nouveau le texte commun, et l'ancien texte
 * reste dans les versions.
 */
export const changerEtat = async (db: D1Database, cle: string, cible: string, etat: Etat, maintenant: number) => {
  await changerEtatInstruction(db, cle, cible, etat, maintenant).run();
};

/** Une nouvelle version de la mise en page, aux mêmes conditions qu'un message. */
export const ecrireMiseEnPage = (db: D1Database, valeurs: MiseEnPage, versionLue: number, maintenant: number) =>
  ecrireMessage(db, CLE_MISE_EN_PAGE, null, JSON.stringify(valeurs), versionLue, maintenant);

// ─── Le texte qui part ──────────────────────────────────────────────────────

/**
 * Les cibles d'un objet, de la plus précise à la plus générale, en SQL : une
 * séance, son type ; une inscription, son évènement puis son type d'évènement.
 * `?3` porte le type d'objet, `?4` son identifiant. Le cas du questionnaire
 * (l'accusé de réception) vient de `sensible.ts` : c'est là, et seulement là,
 * que se nomme sa table.
 */
const ciblesSql = (cibleQuestionnaire: string) => `(
    SELECT 1 AS rang, CASE ?3
      WHEN 'seance' THEN (SELECT 'type:' || type_seance_id FROM seances WHERE id = ?4)
      WHEN 'questionnaire' THEN (${cibleQuestionnaire})
      WHEN 'inscription' THEN (SELECT 'evenement:' || evenement_id FROM inscriptions WHERE id = ?4)
    END AS cible
    UNION ALL SELECT 2, CASE ?3
      WHEN 'inscription' THEN (SELECT 'format:' || e.type FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id WHERE i.id = ?4)
    END
    UNION ALL SELECT 3, 'commun'
  )`;

/**
 * L'instruction qui lit, pour un message, un canal et un objet, l'état et le
 * dernier texte de chacune de ses cibles. `resoudreTexte` en fait le choix.
 */
export const lireTexteInstruction = (db: D1Database, cle: string, canal: Canal, objetType: string, objetId: string, cibleQuestionnaire: string) =>
  db.prepare(`
    SELECT c.rang, c.cible, (SELECT etat FROM messages_etats e WHERE e.cle = ?1 AND e.cible = c.cible) AS etat, m.objet, m.corps
    FROM ${ciblesSql(cibleQuestionnaire)} c LEFT JOIN messages_modeles m ON m.cle = ?1 AND m.canal = ?2 AND m.cible = c.cible AND m.deleted_at IS NULL
      AND m.version = (SELECT MAX(x.version) FROM messages_modeles x WHERE x.cle = ?1 AND x.canal = ?2 AND x.cible = c.cible AND x.deleted_at IS NULL)
    WHERE c.cible IS NOT NULL ORDER BY c.rang`).bind(cle, canal, objetType, objetId);

export type TexteRetenu = { off: true } | { off: false; objet: string | null; corps: string; cible: string } | null;

/**
 * La résolution au départ (lot 07, §2) : de la cible la plus précise à la plus
 * générale, `off` arrête tout ; `adapte` prend son texte s'il en a un pour ce
 * canal (un type adapté par e-mail seulement garde le SMS commun) ; `commun`
 * passe au niveau suivant. `null` : aucun texte.
 */
export const resoudreTexte = (lignes: { cible: string; etat: string | null; objet: string | null; corps: string | null }[]): TexteRetenu => {
  for (const l of lignes) {
    if (l.etat === 'off') return { off: true };
    if (l.cible === 'commun' || l.etat === 'adapte') {
      if (l.corps?.trim()) return { off: false, objet: l.objet, corps: l.corps, cible: l.cible };
      if (l.cible === 'commun') return null;
    }
  }
  return null;
};
