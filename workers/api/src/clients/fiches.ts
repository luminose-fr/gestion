/**
 * Les fiches, vues de la console (SPEC §15.3, « Les fiches »).
 *
 * Chaque lecture a un nombre d'instructions fixe, indépendant du volume
 * (règle 2 du chapitre 15) : la liste en une instruction, ses agrégats en
 * sous-requêtes ; une fiche en une lecture groupée (`db.batch`). Aucune ne
 * porte le contenu d'une table sensible : d'un questionnaire, une fiche ne
 * dit que de quoi le retrouver (`sensible.ts`).
 */
import { inscrireFicheBrevo } from './contacts';
import { cleClient, nomRecherche, normaliserEmail, normaliserNom } from '@luminose/pratique';
import { confianceConnueSql, questionnairesDeLaFiche } from './sensible';
import { surListeNoireSql } from './liste-noire';

export const PAR_PAGE = 50;

/** Les champs qu'une création ou une modification accepte (§15.3), et rien d'autre. */
export type ChampsFiche = Partial<{
  civilite: string | null;
  prenom: string;
  nom: string | null;
  email: string | null;
  telephone: string | null;
  dateNaissance: string | null;
  /** « Ne saisir que l'âge » (lot 06, §5.2) : l'année déduite, et le drapeau. */
  anneeNaissanceEstimee: number | null;
  naissanceApprox: boolean;
  profession: string | null;
  adresse: string | null;
  codePostal: string | null;
  ville: string | null;
  pays: string | null;
  origine: string | null;
  motCleGoogleAds: string | null;
  viaProfessionnelId: string | null;
  viaClientId: string | null;
  coupleClientId: string | null;
}>;

const COLONNES: Record<Exclude<keyof ChampsFiche, 'coupleClientId'>, string> = {
  civilite: 'civilite', prenom: 'prenom', nom: 'nom', email: 'email', telephone: 'telephone',
  dateNaissance: 'date_naissance', anneeNaissanceEstimee: 'annee_naissance_estimee', naissanceApprox: 'naissance_approx', profession: 'profession', adresse: 'adresse', codePostal: 'code_postal',
  ville: 'ville', pays: 'pays', origine: 'origine', motCleGoogleAds: 'mot_cle_google_ads',
  viaProfessionnelId: 'via_professionnel_id', viaClientId: 'via_client_id',
};

/** `%`, `_` et la barre de fuite de la saisie ne sont que des caractères. */
const motifLike = (texte: string) => `%${texte.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export type LigneFiche = {
  id: string; prenom: string; nom: string; ville: string | null;
  nbSeances: number; derniereSeance: number | null; prochaineSeance: number | null;
};

/**
 * La liste, 50 par page, par ordre alphabétique, en UNE instruction. `q` se
 * cherche sans accents dans le prénom et le nom (`nom_recherche`), et dans
 * l'adresse e-mail. Une ligne de plus est lue pour savoir s'il y a une suite.
 */
export const rechercherFiches = async (
  db: D1Database, q: string, page: number, maintenant: number,
): Promise<{ fiches: LigneFiche[]; suite: boolean }> => {
  const nom = nomRecherche(q, '');
  const email = normaliserEmail(q);
  const filtre = nom === '' && email === ''
    ? ''
    : `WHERE (c.nom_recherche LIKE ?2 ESCAPE '\\' OR (?3 <> '%%' AND LOWER(COALESCE(c.email, '')) LIKE ?3 ESCAPE '\\'))`;
  const { results } = await db.prepare(`
    SELECT c.id, c.prenom, c.nom, c.ville,
      (SELECT COUNT(*) FROM seances s WHERE s.client_id = c.id AND s.statut <> 'annulee') AS nb_seances,
      (SELECT MAX(s.debut) FROM seances s WHERE s.client_id = c.id AND s.statut <> 'annulee' AND s.debut < ?1) AS derniere_seance,
      (SELECT MIN(s.debut) FROM seances s WHERE s.client_id = c.id AND s.statut = 'prevue' AND s.debut >= ?1) AS prochaine_seance
    FROM clients c
    ${filtre}
    ORDER BY c.nom_recherche, c.id
    LIMIT ?4 OFFSET ?5`)
    .bind(maintenant, motifLike(nom), email === '' ? '%%' : motifLike(email), PAR_PAGE + 1, page * PAR_PAGE).all();
  const lignes = (results as Record<string, unknown>[]).map((r) => ({
    id: String(r.id), prenom: String(r.prenom), nom: String(r.nom), ville: (r.ville as string) ?? null,
    nbSeances: Number(r.nb_seances),
    derniereSeance: r.derniere_seance === null ? null : Number(r.derniere_seance),
    prochaineSeance: r.prochaine_seance === null ? null : Number(r.prochaine_seance),
  }));
  return { fiches: lignes.slice(0, PAR_PAGE), suite: lignes.length > PAR_PAGE };
};

/**
 * Les fiches semblables à ce qui se saisit (§15.3) : même clé, même adresse,
 * ou même prénom ET même nom, sans accents. **Une valeur vide ne se compare à
 * rien** : sans adresse saisie, les fiches sans adresse ne sont pas semblables,
 * et un prénom seul ne ramène pas tous les homonymes de prénom.
 */
export const fichesSemblables = async (
  db: D1Database, prenom: string, nom: string, email: string,
): Promise<{ id: string; prenom: string; nom: string; ville: string | null }[]> => {
  const cle = cleClient(email, prenom, nom);
  const adresse = normaliserEmail(email);
  const p = normaliserNom(prenom);
  const n = normaliserNom(nom);
  const recherche = p !== '' && n !== '' ? nomRecherche(p, n) : null;
  const { results } = await db.prepare(`
    SELECT id, prenom, nom, ville FROM clients
    WHERE (?1 IS NOT NULL AND cle_client = ?1)
       OR (?2 <> '' AND email = ?2)
       OR (?3 IS NOT NULL AND nom_recherche = ?3)
    ORDER BY nom_recherche, id LIMIT 20`).bind(cle, adresse, recherche).all();
  return (results as Record<string, unknown>[]).map((r) => ({
    id: String(r.id), prenom: String(r.prenom), nom: String(r.nom), ville: (r.ville as string) ?? null,
  }));
};

/** Les valeurs d'identité normalisées, la clé et le nom de recherche, recalculés ensemble. */
export const identite = (prenom: string, nom: string, email: string | null) => {
  const p = normaliserNom(prenom);
  const n = normaliserNom(nom);
  const e = email === null ? null : normaliserEmail(email) || null;
  return { prenom: p, nom: n, email: e, nomRecherche: nomRecherche(p, n), cleClient: cleClient(e, p, n) };
};

/**
 * Le lien « couple » s'écrit des deux côtés, et se défait des deux côtés,
 * dans le lot de l'écriture : l'ancien conjoint de chacun est délié.
 */
const lienCouple = (db: D1Database, id: string, conjoint: string | null, maintenant: number): D1PreparedStatement[] => conjoint === null
  ? [
    db.prepare('UPDATE clients SET couple_client_id = NULL, updated_at = ?2 WHERE couple_client_id = ?1').bind(id, maintenant),
    db.prepare('UPDATE clients SET couple_client_id = NULL, updated_at = ?2 WHERE id = ?1').bind(id, maintenant),
  ]
  : [
    db.prepare('UPDATE clients SET couple_client_id = NULL, updated_at = ?3 WHERE couple_client_id = ?1 AND id <> ?2').bind(id, conjoint, maintenant),
    db.prepare('UPDATE clients SET couple_client_id = NULL, updated_at = ?3 WHERE couple_client_id = ?2 AND id <> ?1').bind(id, conjoint, maintenant),
    db.prepare('UPDATE clients SET couple_client_id = ?2, updated_at = ?3 WHERE id = ?1').bind(id, conjoint, maintenant),
    db.prepare('UPDATE clients SET couple_client_id = ?1, updated_at = ?3 WHERE id = ?2').bind(id, conjoint, maintenant),
  ];

/** Crée une fiche, et son lien de couple, en un lot. Prénom obligatoire. */
export const creerFiche = async (
  db: D1Database, id: string, champs: ChampsFiche & { prenom: string }, maintenant: number,
): Promise<void> => {
  const ident = identite(champs.prenom, champs.nom ?? '', champs.email ?? null);
  const valeurs: Record<string, unknown> = {};
  for (const [cle, colonne] of Object.entries(COLONNES)) {
    const v = champs[cle as keyof typeof COLONNES];
    if (v !== undefined) valeurs[colonne] = typeof v === 'boolean' ? (v ? 1 : 0) : v;
  }
  Object.assign(valeurs, {
    id, prenom: ident.prenom, nom: ident.nom, email: ident.email,
    nom_recherche: ident.nomRecherche, cle_client: ident.cleClient, created_at: maintenant, updated_at: maintenant,
  });
  const colonnes = Object.keys(valeurs);
  const insertion = db.prepare(`INSERT INTO clients (${colonnes.join(', ')}) VALUES (${colonnes.map((_, i) => `?${i + 1}`).join(', ')})`)
    .bind(...colonnes.map((c) => valeurs[c]));
  const couple = champs.coupleClientId ? lienCouple(db, id, champs.coupleClientId, maintenant) : [];
  await db.batch([insertion, ...couple, inscrireFicheBrevo(db, id, maintenant)]);
};

/**
 * Modifie une fiche : les champs reçus, puis le nom de recherche et la clé,
 * recalculés sur les valeurs qui en résultent — dans la même instruction, à
 * partir de la ligne lue juste avant. Rend `false` si la fiche n'existe pas.
 */
export const modifierFiche = async (db: D1Database, id: string, champs: ChampsFiche, maintenant: number): Promise<boolean> => {
  const actuelle = await db.prepare('SELECT prenom, nom, email FROM clients WHERE id = ?1').bind(id)
    .first<{ prenom: string; nom: string; email: string | null }>();
  if (!actuelle) return false;
  const ident = identite(
    champs.prenom ?? actuelle.prenom,
    champs.nom === undefined ? actuelle.nom : champs.nom ?? '',
    champs.email === undefined ? actuelle.email : champs.email,
  );
  const sets: Record<string, unknown> = {};
  for (const [cle, colonne] of Object.entries(COLONNES)) {
    const v = champs[cle as keyof typeof COLONNES];
    if (v !== undefined) sets[colonne] = typeof v === 'boolean' ? (v ? 1 : 0) : v;
  }
  Object.assign(sets, {
    prenom: ident.prenom, nom: ident.nom, email: ident.email,
    nom_recherche: ident.nomRecherche, cle_client: ident.cleClient, updated_at: maintenant,
  });
  const colonnes = Object.keys(sets);
  const instructions = [
    db.prepare(`UPDATE clients SET ${colonnes.map((c, i) => `${c} = ?${i + 2}`).join(', ')} WHERE id = ?1`)
      .bind(id, ...colonnes.map((c) => sets[c])),
  ];
  if (champs.coupleClientId !== undefined) instructions.push(...lienCouple(db, id, champs.coupleClientId, maintenant));
  // L'adresse qui manquait vient d'être saisie : la personne rejoint la lettre, comme à la création.
  if (!actuelle.email && ident.email) instructions.push(inscrireFicheBrevo(db, id, maintenant));
  const [r] = await db.batch(instructions);
  return r.meta.changes === 1;
};

type Brut = Record<string, unknown>;

export type FicheComplete = {
  fiche: Brut;
  viaProfessionnel: { id: string; nom: string } | null;
  viaClient: { id: string; prenom: string; nom: string } | null;
  couple: { id: string; prenom: string; nom: string } | null;
  aRecommande: { id: string; prenom: string; nom: string }[];
  seances: Brut[];
  inscriptions: Brut[];
  listeQuestionnaires: { id: string; date: number; version: string | null; relu: boolean; aRevoir: boolean }[];
  /** Ses commandes de l'Oracle payées ou expédiées (lot 10) : une commande jamais payée n'est pas un achat. */
  commandesOracle: Brut[];
};

/**
 * Une fiche et tout ce qu'elle montre, en UNE lecture groupée de six
 * instructions. Le numéro d'une séance est son rang parmi les séances non
 * annulées de la personne, par date — calculé ici, jamais rangé.
 */
export const lireFiche = async (db: D1Database, id: string): Promise<FicheComplete | null> => {
  const [fiche, recommandees, seances, inscriptions, formulaires, achats] = await db.batch([
    db.prepare(`
      SELECT c.id, c.civilite, c.prenom, c.nom, c.email, c.telephone, c.date_naissance, c.annee_naissance_estimee, c.naissance_approx, c.profession, c.adresse,
        c.code_postal, c.ville, c.pays, c.origine, c.mot_cle_google_ads, c.created_at, c.updated_at,
        c.liste_noire_forcee, c.liste_noire_levee_le, c.liste_noire_motif, ${surListeNoireSql('c')} AS sur_liste_noire,
        p.id AS pro_id, p.nom AS pro_nom,
        v.id AS via_id, v.prenom AS via_prenom, v.nom AS via_nom,
        k.id AS couple_id, k.prenom AS couple_prenom, k.nom AS couple_nom
      FROM clients c
      LEFT JOIN professionnels p ON p.id = c.via_professionnel_id
      LEFT JOIN clients v ON v.id = c.via_client_id
      LEFT JOIN clients k ON k.id = c.couple_client_id
      WHERE c.id = ?1`).bind(id),
    db.prepare('SELECT id, prenom, nom FROM clients WHERE via_client_id = ?1 ORDER BY nom_recherche, id').bind(id),
    db.prepare(`
      SELECT s.id, s.debut, s.duree_min, s.statut, s.etat_paiement, s.montant_centimes, s.mode, s.libelle_importe, s.motif,
        t.id AS type_id, t.cle AS type_cle, t.libelle AS type_libelle,
        CASE WHEN s.statut <> 'annulee'
          THEN ROW_NUMBER() OVER (PARTITION BY s.statut = 'annulee' ORDER BY s.debut, s.id) END AS numero
      FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id
      WHERE s.client_id = ?1
      ORDER BY s.debut DESC, s.id DESC`).bind(id),
    db.prepare(`
      SELECT i.id, i.statut, i.mode_paiement, i.retenue_jusqua, i.montant_centimes, i.created_at,
        e.id AS evenement_id, e.nom AS evenement_nom, e.debut AS evenement_debut
      FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id
      WHERE i.client_id = ?1
      ORDER BY e.debut DESC, i.id`).bind(id),
    questionnairesDeLaFiche(db, id),
    db.prepare(`
      SELECT id, statut, quantite, ville, adresse, complement, code_postal, pays, montant_centimes, created_at
      FROM achats WHERE client_id = ?1 AND statut IN ('payee', 'expediee') ORDER BY created_at DESC, id`).bind(id),
  ]);
  const f = fiche.results[0] as Brut | undefined;
  if (!f) return null;
  return {
    fiche: f,
    viaProfessionnel: f.pro_id ? { id: String(f.pro_id), nom: String(f.pro_nom) } : null,
    viaClient: f.via_id ? { id: String(f.via_id), prenom: String(f.via_prenom), nom: String(f.via_nom) } : null,
    couple: f.couple_id ? { id: String(f.couple_id), prenom: String(f.couple_prenom), nom: String(f.couple_nom) } : null,
    aRecommande: (recommandees.results as Brut[]).map((r) => ({ id: String(r.id), prenom: String(r.prenom), nom: String(r.nom) })),
    seances: seances.results as Brut[],
    inscriptions: inscriptions.results as Brut[],
    listeQuestionnaires: (formulaires.results as Brut[]).map((q) => ({
      id: String(q.id), date: Number(q.date), version: (q.version as string) ?? null,
      relu: Number(q.relu) === 1, aRevoir: Number(q.a_revoir) === 1,
    })),
    commandesOracle: achats.results as Brut[],
  };
};

/** La fiche existe-t-elle ? Pour distinguer « introuvable » d'un autre refus. */
export const ficheExiste = async (db: D1Database, id: string): Promise<boolean> =>
  (await db.prepare('SELECT 1 AS un FROM clients WHERE id = ?1').bind(id).first()) !== null;

/**
 * La civilité reçue du site (réservation, inscription) complète la fiche de cette
 * clé quand elle n'en a pas, et seulement si la fiche est seule de sa clé — comme le
 * rattachement. Une civilité déjà posée, par Florent ou un questionnaire, ne change
 * pas. Sans civilité reçue, l'instruction ne touche rien. `condition` : la commande
 * passée, écrite par l'appelant.
 */
export const completerCivilite = (
  db: D1Database, cleClient: string | null, civilite: string | null, condition: string, maintenant: number,
) => db.prepare(`
  UPDATE clients SET civilite = ?2, updated_at = ?3
  WHERE cle_client = ?1 AND ?2 IS NOT NULL AND civilite IS NULL
    AND (SELECT COUNT(*) FROM clients d WHERE d.cle_client = ?1) = 1
    AND ${condition}`).bind(cleClient, civilite, maintenant);

/**
 * Le téléphone reçu du site complète la fiche qui n'en a pas, comme la civilité : l'Oracle
 * s'est acheté sans téléphone jusqu'au 26/12/2026, et sans lui `adresseConnue` redemanderait l'adresse à chaque
 * parcours. Un numéro déjà posé ne change pas.
 */
export const completerTelephone = (
  db: D1Database, cleClient: string | null, telephone: string | null, condition: string, maintenant: number,
) => db.prepare(`
  UPDATE clients SET telephone = ?2, updated_at = ?3
  WHERE cle_client = ?1 AND ?2 IS NOT NULL AND COALESCE(TRIM(telephone), '') = ''
    AND (SELECT COUNT(*) FROM clients d WHERE d.cle_client = ?1) = 1
    AND ${condition}`).bind(cleClient, telephone?.trim() || null, maintenant);

/**
 * L'adresse reçue avec une réservation par virement (18/12/2026) complète la fiche de
 * cette clé quand elle n'en a aucune — adresse, code postal et ville vides —, et
 * seulement si la fiche est seule de sa clé, comme la civilité. Une adresse déjà posée
 * ne change pas. `condition` : la commande passée, écrite par l'appelant.
 */
export const completerAdresse = (
  db: D1Database, cleClient: string | null,
  a: { adresse: string; code_postal: string; ville: string; pays: string } | null, condition: string, maintenant: number,
) => db.prepare(`
  UPDATE clients SET adresse = ?2, code_postal = ?3, ville = ?4, pays = COALESCE(NULLIF(TRIM(pays), ''), ?5), updated_at = ?6
  WHERE cle_client = ?1 AND ?2 IS NOT NULL
    AND COALESCE(TRIM(adresse), '') = '' AND COALESCE(TRIM(code_postal), '') = '' AND COALESCE(TRIM(ville), '') = ''
    AND (SELECT COUNT(*) FROM clients d WHERE d.cle_client = ?1) = 1
    AND ${condition}`).bind(cleClient, a?.adresse.trim() ?? null, a?.code_postal.trim() ?? null, a?.ville.trim() ?? null, a?.pays ?? null, maintenant);

/**
 * Les chiffres d'un numéro de téléphone, la France ramenée à son 0 : « +33 6 12… »,
 * « 0033 6 12… », « +33 (0)6 12… » et « 06 12… » se valent. Rien d'autre n'est interprété.
 */
export const chiffresDuTelephone = (t: string | null | undefined): string => {
  const c = String(t ?? '').replace(/\D/g, '');
  const national = /^(?:00)?330?([1-9]\d{8})$/.exec(c)?.[1];
  return national ? '0' + national : c;
};

/** Ce que gestion connaît déjà d'une personne, en oui ou non : jamais une valeur. */
export type DejaConnu = { adresse: boolean; pratique: boolean; profil: boolean; confiance: boolean };

/**
 * Les colonnes que lit `connuDeLaLigne`, sur la fiche `c` ; `maintenant` est un paramètre
 * numéroté. Avoir pratiqué, c'est une séance de breathwork ou un stage passés, ni annulés ni
 * manqués. `majeure` : une date de naissance exacte, et 18 ans révolus — mineure, on la
 * redemande, le site doit dire l'autorisation parentale.
 */
export const colonnesConnues = (maintenant: string) => `
      c.telephone, c.adresse, c.code_postal, c.ville, c.profession,
      (c.date_naissance IS NOT NULL AND COALESCE(c.naissance_approx, 0) = 0 AND date(c.date_naissance, '+18 years') <= date(${maintenant} / 1000, 'unixepoch')) AS majeure,
      ${confianceConnueSql('c.id')} AS confiance_connue,
      (EXISTS (SELECT 1 FROM seances ps JOIN types_seance pt ON pt.id = ps.type_seance_id
        WHERE ps.client_id = c.id AND pt.cle = 'seance_breathwork' AND ps.debut < ${maintenant} AND ps.statut NOT IN ('annulee', 'absent'))
      OR EXISTS (SELECT 1 FROM inscriptions pi JOIN evenements pe ON pe.id = pi.evenement_id
        WHERE pi.client_id = c.id AND pe.type = 'respiration-holotropique' AND pe.debut < ${maintenant} AND pi.statut IN ('payee', 'confirmee'))) AS pratique`;

export const connuDeLaLigne = (f: Record<string, string | number | null>): DejaConnu => {
  const rempli = (v: string | number | null) => String(v ?? '').trim() !== '';
  return {
    adresse: rempli(f.adresse) && rempli(f.code_postal) && rempli(f.ville),
    pratique: Number(f.pratique) === 1,
    profil: Number(f.majeure) === 1 && rempli(f.profession),
    confiance: Number(f.confiance_connue) === 1,
  };
};

/**
 * Ce que gestion connaît déjà de cette personne (Florent, 21/12/2026 pour l'adresse,
 * 26/12/2026 pour le reste : « on ne redemande pas ce qu'on a »). Oui seulement si le
 * prénom, le nom et l'e-mail désignent une fiche seule de sa clé, et que son téléphone est
 * celui saisi. Le téléphone est le garde-fou : connaître le nom et l'e-mail de quelqu'un ne
 * suffit pas à apprendre qu'il consulte. Une requête.
 */
export const dejaConnu = async (
  db: D1Database, i: { prenom: string; nom: string; email: string | null; telephone?: string | null }, maintenant: number,
): Promise<DejaConnu> => {
  const rien: DejaConnu = { adresse: false, pratique: false, profil: false, confiance: false };
  const saisi = chiffresDuTelephone(i.telephone);
  if (saisi.length < 6) return rien;
  const { cleClient: cle } = identite(i.prenom, i.nom, i.email);
  if (!cle) return rien;
  const { results } = await db.prepare(`SELECT ${colonnesConnues('?2')}
    FROM clients c WHERE c.cle_client = ?1 LIMIT 2`).bind(cle, maintenant).all();
  if (results.length !== 1) return rien;
  const f = results[0] as Record<string, string | number | null>;
  return chiffresDuTelephone(String(f.telephone ?? '')) === saisi ? connuDeLaLigne(f) : rien;
};

/** L'adresse seule : ce que la réservation et l'inscription revérifient à l'envoi. */
export const adresseConnue = async (db: D1Database, i: Parameters<typeof dejaConnu>[1]): Promise<boolean> =>
  (await dejaConnu(db, i, Date.now())).adresse;

/**
 * L'adresse que donne un questionnaire de santé joint (rue, code postal et ville, tous
 * remplis) vaut adresse de facturation : le site ne la redemande pas (21/12/2026). La
 * France d'office, comme sur l'écran du site pour une séance en présence.
 */
export const adresseDuQuestionnaire = (
  c: { adresse?: string | null; code_postal?: string | null; ville?: string | null } | null | undefined,
): { adresse: string; code_postal: string; ville: string; pays: string } | null => {
  const a = String(c?.adresse ?? '').trim(), cp = String(c?.code_postal ?? '').trim(), v = String(c?.ville ?? '').trim();
  return a && cp && v ? { adresse: a, code_postal: cp, ville: v, pays: 'FR' } : null;
};
