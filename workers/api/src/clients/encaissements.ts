/**
 * L'écran Paiements par mode (décision de Florent, 18/12/2026) : trois onglets — CB,
 * Virement, Espèces —, chaque ligne marquée Séance, Stage ou Oracle ; dans chaque
 * onglet, l'attendu (échu d'abord, puis à venir) et le reçu des trois derniers mois.
 *
 * Avant, l'écran ne montrait une séance qu'une fois passée, un stage dès la place
 * gardée, et jamais l'Oracle : « 0 séance » au-dessus de séances à venir non payées,
 * c'était confus. Ici une seule règle pour les trois.
 *
 * Le mode d'une ligne : celui que la personne a choisi (`mode_paiement`), sinon celui
 * du paiement reçu (Stancer et Stripe : la carte ; Zettle : la carte sur place), sinon
 * « espèces » pour une séance en attente d'espèces. Sans rien de tout cela, la ligne
 * n'a pas de mode : l'écran la met à part, « Mode à choisir », pour qu'aucune ne
 * tombe entre les onglets.
 *
 * Six instructions en un lot, bornées chacune : le nombre de requêtes ne dépend pas
 * du volume (CLAUDE.md, pas de N+1).
 */
type Brut = Record<string, unknown>;

/** Chaque liste est bornée ; le reçu remonte à trois mois. */
export const LIGNES_PAR_LISTE = 200;
export const JOURS_RECUS = 92;
/** Une commande de l'Oracle non payée n'est plus attendue au-delà : Stancer fait expirer la tentative. */
const JOURS_COMMANDE_ATTENDUE = 7;
const JOUR = 86_400_000;

export type ModeEncaissement = 'carte' | 'virement' | 'especes';
export type LigneEncaissement = {
  nature: 'seance' | 'stage' | 'oracle';
  id: string;
  /** L'écran où la ligne s'ouvre, en ancre de la console. */
  ancre: string;
  personne: { clientId: string | null; prenom: string | null; nom: string | null };
  libelle: string;
  /** La date qui compte : la séance, le début du stage, la commande ou le paiement reçu. */
  date: string;
  montantCentimes: number;
  mode: ModeEncaissement | null;
  surPlace: boolean;
  etat: 'attendu' | 'recu';
  /** Attendu dont la date est passée : la dette. */
  echu: boolean;
  /** Une absence reste due (décision du 28/11/2026). */
  absente: boolean;
  /** Une carte commencée sans aboutir, ou refusée : le lien est à renvoyer. */
  tentative: 'commencee' | 'refusee' | null;
};

const iso = (n: unknown) => new Date(Number(n)).toISOString();
const PERSONNE_SEANCE = `c.id AS client_id,
  COALESCE(c.prenom, json_extract(s.identite_recue, '$.prenom')) AS personne_prenom,
  COALESCE(c.nom, json_extract(s.identite_recue, '$.nom')) AS personne_nom`;
const PERSONNE_INSCRIPTION = `c.id AS client_id,
  COALESCE(c.prenom, json_extract(i.identite_recue, '$.prenom')) AS personne_prenom,
  COALESCE(c.nom, json_extract(i.identite_recue, '$.nom')) AS personne_nom`;

/** Le prestataire d'un paiement reçu, ramené au mode de l'écran. */
const MODE_DU_PRESTATAIRE = `CASE p.prestataire WHEN 'virement' THEN 'virement' WHEN 'especes' THEN 'especes' ELSE 'carte' END`;

const SEANCE = (condition: string, ordre: string) => `
  SELECT s.id, s.debut, s.statut, s.etat_paiement, s.montant_centimes, s.libelle_importe, t.libelle AS type_libelle,
    COALESCE(s.mode_paiement,
      (SELECT ${MODE_DU_PRESTATAIRE} FROM paiements p WHERE p.seance_id = s.id AND p.statut = 'reussi' LIMIT 1),
      CASE WHEN s.etat_paiement = 'attente_especes' THEN 'especes' END) AS mode,
    EXISTS (SELECT 1 FROM paiements p WHERE p.seance_id = s.id AND p.statut = 'reussi' AND p.prestataire = 'zettle') AS sur_place,
    (SELECT p.statut FROM paiements p WHERE p.seance_id = s.id AND p.prestataire = 'stancer'
      ORDER BY p.created_at DESC LIMIT 1) AS tentative,
    (SELECT p.reussi_le FROM paiements p WHERE p.seance_id = s.id AND p.statut = 'reussi' LIMIT 1) AS reussi_le,
    ${PERSONNE_SEANCE}
  FROM seances s
  LEFT JOIN clients c ON c.id = s.client_id
  LEFT JOIN types_seance t ON t.id = s.type_seance_id
  WHERE s.montant_centimes > 0 AND ${condition}
  ORDER BY ${ordre} LIMIT ${LIGNES_PAR_LISTE}`;

const INSCRIPTION = (condition: string, ordre: string) => `
  SELECT i.id, i.statut, COALESCE(i.montant_centimes, e.prix_centimes) AS montant,
    e.id AS evenement_id, e.nom AS evenement_nom, e.debut AS evenement_debut,
    COALESCE(
      (SELECT ${MODE_DU_PRESTATAIRE} FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi' LIMIT 1),
      i.mode_paiement) AS mode,
    EXISTS (SELECT 1 FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi' AND p.prestataire = 'zettle') AS sur_place,
    (SELECT p.statut FROM paiements p WHERE p.inscription_id = i.id AND p.prestataire = 'stancer'
      ORDER BY p.created_at DESC LIMIT 1) AS tentative,
    (SELECT p.reussi_le FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi' LIMIT 1) AS reussi_le,
    ${PERSONNE_INSCRIPTION}
  FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id LEFT JOIN clients c ON c.id = i.client_id
  WHERE e.deleted_at IS NULL AND COALESCE(i.montant_centimes, e.prix_centimes, 0) > 0 AND ${condition}
  ORDER BY ${ordre} LIMIT ${LIGNES_PAR_LISTE}`;

const ACHAT = (condition: string, ordre: string) => `
  SELECT a.id, a.statut, a.montant_centimes, a.quantite, a.produit, a.created_at, a.payee_le, a.client_id,
    COALESCE(NULLIF(TRIM(a.facturation_nom), ''), NULL) AS facturation_nom, a.prenom, a.nom
  FROM achats a
  WHERE ${condition}
  ORDER BY ${ordre} LIMIT ${LIGNES_PAR_LISTE}`;

const tentativeDe = (statut: unknown): LigneEncaissement['tentative'] =>
  statut === 'echoue' ? 'refusee' : statut === 'cree' ? 'commencee' : null;
const modeDe = (m: unknown): ModeEncaissement | null =>
  m === 'carte' || m === 'virement' || m === 'especes' ? m : null;

export const lireEncaissements = async (db: D1Database, maintenant: number): Promise<LigneEncaissement[]> => {
  const depuis = maintenant - JOURS_RECUS * JOUR;
  const [sAttendues, sRecues, iAttendues, iRecues, aAttendus, aRecus] = await db.batch([
    // Une séance attendue : ni payée, ni offerte, ni annulée — passée ou à venir.
    db.prepare(SEANCE(`s.statut IN ('prevue', 'realisee', 'absent') AND s.etat_paiement IN ('a_payer', 'attente_especes')`,
      's.debut, s.id')),
    // Reçue : payée, la séance ou le paiement dans les trois derniers mois (une séance payée d'avance compte).
    db.prepare(SEANCE(`s.etat_paiement = 'payee' AND (s.debut >= ?1 OR EXISTS (
        SELECT 1 FROM paiements p WHERE p.seance_id = s.id AND p.statut = 'reussi' AND p.reussi_le >= ?1))`,
      's.debut DESC, s.id')).bind(depuis),
    db.prepare(INSCRIPTION(`i.statut IN ('retenue', 'confirmee')
        AND NOT EXISTS (SELECT 1 FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi')`,
      'e.debut, i.created_at')),
    db.prepare(INSCRIPTION(`EXISTS (SELECT 1 FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi' AND p.reussi_le >= ?1)`,
      'e.debut DESC, i.created_at')).bind(depuis),
    db.prepare(ACHAT(`a.statut = 'en_attente' AND a.created_at >= ?1`, 'a.created_at'))
      .bind(maintenant - JOURS_COMMANDE_ATTENDUE * JOUR),
    db.prepare(ACHAT(`a.statut IN ('payee', 'expediee') AND a.payee_le >= ?1`, 'a.payee_le DESC')).bind(depuis),
  ]);

  const seance = (r: Brut, etat: LigneEncaissement['etat']): LigneEncaissement => ({
    nature: 'seance', id: String(r.id), ancre: `agenda/${encodeURIComponent(String(r.id))}`,
    personne: { clientId: (r.client_id as string | null) ?? null, prenom: (r.personne_prenom as string | null) ?? null, nom: (r.personne_nom as string | null) ?? null },
    libelle: String(r.type_libelle ?? r.libelle_importe ?? 'Séance'),
    date: iso(r.debut), montantCentimes: Number(r.montant_centimes),
    mode: modeDe(r.mode), surPlace: Number(r.sur_place) === 1, etat,
    echu: etat === 'attendu' && Number(r.debut) < maintenant, absente: r.statut === 'absent',
    tentative: etat === 'attendu' ? tentativeDe(r.tentative) : null,
  });
  const stage = (r: Brut, etat: LigneEncaissement['etat']): LigneEncaissement => ({
    nature: 'stage', id: String(r.id), ancre: `stages/${encodeURIComponent(String(r.evenement_id))}`,
    personne: { clientId: (r.client_id as string | null) ?? null, prenom: (r.personne_prenom as string | null) ?? null, nom: (r.personne_nom as string | null) ?? null },
    libelle: String(r.evenement_nom ?? 'Stage'),
    date: iso(etat === 'recu' && r.reussi_le ? r.reussi_le : r.evenement_debut), montantCentimes: Number(r.montant),
    mode: modeDe(r.mode), surPlace: Number(r.sur_place) === 1, etat,
    echu: etat === 'attendu' && Number(r.evenement_debut) < maintenant, absente: false,
    tentative: etat === 'attendu' ? tentativeDe(r.tentative) : null,
  });
  // L'Oracle ne se paie que par carte, en ligne.
  const achat = (r: Brut, etat: LigneEncaissement['etat']): LigneEncaissement => ({
    nature: 'oracle', id: String(r.id), ancre: `oracle/${encodeURIComponent(String(r.id))}`,
    personne: { clientId: (r.client_id as string | null) ?? null, prenom: (r.facturation_nom as string | null) ?? (r.prenom as string | null) ?? null, nom: r.facturation_nom ? null : (r.nom as string | null) ?? null },
    libelle: `Oracle${Number(r.quantite) > 1 ? ` × ${Number(r.quantite)}` : ''}`,
    date: iso(etat === 'recu' ? r.payee_le : r.created_at), montantCentimes: Number(r.montant_centimes),
    mode: 'carte', surPlace: false, etat, echu: false, absente: false,
    tentative: etat === 'attendu' ? 'commencee' : null,
  });

  const lignes = (b: D1Result) => b.results as Brut[];
  return [
    ...lignes(sAttendues).map((r) => seance(r, 'attendu')),
    ...lignes(iAttendues).map((r) => stage(r, 'attendu')),
    ...lignes(aAttendus).map((r) => achat(r, 'attendu')),
    ...lignes(sRecues).map((r) => seance(r, 'recu')),
    ...lignes(iRecues).map((r) => stage(r, 'recu')),
    ...lignes(aRecus).map((r) => achat(r, 'recu')),
  ];
};
