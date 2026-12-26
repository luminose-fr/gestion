/**
 * Les données sensibles (SPEC §14.2, règle 3).
 *
 * **Le seul fichier de code qui nomme leurs tables.** Un test parcourt
 * `workers/*\/src`, `packages/*` et `apps/*` et échoue si un autre fichier en
 * écrit une. Les migrations, les tests, le jeu d'essai et la spécification sont
 * hors de ce contrôle.
 *
 * Pourquoi un seul module : ces données ne sortent par aucun chemin — ni le
 * serveur MCP, ni l'IA, ni l'export général, ni les journaux, ni le stockage du
 * navigateur. Tant que leurs noms ne s'écrivent qu'ici, la liste de ce qui les
 * lit se relit en un seul fichier.
 *
 * Chaque phase ajoute ses lectures et ses écritures dans sa section, en fin de
 * fichier : plusieurs branches y travaillent en même temps, et une section par
 * phase les fusionne sans se marcher dessus.
 */
import { ouvrirAlerte } from './alertes';
import { newId } from '../db';
import { seanceAuLienValable } from './portes/lien';
import { modeleDesNotes, questionnaireEnTexte, separerLesChamps, texteDesNotes, TITRE_ENTRETIEN, type ColonnesTrame } from './notes';
export const TABLES_SENSIBLES = [
  'questionnaires',
  'seances_notes',
  'seances_reponses',
  'clients_confiance',
  'clients_notes',
  // SPEC §16 : le résumé d'une séance enregistrée.
  'seances_resumes',
] as const;

export type TableSensible = (typeof TABLES_SENSIBLES)[number];

// ═══ Phase S2a : recevoir un questionnaire (SPEC §14.6, §14.6.1) ═══════════
//
// Ce qui suit écrit et lit le questionnaire reçu, et complète la fiche avec ce
// qu'il apporte. Les instructions sont composées ici, jouées par
// `portes/publique.ts` et `passage.ts`. Ici comme ailleurs, les paramètres sont
// numérotés : D1 ne connaît pas les paramètres nommés.

/**
 * Une condition sur un questionnaire : il existe sous l'identifiant `p` (un
 * paramètre, `?4`…) et vérifie `ou`, écrit sur l'alias `q`. C'est par elle que
 * l'ordre et les alertes d'un lot se lient à ce que le lot a réellement écrit.
 */
export const questionnaireExiste = (p: string, ou = '1') =>
  `EXISTS (SELECT 1 FROM questionnaires q WHERE q.id = ${p} AND (${ou}))`;

/** Aucun questionnaire ne porte déjà cet envoi : la mémoire d'un envoi après la purge de sa commande. */
export const sansQuestionnaireDeCetEnvoi = (p: string) =>
  `NOT EXISTS (SELECT 1 FROM questionnaires WHERE envoi_id = ${p})`;

/** L'empreinte de l'envoi qu'un questionnaire porte, s'il en porte un sous cette clé. */
export const lireMemoireEnvoi = (db: D1Database, cle: string) =>
  db.prepare('SELECT envoi_empreinte AS empreinte FROM questionnaires WHERE envoi_id = ?1').bind(cle);

/** Ce que l'insertion reçoit : l'envoi validé, mis en forme, et ce que le jeton désigne. */
export type QuestionnaireRecu = {
  id: string;
  /** La clé de la commande. */
  envoiId: string;
  envoiEmpreinte: string;
  contexte: 'seance' | 'decouverte' | 'groupe' | 'journee_externe';
  version: 'complet' | 'suivi';
  versionFormulaire: string;
  /** La séance que désigne un jeton valable ; vide sans jeton valable. */
  seanceCandidate: string | null;
  /** Le `liens_version` que le jeton porte. */
  liensVersion: number | null;
  evenementCandidat: string | null;
  /** JSON, tels qu'envoyés. */
  identite: string;
  coordonnees: string | null;
  confiance: string | null;
  /** JSON : la copie figée des questions et des réponses, et le texte libre. */
  reponses: string;
  nbOui: number;
  dateNaissanceEnvoi: string | null;
  accordVersion: number;
  /** La date de réception à Paris, `AAAA-MM-JJ` : c'est elle qui dit l'âge. */
  jourReception: string;
  /** La commande qui décide du lot. */
  commandeId: string;
};

/**
 * L'insertion du questionnaire, qui DÉCIDE ELLE-MÊME de son rattachement : elle
 * relit la séance à l'instant du lot — non annulée, à la même version des liens,
 * sans questionnaire. Entre la lecture et le lot, la séance a pu être annulée,
 * son lien révoqué, un premier questionnaire rattaché : c'est l'état du moment
 * qui vaut (§14.6.1, point 3).
 *
 *   - séance libre → rattaché (`fait`), à la séance et à son client s'il en a un ;
 *   - séance vue mais qui a déjà son questionnaire → `a_rapprocher`, AVEC la
 *     séance d'où il vient, et sans client ;
 *   - évènement existant et non supprimé → rattaché à l'évènement, sans client ;
 *   - tout le reste → `a_rapprocher`, sans rien. Jamais par l'identité déclarée.
 *
 * L'âge se lit sur la date de naissance de l'envoi, sinon sur celle de la fiche
 * désignée ; inconnu, il ne demande rien (`sans_objet`). Un suivi est « à
 * revoir » quand le client n'a aucun questionnaire complet — toujours, sans
 * client. Le texte de l'accord est celui de la version acceptée, lu dans la même
 * instruction.
 *
 * Liée à la commande du lot, et à ce qu'aucun questionnaire ne porte déjà cet
 * envoi : un rejeu ne finit jamais en panne sur l'index unique.
 */
/** Le prédicat du lien, partagé avec la vérification à l'ouverture (portes/lien.ts). */
const LIEN = seanceAuLienValable('s', '?7', '?8');

export const insertionQuestionnaire = (db: D1Database, q: QuestionnaireRecu, maintenant: number) =>
  db.prepare(`
    INSERT INTO questionnaires (
      id, envoi_id, envoi_empreinte, contexte, version, version_formulaire,
      client_id, seance_id, evenement_id, identite, coordonnees, confiance, reponses, nb_oui,
      autorisation_parentale, declaration, accord_conservation, accord_texte, accord_le,
      rattachement, a_revoir, source, created_at, updated_at
    )
    SELECT ?1, ?2, ?3, ?4, ?5, ?6,
      r.client_id, r.seance_id, r.evenement_id, ?10, ?11, ?12, ?13, ?14,
      CASE WHEN r.naissance IS NOT NULL AND date(r.naissance, '+18 years') > ?16 THEN 'a_obtenir' ELSE 'sans_objet' END,
      1, 1, (SELECT t.texte FROM textes_versions t WHERE t.cle = 'accord_conservation' AND t.version = ?17), ?18,
      CASE WHEN r.libre OR r.evt THEN 'fait' ELSE 'a_rapprocher' END,
      CASE WHEN ?5 = 'suivi' AND (r.client_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM questionnaires p WHERE p.client_id = r.client_id AND p.version = 'complet'
      )) THEN 1 ELSE 0 END,
      'site', ?18, ?18
    FROM (
      SELECT b.vue, b.libre, b.evt, b.client_id,
        CASE WHEN b.vue THEN ?7 END AS seance_id,
        CASE WHEN b.evt THEN ?9 END AS evenement_id,
        COALESCE(?15, (SELECT c.date_naissance FROM clients c WHERE c.id = b.client_id)) AS naissance
      FROM (
        SELECT
          EXISTS (SELECT 1 FROM seances s WHERE ${LIEN}) AS vue,
          EXISTS (SELECT 1 FROM seances s WHERE ${LIEN} AND s.questionnaire_id IS NULL) AS libre,
          EXISTS (SELECT 1 FROM evenements e WHERE e.id = ?9 AND e.deleted_at IS NULL) AS evt,
          (SELECT s.client_id FROM seances s WHERE ${LIEN} AND s.questionnaire_id IS NULL) AS client_id
      ) AS b
    ) AS r
    WHERE EXISTS (SELECT 1 FROM commandes WHERE id = ?19)
      AND NOT EXISTS (SELECT 1 FROM questionnaires WHERE envoi_id = ?2)`).bind(
    q.id, q.envoiId, q.envoiEmpreinte, q.contexte, q.version, q.versionFormulaire,
    q.seanceCandidate, q.liensVersion, q.evenementCandidat, q.identite, q.coordonnees, q.confiance, q.reponses, q.nbOui,
    q.dateNaissanceEnvoi, q.jourReception, q.accordVersion, maintenant, q.commandeId,
  );

/**
 * La séance reçoit son questionnaire — à la condition qu'il lui soit
 * EFFECTIVEMENT rattaché par le lot : un second envoi ou un lien révoqué ne la
 * touche pas.
 */
export const rattachementALaSeance = (db: D1Database, q: Pick<QuestionnaireRecu, 'id' | 'seanceCandidate'>, maintenant: number) =>
  db.prepare(`
    UPDATE seances SET questionnaire_id = ?1, updated_at = ?3
    WHERE id = ?2 AND questionnaire_id IS NULL
      AND EXISTS (SELECT 1 FROM questionnaires q WHERE q.id = ?1 AND q.seance_id = ?2 AND q.rattachement = 'fait')`)
    .bind(q.id, q.seanceCandidate, maintenant);

/** Ce que l'accusé de réception sait du destinataire : l'identité envoyée. */
export type DestinataireQuestionnaire = { prenom: string; nom: string; email: string | null };

/**
 * Ce que l'alerte d'un questionnaire reçu peut dire (brief du 06/12/2026) : qui
 * l'a envoyé, et pour quelle séance ou quel stage — jamais une réponse. Une
 * instruction ; `null` : il n'existe plus.
 */
export const lireQuestionnairePourAlerte = (db: D1Database, id: string) =>
  db.prepare(`
    SELECT q.identite, s.id AS seance_id, s.debut AS seance_debut, s.statut AS seance_statut, t.libelle AS type,
      e.id AS evenement_id, e.nom AS evenement, e.debut AS evenement_debut
    FROM questionnaires q
    LEFT JOIN seances s ON s.id = q.seance_id LEFT JOIN types_seance t ON t.id = s.type_seance_id
    LEFT JOIN inscriptions i ON i.id = q.inscription_id LEFT JOIN evenements e ON e.id = i.evenement_id
    WHERE q.id = ?1`).bind(id).first<Record<string, string | number | null>>();

/** L'identité envoyée avec un questionnaire : une instruction, pour qu'une lecture groupée la porte. */
export const lireIdentite = (db: D1Database, id: string) =>
  db.prepare('SELECT identite FROM questionnaires WHERE id = ?1').bind(id);

/**
 * La cible d'un accusé de réception (lot 07) : le type de la séance du
 * questionnaire, pour qu'un texte adapté à ce type s'applique. Un fragment SQL
 * dont `?4` est l'identifiant du questionnaire ; il ne lit que le lien vers la
 * séance, jamais une réponse.
 */
export const CIBLE_DU_QUESTIONNAIRE = `SELECT 'type:' || s.type_seance_id FROM questionnaires q JOIN seances s ON s.id = q.seance_id WHERE q.id = ?4`;

/**
 * Le destinataire d'un accusé de réception, depuis la ligne lue : l'identité
 * envoyée avec le questionnaire — pas la fiche, qui peut ne pas exister (« à
 * rapprocher »). `null` : le questionnaire n'existe plus (effacé) ;
 * `destinataire: null` : il existe, mais personne à qui écrire.
 */
export const destinataireDepuis = (ligne: { identite?: unknown } | null | undefined): { destinataire: DestinataireQuestionnaire | null } | null => {
  if (!ligne) return null;
  try {
    const i = JSON.parse(typeof ligne.identite === 'string' ? ligne.identite : 'null') as Record<string, unknown> | null;
    if (!i || typeof i.prenom !== 'string') return { destinataire: null };
    return {
      destinataire: {
        prenom: i.prenom,
        nom: typeof i.nom === 'string' ? i.nom : '',
        email: typeof i.email === 'string' && i.email.trim() !== '' ? i.email.trim() : null,
      },
    };
  } catch {
    return { destinataire: null };
  }
};

// ─── Compléter la fiche, après la réponse (§14.6.1, point 10) ───────────────

/**
 * Ce qu'un questionnaire peut apporter à une fiche : sept champs, remplis s'ils
 * sont vides, jamais touchés s'ils sont remplis (§14.4 : la porte publique ne
 * modifie jamais une fiche existante).
 */
const CHAMPS_FICHE: [colonne: string, source: 'coordonnees' | 'identite', chemin: string][] = [
  ['civilite', 'coordonnees', '$.civilite'],
  ['date_naissance', 'coordonnees', '$.date_naissance'],
  ['profession', 'coordonnees', '$.profession'],
  ['adresse', 'coordonnees', '$.adresse'],
  ['code_postal', 'coordonnees', '$.code_postal'],
  ['ville', 'coordonnees', '$.ville'],
  ['telephone', 'identite', '$.telephone'],
];
const CHAMPS_CONFIANCE = ['civilite', 'prenom', 'nom', 'telephone', 'email'];

/** Une valeur reçue, vide rendue nulle. */
const recu = (q: string, source: string, chemin: string) => `NULLIF(TRIM(json_extract(${q}.${source}, '${chemin}')), '')`;
const plein = (valeur: string) => `NULLIF(TRIM(${valeur}), '')`;
/** Deux valeurs différentes, les deux renseignées — casse et espaces ignorés. */
const differe = (a: string, b: string) =>
  `(${plein(a)} IS NOT NULL AND ${b} IS NOT NULL AND LOWER(REPLACE(TRIM(${a}), ' ', '')) <> LOWER(REPLACE(${b}, ' ', '')))`;

/** Le questionnaire `p` est rattaché à une fiche, et la fiche n'en a pas encore reçu ce qu'il apporte. */
const aCompleter = (a: string, p: string) =>
  `${a}.id = ${p} AND ${a}.client_id IS NOT NULL AND ${a}.rattachement = 'fait' AND ${a}.fiche_completee_le IS NULL`;

/**
 * Le lot qui complète la fiche. Tout est conditionné à `aCompleter` : rejoué,
 * il ne change rien, puisqu'il pose `fiche_completee_le` en dernier.
 *
 *   1. un écart entre l'envoi et la fiche — un autre téléphone, une autre
 *      adresse e-mail, une autre personne de confiance — ouvre `ecart_fiche` sur
 *      le questionnaire ; l'écart se lit sur la ligne reçue ;
 *   2. les champs vides de la fiche sont remplis ; `updated_at` n'avance que si
 *      l'un d'eux l'a été ;
 *   3. la personne de confiance est créée si la fiche n'en a pas ;
 *   4. le questionnaire est marqué.
 */
export const lotCompletionFiche = (db: D1Database, questionnaireId: string, maintenant: number): D1PreparedStatement[] => {
  const ecarts = [
    ...CHAMPS_FICHE.map(([col, source, chemin]) => differe(`c.${col}`, recu('q', source, chemin))),
    differe('c.email', recu('q', 'identite', '$.email')),
    `EXISTS (SELECT 1 FROM clients_confiance cc WHERE cc.client_id = c.id AND (${
      CHAMPS_CONFIANCE.map((col) => differe(`cc.${col}`, recu('q', 'confiance', `$.${col}`))).join(' OR ')}))`,
  ].join('\n        OR ');
  const vide = (col: string) => `${plein(`clients.${col}`)} IS NULL`;
  const rempli = CHAMPS_FICHE.map(([col, source, chemin]) => `(${vide(col)} AND ${recu('q', source, chemin)} IS NOT NULL)`).join(' OR ');

  return [
    ouvrirAlerte(db, { sorte: 'ecart_fiche', objetType: 'questionnaire', objetId: questionnaireId }, maintenant, `
      EXISTS (SELECT 1 FROM questionnaires q JOIN clients c ON c.id = q.client_id
      WHERE ${aCompleter('q', '?4')} AND (
        ${ecarts}))`),
    db.prepare(`
      UPDATE clients SET
        ${CHAMPS_FICHE.map(([col, source, chemin]) =>
          `${col} = CASE WHEN ${vide(col)} THEN COALESCE(${recu('q', source, chemin)}, clients.${col}) ELSE clients.${col} END`).join(',\n        ')},
        updated_at = CASE WHEN ${rempli} THEN ?2 ELSE clients.updated_at END
      FROM (SELECT * FROM questionnaires x WHERE ${aCompleter('x', '?1')}) AS q
      WHERE clients.id = q.client_id`).bind(questionnaireId, maintenant),
    db.prepare(`
      INSERT INTO clients_confiance (id, client_id, civilite, prenom, nom, telephone, email, mis_a_jour_le, questionnaire_id, created_at, updated_at)
      SELECT ?3, q.client_id, ${CHAMPS_CONFIANCE.map((col) => recu('q', 'confiance', `$.${col}`)).join(', ')}, ?2, q.id, ?2, ?2
      FROM questionnaires q
      WHERE ${aCompleter('q', '?1')}
        AND COALESCE(${CHAMPS_CONFIANCE.filter((c) => c !== 'civilite').map((col) => recu('q', 'confiance', `$.${col}`)).join(', ')}) IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM clients_confiance cc WHERE cc.client_id = q.client_id)
      ON CONFLICT DO NOTHING`).bind(questionnaireId, maintenant, newId()),
    db.prepare(`UPDATE questionnaires SET fiche_completee_le = ?2, updated_at = ?2 WHERE ${aCompleter('questionnaires', '?1')}`)
      .bind(questionnaireId, maintenant),
  ];
};

/** Les questionnaires rattachés dont la fiche n'a pas été complétée : ce que le passage planifié reprend. */
export const questionnairesAReprendre = async (db: D1Database, limite: number): Promise<string[]> => {
  const { results } = await db.prepare(`
    SELECT id FROM questionnaires
    WHERE client_id IS NOT NULL AND rattachement = 'fait' AND fiche_completee_le IS NULL AND source = 'site'
    ORDER BY created_at LIMIT ?1`).bind(limite).all<{ id: string }>();
  return results.map((r) => r.id);
};

// ═══ Phase C1 — la console des clients (SPEC §15.2, règles 4 et 7) ═════════
//
// Les notes d'une fiche et d'une séance s'écrivent contre la VERSION lue : la
// date de leur dernière écriture, ou `null` pour une note qui n'existe pas
// encore. L'écriture est conditionnelle, et `meta.changes` dit si elle a pris.
// La date avance strictement — `MAX(maintenant, version + 1)` —, si bien que
// deux écritures dans la même milliseconde donnent deux versions distinctes.
// Une première écriture n'est une insertion qu'à la condition qu'aucune ligne
// n'existe ; deux premières écritures vraiment simultanées sont départagées
// par l'index unique de S1, et la perdante reçoit le même refus.

/** Ce qu'une écriture conditionnelle a donné : la nouvelle version, ou rien. */
export type IssueNote = { ecrite: true; version: number } | { ecrite: false };

const versionSuivante = (version: number | null, maintenant: number) =>
  version === null ? maintenant : Math.max(maintenant, version + 1);

const issue = async (
  ecriture: Promise<D1Result>, version: number | null, maintenant: number,
): Promise<IssueNote> => {
  try {
    const r = await ecriture;
    return r.meta.changes === 1 ? { ecrite: true, version: versionSuivante(version, maintenant) } : { ecrite: false };
  } catch (err) {
    // La perdante de deux créations simultanées : même refus que la version périmée.
    if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) return { ecrite: false };
    throw err;
  }
};

// ─── La note d'une fiche ────────────────────────────────────────────────────

export type NoteFiche = { texte: string; version: number | null };

export const lireNoteFiche = async (db: D1Database, clientId: string): Promise<NoteFiche> => {
  const ligne = await db.prepare('SELECT texte, updated_at FROM clients_notes WHERE client_id = ?1').bind(clientId)
    .first<{ texte: string; updated_at: number }>();
  return ligne ? { texte: ligne.texte, version: Number(ligne.updated_at) } : { texte: '', version: null };
};

export const ecrireNoteFiche = (
  db: D1Database, clientId: string, texte: string, version: number | null, maintenant: number, id: string,
): Promise<IssueNote> => issue(version === null
  ? db.prepare(`
      INSERT INTO clients_notes (id, client_id, texte, created_at, updated_at)
      SELECT ?1, c.id, ?3, ?4, ?4 FROM clients c
      WHERE c.id = ?2 AND NOT EXISTS (SELECT 1 FROM clients_notes n WHERE n.client_id = ?2)`)
    .bind(id, clientId, texte, maintenant).run()
  : db.prepare(`
      UPDATE clients_notes SET texte = ?2, updated_at = MAX(?3, updated_at + 1)
      WHERE client_id = ?1 AND updated_at = ?4`)
    .bind(clientId, texte, maintenant, version).run(),
version, maintenant);

// ─── La personne de confiance d'une fiche ───────────────────────────────────

/** La fiche `id` a une personne de confiance joignable : ce que le site ne redemande pas (26/12/2026). Un fragment. */
export const confianceConnueSql = (id: string) =>
  `EXISTS (SELECT 1 FROM clients_confiance cc WHERE cc.client_id = ${id} AND TRIM(COALESCE(cc.prenom, '')) <> '' AND TRIM(COALESCE(cc.telephone, '')) <> '')`;

export type Confiance = {
  civilite: string | null; prenom: string | null; nom: string | null; telephone: string | null; email: string | null;
  misAJourLe: number | null;
};

export const lireConfiance = async (db: D1Database, clientId: string): Promise<Confiance | null> => {
  const l = await db.prepare(`
    SELECT civilite, prenom, nom, telephone, email, mis_a_jour_le FROM clients_confiance WHERE client_id = ?1`)
    .bind(clientId).first<Record<string, string | number | null>>();
  return l ? {
    civilite: l.civilite as string | null, prenom: l.prenom as string | null, nom: l.nom as string | null,
    telephone: l.telephone as string | null, email: l.email as string | null,
    misAJourLe: l.mis_a_jour_le === null ? null : Number(l.mis_a_jour_le),
  } : null;
};

/** Une par fiche : l'index unique de S1 fait d'une seconde écriture une mise à jour. Rend 0 si la fiche n'existe pas. */
export const ecrireConfiance = async (
  db: D1Database, clientId: string, c: Omit<Confiance, 'misAJourLe'>, maintenant: number, id: string,
): Promise<boolean> => {
  const r = await db.prepare(`
    INSERT INTO clients_confiance (id, client_id, civilite, prenom, nom, telephone, email, mis_a_jour_le, created_at, updated_at)
    SELECT ?1, cl.id, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8 FROM clients cl WHERE cl.id = ?2
    ON CONFLICT(client_id) DO UPDATE SET
      civilite = excluded.civilite, prenom = excluded.prenom, nom = excluded.nom,
      telephone = excluded.telephone, email = excluded.email,
      mis_a_jour_le = excluded.mis_a_jour_le, updated_at = excluded.updated_at`)
    .bind(id, clientId, c.civilite, c.prenom, c.nom, c.telephone, c.email, maintenant).run();
  return r.meta.changes === 1;
};

// ─── Les questionnaires d'une fiche : de quoi les retrouver, rien d'autre ──

/**
 * Pour la lecture groupée d'une fiche (§15.3) : la date, la version, relu ou
 * non, à revoir ou non — et l'identifiant. Pas une réponse, pas une identité.
 * Un test vérifie les clés exactes de ce que la route en rend.
 */
export const questionnairesDeLaFiche = (db: D1Database, clientId: string): D1PreparedStatement =>
  db.prepare(`
    SELECT id, created_at AS date, version, (relu_le IS NOT NULL) AS relu, a_revoir
    FROM questionnaires WHERE client_id = ?1 ORDER BY created_at DESC, id`).bind(clientId);

/**
 * Le questionnaire d'une inscription (retours du 28/11, §4) : le plus récent
 * de la personne pour ce stage. Son identifiant, pour l'ouvrir, son état —
 * 'relu' ou 'non_relu' —, et sa version — 'suivi' pour qui a déjà pratiqué avec
 * Florent, 'complet' sinon — ; NULL quand aucun n'est arrivé. Rien d'autre.
 */
export const questionnaireInscriptionSql = (i: string) => {
  // Celui que l'inscription porte (rattaché à l'envoi, §14.6.6), sinon le plus récent de la fiche pour ce stage.
  const choisi = `COALESCE(${i}.questionnaire_id, (SELECT d.id FROM questionnaires d
    WHERE d.evenement_id = ${i}.evenement_id AND d.client_id = ${i}.client_id ORDER BY d.created_at DESC LIMIT 1))`;
  return {
    id: `(SELECT q.id FROM questionnaires q WHERE q.id = ${choisi})`,
    etat: `(SELECT CASE WHEN q.relu_le IS NULL THEN 'non_relu' ELSE 'relu' END FROM questionnaires q WHERE q.id = ${choisi})`,
    version: `(SELECT q.version FROM questionnaires q WHERE q.id = ${choisi})`,
  };
};

/**
 * Le questionnaire envoyé à l'étape d'avant rejoint l'inscription (Florent,
 * 02/12/2026 ; §14.6.6). Le lien se fait par la CLÉ de l'envoi, que seule la
 * page qui l'a fait connaît — jamais par l'identité déclarée. Le questionnaire
 * doit porter ce stage, n'être rattaché à aucune inscription, et dater de
 * moins d'un jour. Il prend alors la fiche de l'inscription s'il n'en avait
 * pas : le passage planifié complète la fiche de ce qu'il apporte (adresse,
 * profession…), champs vides seulement.
 *
 * Deux instructions du lot de l'inscription, liées à `condition` (la commande
 * passée). `?1` : l'inscription ; `?2` : la clé de l'envoi ; `?3` : le stage ;
 * `?4` : l'instant.
 */
export const rattachementALInscription = (
  db: D1Database, p: { inscriptionId: string; cleEnvoi: string; evenementId: string }, maintenant: number, condition: string,
): D1PreparedStatement[] => [
  db.prepare(`
    UPDATE questionnaires SET inscription_id = ?1,
      client_id = COALESCE(client_id, (SELECT i.client_id FROM inscriptions i WHERE i.id = ?1)),
      updated_at = ?4
    WHERE id = (SELECT c.objet_id FROM commandes c
        WHERE c.porte = 'publique' AND c.cle = ?2 AND c.sorte = 'questionnaire' AND c.objet_type = 'questionnaire')
      AND evenement_id = ?3 AND inscription_id IS NULL AND created_at > ?4 - 86400000
      AND ${condition}`).bind(p.inscriptionId, p.cleEnvoi, p.evenementId, maintenant),
  db.prepare(`
    UPDATE inscriptions SET questionnaire_id = (SELECT q.id FROM questionnaires q WHERE q.inscription_id = ?1 ORDER BY q.created_at DESC LIMIT 1),
      updated_at = ?2
    WHERE id = ?1 AND questionnaire_id IS NULL
      AND EXISTS (SELECT 1 FROM questionnaires q WHERE q.inscription_id = ?1)`).bind(p.inscriptionId, maintenant),
];

/**
 * Le questionnaire JOINT à l'inscription (15/12/2026) : né dans le même lot,
 * il la rejoint par son identifiant — pas par la clé d'un envoi d'avant — et
 * prend sa fiche. Deux instructions, liées à l'existence des deux.
 */
export const rattachementDuQuestionnaireJoint = (
  db: D1Database, p: { questionnaireId: string; inscriptionId: string }, maintenant: number,
): D1PreparedStatement[] => [
  db.prepare(`
    UPDATE questionnaires SET inscription_id = ?2,
      client_id = COALESCE(client_id, (SELECT i.client_id FROM inscriptions i WHERE i.id = ?2)),
      updated_at = ?3
    WHERE id = ?1 AND inscription_id IS NULL AND EXISTS (SELECT 1 FROM inscriptions i WHERE i.id = ?2)`)
    .bind(p.questionnaireId, p.inscriptionId, maintenant),
  db.prepare(`
    UPDATE inscriptions SET questionnaire_id = ?1, updated_at = ?3
    WHERE id = ?2 AND questionnaire_id IS NULL AND EXISTS (SELECT 1 FROM questionnaires q WHERE q.id = ?1 AND q.inscription_id = ?2)`)
    .bind(p.questionnaireId, p.inscriptionId, maintenant),
];

/** Le questionnaire que l'inscription vient de recevoir, s'il a une fiche à compléter. */
/**
 * Les réponses aux questions posées à la réservation (les trois de la rencontre),
 * écrites avec la séance, dans le même lot, si `condition` tient. Le rang suit
 * l'ordre reçu : unique par construction.
 */
export const insertionReponsesReservation = (
  db: D1Database, seanceId: string, reponses: { question: string; reponse: string }[], maintenant: number, condition: string,
) => db.prepare(`
  INSERT INTO seances_reponses (id, seance_id, rang, question, reponse, created_at, updated_at)
  SELECT lower(hex(randomblob(16))), ?1, CAST(r.key AS INTEGER) + 1, json_extract(r.value, '$.question'), json_extract(r.value, '$.reponse'), ?3, ?3
  FROM json_each(?2) r WHERE ${condition}`)
  .bind(seanceId, JSON.stringify(reponses.map((r) => ({ question: r.question, reponse: r.reponse }))), maintenant);

export const questionnaireDeLInscription = (db: D1Database, inscriptionId: string) =>
  db.prepare(`SELECT q.id FROM questionnaires q WHERE q.inscription_id = ?1 AND q.client_id IS NOT NULL
    AND q.fiche_completee_le IS NULL ORDER BY q.created_at DESC LIMIT 1`).bind(inscriptionId).first<{ id: string }>();

// ─── Les notes d'une séance ─────────────────────────────────────────────────
//
// Un texte Markdown (notes.ts) dans la colonne `seance`, et deux champs courts :
// la demande initiale (`demande`) et l'intention de la séance (`objectif`).
// Chaque écriture vide les trois autres colonnes de l'ancienne trame.

export type NotesSeance = {
  texte: string | null;
  /** La demande initiale ; l'intention de la séance (retour du 16/12/2026). */
  demande: string | null;
  intention: string | null;
  version: number | null;
  /** La demande initiale de la séance précédente de la même personne : ce que l'écran propose quand celle-ci n'en a pas. */
  demandePrecedente: string | null;
  /**
   * Ce qu'une note neuve propose (`notes.ts`, `modeleDesNotes`) ; vide pour un
   * entretien préalable.
   */
  modele: string;
  /** Le questionnaire de santé de la séance, en Markdown ; `null` sans questionnaire. */
  questionnaire: string | null;
  /** Le titre sous lequel un résumé gardé entre dans les notes ; `null` : il n'y entre pas. */
  titreDuResume: string | null;
  /** En lecture seule : la copie brute de la page Notion d'origine. */
  importNotion: string | null;
  /** En lecture seule : les réponses données à la réservation, dans l'ordre. */
  reponses: { rang: number; question: string; reponse: string }[];
};

const questionnaireDe = (brut: unknown): string | null => {
  if (typeof brut !== 'string') return null;
  let contenu: { questions?: unknown; informations?: unknown } = {};
  try { contenu = JSON.parse(brut); } catch { return null; }
  const questions = Array.isArray(contenu.questions)
    ? (contenu.questions as Record<string, unknown>[]).map((q) => ({ libelle: String(q.libelle ?? ''), reponse: String(q.reponse ?? '') })).filter((q) => q.libelle)
    : [];
  const texte = questionnaireEnTexte(questions, typeof contenu.informations === 'string' ? contenu.informations : '');
  return texte || null;
};

/**
 * Trois lectures, en un aller-retour : la note, les réponses à la réservation,
 * la séance (sa nature, son questionnaire, la demande initiale de la séance
 * précédente de la même personne).
 */
export const lireNotesSeance = async (db: D1Database, seanceId: string): Promise<NotesSeance> => {
  const [notes, reponses, seance] = await db.batch([
    db.prepare(`
      SELECT demande, objectif, seance, travail_personnel, idees_suite, reponse_sms, import_notion, updated_at
      FROM seances_notes WHERE seance_id = ?1`).bind(seanceId),
    db.prepare('SELECT rang, question, reponse FROM seances_reponses WHERE seance_id = ?1 ORDER BY rang').bind(seanceId),
    db.prepare(`
      SELECT t.nature,
        (SELECT q.reponses FROM questionnaires q WHERE q.id = s.questionnaire_id
          OR (s.questionnaire_id IS NULL AND q.seance_id = s.id) ORDER BY q.created_at DESC LIMIT 1) AS questionnaire,
        (SELECT TRIM(n.demande) FROM seances p JOIN seances_notes n ON n.seance_id = p.id
          WHERE s.client_id IS NOT NULL AND p.client_id = s.client_id AND p.id <> s.id AND p.debut < s.debut
            AND TRIM(COALESCE(n.demande, '')) <> ''
          ORDER BY p.debut DESC LIMIT 1) AS demande_precedente
      FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id WHERE s.id = ?1`).bind(seanceId),
  ]);
  const n = (notes.results[0] ?? null) as Record<string, string | number | null> | null;
  const sc = (seance.results[0] ?? {}) as Record<string, string | null>;
  const nature = sc.nature ?? null;
  const lues = (reponses.results as Record<string, unknown>[]).map((r) => ({
    rang: Number(r.rang), question: String(r.question), reponse: String(r.reponse),
  }));
  let texte = n ? texteDesNotes(n as ColonnesTrame) : null;
  let demande = (n?.demande as string | null)?.trim() || null;
  let intention = (n?.objectif as string | null)?.trim() || null;
  // Une note d'avant le 16/12/2026 : ses titres « Demande » et « Objectif » reviennent dans leur champ.
  if (texte && demande === null && intention === null) ({ texte, demande, intention } = separerLesChamps(texte));
  return {
    texte, demande, intention,
    version: n ? Number(n.updated_at) : null,
    demandePrecedente: sc.demande_precedente ?? null,
    modele: modeleDesNotes(nature),
    questionnaire: questionnaireDe(sc.questionnaire),
    titreDuResume: nature === 'rencontre' ? TITRE_ENTRETIEN : null,
    importNotion: (n?.import_notion as string) ?? null,
    reponses: lues,
  };
};

export type EcritureNotes = { texte: string | null; demande: string | null; intention: string | null };

export const ecrireNotesSeance = (
  db: D1Database, seanceId: string, e: EcritureNotes, version: number | null, maintenant: number, id: string,
): Promise<IssueNote> => issue(version === null
  ? db.prepare(`
      INSERT INTO seances_notes (id, seance_id, seance, demande, objectif, created_at, updated_at)
      SELECT ?1, s.id, ?3, ?5, ?6, ?4, ?4 FROM seances s
      WHERE s.id = ?2 AND NOT EXISTS (SELECT 1 FROM seances_notes n WHERE n.seance_id = ?2)`)
    .bind(id, seanceId, e.texte, maintenant, e.demande, e.intention).run()
  : db.prepare(`
      UPDATE seances_notes SET demande = ?5, objectif = ?6, seance = ?2, travail_personnel = NULL, idees_suite = NULL,
        reponse_sms = NULL, updated_at = MAX(?3, updated_at + 1)
      WHERE seance_id = ?1 AND updated_at = ?4`)
    .bind(seanceId, e.texte, maintenant, version, e.demande, e.intention).run(),
version, maintenant);

// ═══ Refonte de la console, lot 3 : l'écran Aujourd'hui ═══════════════════
//
// Aujourd'hui montre l'ÉTAT d'une note et d'un questionnaire, jamais leur
// contenu (docs/refonte/04, §4) : deux fragments qui rendent un drapeau ou un
// mot, à placer dans un SELECT sur `seances` sous l'alias donné. Rien de ce
// que contient la table ne sort d'ici.

/** 1 si la séance a des notes écrites (une ligne de notes qui n'est pas vide), 0 sinon. */
export const notesEcritesSql = (s: string) => `EXISTS (
  SELECT 1 FROM seances_notes n WHERE n.seance_id = ${s}.id
  AND TRIM(COALESCE(n.seance, '') || COALESCE(n.demande, '') || COALESCE(n.objectif, '')
    || COALESCE(n.travail_personnel, '') || COALESCE(n.idees_suite, '') || COALESCE(n.import_notion, '')) <> '')`;

/** 'relu', 'non_relu', ou NULL quand aucun questionnaire n'est attaché à la séance. */
export const etatQuestionnaireSql = (s: string) => `(
  SELECT CASE WHEN q.relu_le IS NULL THEN 'non_relu' ELSE 'relu' END
  FROM questionnaires q WHERE q.id = ${s}.questionnaire_id)`;

// ═══ Refonte de la console, lot 8 : lire un questionnaire, le marquer relu ═
//
// L'écran qui montre les réponses : celui du questionnaire, ouvert par
// Florent depuis la séance, la fiche ou Aujourd'hui — et, depuis le 16/12/2026,
// les notes d'un entretien préalable (`lireNotesSeance`). Aucune liste ne les
// porte. Une lecture, deux décisions : relu, à revoir.

export type QuestionnaireLu = {
  id: string; recuLe: number; contexte: string; version: string | null;
  clientId: string | null; seanceId: string | null; evenementId: string | null;
  prenom: string | null; nom: string | null;
  questions: { cle: string; libelle: string; reponse: string }[];
  informations: string;
  reluLe: number | null; aRevoir: boolean; aRapprocher: boolean; autorisationAObtenir: boolean;
};

/** Le questionnaire, la personne par son prénom et son nom (sa fiche, sinon ce qu'elle a envoyé). Une instruction. */
export const lireQuestionnaire = async (db: D1Database, id: string): Promise<QuestionnaireLu | null> => {
  const q = await db.prepare(`
    SELECT q.id, q.created_at, q.contexte, q.version, q.client_id, q.seance_id, q.evenement_id, q.reponses,
      q.relu_le, q.a_revoir, q.rattachement, q.autorisation_parentale,
      COALESCE(c.prenom, json_extract(q.identite, '$.prenom')) AS prenom,
      COALESCE(c.nom, json_extract(q.identite, '$.nom')) AS nom
    FROM questionnaires q LEFT JOIN clients c ON c.id = q.client_id
    WHERE q.id = ?1`).bind(id).first<Record<string, unknown>>();
  if (!q) return null;
  let contenu: { questions?: unknown; informations?: unknown } = {};
  try { contenu = JSON.parse(String(q.reponses ?? '{}')); } catch { contenu = {}; }
  const questions = Array.isArray(contenu.questions)
    ? (contenu.questions as Record<string, unknown>[]).map((r) => ({ cle: String(r.cle ?? ''), libelle: String(r.libelle ?? ''), reponse: String(r.reponse ?? '') }))
    : [];
  return {
    id: String(q.id), recuLe: Number(q.created_at), contexte: String(q.contexte), version: (q.version as string | null) ?? null,
    clientId: (q.client_id as string | null) ?? null, seanceId: (q.seance_id as string | null) ?? null, evenementId: (q.evenement_id as string | null) ?? null,
    prenom: (q.prenom as string | null) ?? null, nom: (q.nom as string | null) ?? null,
    questions, informations: typeof contenu.informations === 'string' ? contenu.informations : '',
    reluLe: q.relu_le === null ? null : Number(q.relu_le), aRevoir: Number(q.a_revoir) === 1, aRapprocher: q.rattachement === 'a_rapprocher',
    autorisationAObtenir: q.autorisation_parentale === 'a_obtenir',
  };
};

/**
 * Marquer relu : la date, et « à revoir » retombe ; l'alerte `a_revoir` qui
 * désignait ce questionnaire se résout dans le même lot. Rendre `false` : il
 * n'existe pas.
 */
export const marquerQuestionnaireRelu = async (db: D1Database, id: string, maintenant: number): Promise<boolean> => {
  const [maj] = await db.batch([
    db.prepare('UPDATE questionnaires SET relu_le = ?2, a_revoir = 0, updated_at = ?2 WHERE id = ?1').bind(id, maintenant),
    db.prepare(`UPDATE alertes SET resolue_le = ?2, updated_at = ?2
      WHERE sorte = 'a_revoir' AND objet_type = 'questionnaire' AND objet_id = ?1 AND resolue_le IS NULL`).bind(id, maintenant),
  ]);
  return maj.meta.changes === 1;
};

/** « À revoir avec la personne » : le questionnaire n'est plus relu, il attend l'échange. */
export const marquerQuestionnaireARevoir = async (db: D1Database, id: string, maintenant: number): Promise<boolean> => {
  const r = await db.prepare('UPDATE questionnaires SET a_revoir = 1, relu_le = NULL, updated_at = ?2 WHERE id = ?1').bind(id, maintenant).run();
  return r.meta.changes === 1;
};

/** Les questionnaires reçus sans fiche (« à rapprocher ») : l'identité envoyée, jamais les réponses. Une instruction. */
export const questionnairesARattacher = async (db: D1Database) => {
  const { results } = await db.prepare(`
    SELECT id, created_at, contexte,
      json_extract(identite, '$.prenom') AS prenom, json_extract(identite, '$.nom') AS nom,
      json_extract(identite, '$.email') AS email
    FROM questionnaires WHERE rattachement = 'a_rapprocher' AND client_id IS NULL
    ORDER BY created_at LIMIT 100`).all();
  return results as Record<string, unknown>[];
};

/** Rattacher un questionnaire à une fiche ; l'alerte qui le désignait se résout. `false` : rien d'écrit. */
export const rattacherQuestionnaire = async (db: D1Database, id: string, clientId: string, maintenant: number): Promise<boolean> => {
  const [maj] = await db.batch([
    db.prepare(`UPDATE questionnaires SET client_id = ?2, rattachement = 'fait', updated_at = ?3
      WHERE id = ?1 AND rattachement = 'a_rapprocher' AND EXISTS (SELECT 1 FROM clients WHERE id = ?2)`).bind(id, clientId, maintenant),
    db.prepare(`UPDATE alertes SET resolue_le = ?2, updated_at = ?2
      WHERE sorte = 'a_rapprocher' AND objet_type = 'questionnaire' AND objet_id = ?1 AND resolue_le IS NULL
        AND EXISTS (SELECT 1 FROM questionnaires WHERE id = ?1 AND rattachement = 'fait')`).bind(id, maintenant),
  ]);
  return maj.meta.changes === 1;
};

// ═══ SPEC §16 : le résumé d'une séance enregistrée ═════════════════════════
//
// Ni l'audio ni la transcription ne sont gardés (choix de Florent, 29/11/2026) :
// seul le résumé, proposé puis gardé. Écarté, il est effacé.

export type ResumeSeance = {
  id: string; seanceId: string; resume: string; etat: 'propose' | 'garde'; dureeS: number | null;
  moteur: string; creeLe: number; seanceDebut?: number; typeLibelle?: string | null;
};

const enResume = (r: Record<string, unknown>): ResumeSeance => ({
  id: String(r.id), seanceId: String(r.seance_id), resume: String(r.resume), etat: r.etat as ResumeSeance['etat'],
  dureeS: r.duree_s === null ? null : Number(r.duree_s), moteur: String(r.moteur), creeLe: Number(r.created_at),
  seanceDebut: r.seance_debut === undefined ? undefined : Number(r.seance_debut), typeLibelle: (r.type_libelle as string | null | undefined) ?? undefined,
});

/**
 * Ce qu'il faut retirer d'une transcription avant de la faire résumer : les
 * coordonnées de la personne et de sa personne de confiance. Une instruction.
 */
export const identifiantsDeLaSeance = async (db: D1Database, seanceId: string) => db.prepare(`
  SELECT c.prenom, c.nom, c.email, c.telephone, c.adresse, c.code_postal, c.ville,
    k.prenom AS confiance_prenom, k.nom AS confiance_nom, k.telephone AS confiance_telephone, k.email AS confiance_email,
    COALESCE(t.nature, 'seance') AS nature, s.client_id
  FROM seances s LEFT JOIN clients c ON c.id = s.client_id
  LEFT JOIN clients_confiance k ON k.client_id = s.client_id
  LEFT JOIN types_seance t ON t.id = s.type_seance_id
  WHERE s.id = ?1`).bind(seanceId).first<Record<string, string | null>>();

/** Le résumé proposé d'une séance : il remplace le précédent proposé, jamais un résumé gardé. Un lot. */
export const proposerResume = async (
  db: D1Database, seanceId: string, resume: string, dureeS: number | null, moteur: string, maintenant: number,
): Promise<string> => {
  const id = newId();
  await db.batch([
    db.prepare(`DELETE FROM seances_resumes WHERE seance_id = ?1 AND etat = 'propose'`).bind(seanceId),
    db.prepare(`
      INSERT INTO seances_resumes (id, seance_id, client_id, resume, etat, duree_s, moteur, created_at, updated_at)
      SELECT ?1, s.id, s.client_id, ?3, 'propose', ?4, ?5, ?6, ?6 FROM seances s WHERE s.id = ?2`)
      .bind(id, seanceId, resume, dureeS, moteur, maintenant),
  ]);
  return id;
};

export const lireResumesSeance = async (db: D1Database, seanceId: string): Promise<ResumeSeance[]> => {
  const { results } = await db.prepare(`SELECT * FROM seances_resumes WHERE seance_id = ?1 ORDER BY created_at DESC, id`).bind(seanceId).all();
  return (results as Record<string, unknown>[]).map(enResume);
};

/** Les résumés gardés d'une fiche, avec la date et le type de leur séance. Une instruction. */
export const lireResumesFiche = async (db: D1Database, clientId: string): Promise<ResumeSeance[]> => {
  const { results } = await db.prepare(`
    SELECT r.*, s.debut AS seance_debut, COALESCE(t.libelle, s.libelle_importe) AS type_libelle
    FROM seances_resumes r JOIN seances s ON s.id = r.seance_id LEFT JOIN types_seance t ON t.id = s.type_seance_id
    WHERE r.client_id = ?1 AND r.etat = 'garde' ORDER BY s.debut DESC, r.id`).bind(clientId).all();
  return (results as Record<string, unknown>[]).map(enResume);
};

/** Garder un résumé, retouché ou non. */
export const garderResume = async (db: D1Database, id: string, resume: string, maintenant: number): Promise<boolean> =>
  (await db.prepare(`UPDATE seances_resumes SET resume = ?2, etat = 'garde', updated_at = ?3 WHERE id = ?1`).bind(id, resume, maintenant).run()).meta.changes === 1;

/** Écarter un résumé : il est effacé, rien n'en reste. */
export const ecarterResume = async (db: D1Database, id: string): Promise<boolean> =>
  (await db.prepare(`DELETE FROM seances_resumes WHERE id = ?1`).bind(id).run()).meta.changes === 1;

// ─── S4 : l'effacement d'une personne (règle 8, Annexe C) ───────────────────

/**
 * Les questionnaires d'une personne à effacer : les siens, et ceux « à
 * rapprocher » qui la désignent — par l'e-mail ou le téléphone reçus, ou par
 * une séance ou une inscription retirée avec elle. `?1` : la fiche ; `?2` :
 * l'e-mail normalisé ; `?3` : les neuf derniers chiffres du téléphone ; `?4`
 * et `?5` : les séances et les inscriptions retirées, en tableaux JSON.
 */
export const lireQuestionnairesAEffacer = (db: D1Database, clientId: string, email: string, telephone9: string, seances: string[], inscriptions: string[]) =>
  db.prepare(`SELECT id FROM questionnaires WHERE client_id = ?1 OR (client_id IS NULL AND (
      (?2 <> '' AND (LOWER(TRIM(json_extract(identite, '$.email'))) = ?2 OR LOWER(TRIM(json_extract(coordonnees, '$.email'))) = ?2))
      OR (LENGTH(?3) = 9 AND (${neufChiffres("json_extract(identite, '$.telephone')")} = ?3 OR ${neufChiffres("json_extract(coordonnees, '$.telephone')")} = ?3))
      OR seance_id IN (SELECT value FROM json_each(?4))
      OR inscription_id IN (SELECT value FROM json_each(?5))))`)
    .bind(clientId, email, telephone9, JSON.stringify(seances), JSON.stringify(inscriptions));

/** Les neuf derniers chiffres d'un téléphone, en SQL : « 06 12… » et « +33 6 12… » se rejoignent. */
export const neufChiffres = (expr: string) =>
  `SUBSTR(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(${expr}, ''), ' ', ''), '.', ''), '-', ''), '+', ''), '(', ''), ')', ''), -9)`;

/**
 * Les questionnaires « à rapprocher » retirés avec la personne ; les siens partent par la cascade.
 * Une instruction et ses paramètres, sans base : la restauration la rejoue hors du Worker.
 */
export const sqlEffacerQuestionnairesSansFiche = (ids: string[]) =>
  ({ sql: 'DELETE FROM questionnaires WHERE client_id IS NULL AND id IN (SELECT value FROM json_each(?1))', params: [JSON.stringify(ids)] });

// ═══ Lot 5 du 13/12/2026 : le questionnaire de santé qui manque ═════════════
//
// La veille d'une séance ou d'un stage qui demande le questionnaire, Florent est
// prévenu s'il n'est pas arrivé (`questionnaire_manquant`). Ces deux lectures ne
// rendent que des identifiants et des instants : rien du questionnaire.

/** Une séance prévue dont le type demande le questionnaire, et qui n'en a pas. */
const SEANCE_SANS_QUESTIONNAIRE = `s.statut = 'prevue' AND s.origine <> 'import' AND s.questionnaire_id IS NULL
  AND EXISTS (SELECT 1 FROM types_seance t WHERE t.id = s.type_seance_id AND t.questionnaire_requis = 1)`;

/** Une inscription active à un stage qui demande le questionnaire, sans questionnaire pour ce stage. */
const INSCRIPTION_SANS_QUESTIONNAIRE = `i.statut IN ('retenue', 'payee', 'confirmee') AND e.questionnaire_requis = 1 AND e.deleted_at IS NULL
  AND ${questionnaireInscriptionSql('i').id} IS NULL`;

/**
 * Les séances et les inscriptions qui commencent dans `(maintenant, maintenant + fenetre]`
 * sans leur questionnaire : de quoi inscrire l'alerte de la veille. Une instruction,
 * bornée à `limite` lignes.
 */
export const objetsSansQuestionnaire = async (db: D1Database, maintenant: number, fenetre: number, limite: number) => {
  const { results } = await db.prepare(`
    SELECT 'seance' AS objet_type, s.id AS objet_id, s.debut FROM seances s
    WHERE s.debut > ?1 AND s.debut <= ?1 + ?2 AND ${SEANCE_SANS_QUESTIONNAIRE}
    UNION ALL
    SELECT 'inscription', i.id, e.debut FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id
    WHERE e.debut > ?1 AND e.debut <= ?1 + ?2 AND ${INSCRIPTION_SANS_QUESTIONNAIRE}
    ORDER BY 3 LIMIT ?3`).bind(maintenant, fenetre, limite).all<{ objet_type: 'seance' | 'inscription'; objet_id: string; debut: number }>();
  return results;
};

/** Le questionnaire manque-t-il toujours, et l'objet est-il encore à venir ? Relu au départ de l'alerte. */
export const questionnaireManqueEncore = async (db: D1Database, objetType: string, objetId: string, maintenant: number) => {
  const l = objetType === 'inscription'
    ? await db.prepare(`SELECT 1 AS manque FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id
        WHERE i.id = ?1 AND e.debut > ?2 AND ${INSCRIPTION_SANS_QUESTIONNAIRE}`).bind(objetId, maintenant).first()
    : await db.prepare(`SELECT 1 AS manque FROM seances s WHERE s.id = ?1 AND s.debut > ?2 AND ${SEANCE_SANS_QUESTIONNAIRE}`)
      .bind(objetId, maintenant).first();
  return !!l;
};
