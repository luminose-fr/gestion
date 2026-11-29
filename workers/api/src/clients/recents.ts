/**
 * Les personnes à des volumes réels (lot 06 — docs/refonte/06-volumes-et-saisies.md,
 * §2 et §6) : « Récents », « Toutes les fiches » avec ses filtres et son tri,
 * et les valeurs d'origine avec leur nombre d'usages.
 *
 * Une liste alphabétique de 500 fiches ne sert à rien : par défaut, on montre
 * les personnes pour qui il vient de se passer quelque chose. « Récents » est
 * une seule liste depuis le 29/11/2026 (demande de Florent, qui remplace les
 * quatre sections « À venir », « Nouvelles », « Vues », « Sans suite ») : les
 * dix fiches créées ou modifiées le plus récemment — la fiche elle-même, ou
 * une séance qui lui est rattachée.
 *
 * Nombre d'instructions fixe, indépendant du volume : Récents, un lot de deux
 * (la liste, le compte des fiches) ; Toutes les fiches, une instruction ; les
 * valeurs, une instruction. Aucune table sensible.
 */
import { normaliserEmail, nomRecherche } from '@luminose/pratique';

const JOUR = 86_400_000;

/**
 * Les seuils, en un seul endroit (§2.2) : ils iront plus tard dans Réglages.
 * À reprogrammer au-delà de 21 jours ; « en cours » si une séance dans les 60 jours.
 */
export const SEUILS = {
  aReprogrammerJours: 21,
  enCoursJours: 60,
} as const;

export const LIGNES_RECENTS = 10;
export const PAR_PAGE_TOUTES = 50;

/** Les agrégats d'une fiche, en sous-requêtes ; `?1` est l'instant présent. */
const DERNIERE = `(SELECT MAX(s.debut) FROM seances s WHERE s.client_id = c.id AND s.statut = 'realisee' AND s.debut < ?1)`;
const PROCHAINE = `(SELECT MIN(s.debut) FROM seances s WHERE s.client_id = c.id AND s.statut = 'prevue' AND s.debut >= ?1)`;
const NB = `(SELECT COUNT(*) FROM seances s WHERE s.client_id = c.id AND s.statut = 'realisee')`;
/** Le dernier geste sur la fiche : elle-même, ou l'une de ses séances (créée, déplacée, notée, payée…). */
const ACTIVITE = `MAX(c.updated_at, c.created_at, COALESCE((SELECT MAX(s.updated_at) FROM seances s WHERE s.client_id = c.id), 0))`;

const COLONNES = `c.id, c.nom_recherche, c.email, c.telephone, c.prenom, c.nom, c.ville, c.origine, c.created_at,
  ${DERNIERE} AS derniere, ${PROCHAINE} AS prochaine, ${NB} AS nb, ${ACTIVITE} AS activite,
  (SELECT t.nature FROM seances s JOIN types_seance t ON t.id = s.type_seance_id
   WHERE s.client_id = c.id AND s.statut = 'prevue' AND s.debut >= ?1 ORDER BY s.debut LIMIT 1) AS nature_prochaine,
  (SELECT COALESCE(t.libelle, s.libelle_importe) FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id
   WHERE s.client_id = c.id AND s.statut = 'prevue' AND s.debut >= ?1 ORDER BY s.debut LIMIT 1) AS type_prochaine`;

/** Les fiches et leurs agrégats, comme une table : les conditions s'écrivent dessus. */
const FICHES = `(SELECT ${COLONNES} FROM clients c) c`;

export type LigneRecente = {
  id: string; prenom: string; nom: string; ville: string | null; origine: string | null; creeeLe: number;
  derniere: number | null; prochaine: number | null; nbSeances: number;
  /** Le type du prochain rendez-vous : « Rencontre », « Séance »… */
  typeProchaine: string | null;
  /** Une rencontre ou une première séance à venir. */
  premiereFois: boolean;
  /** Rien de prévu, dernière séance il y a plus de 21 jours. */
  aReprogrammer: boolean;
};

const enLigne = (r: Record<string, unknown>, maintenant: number): LigneRecente => {
  const derniere = r.derniere === null ? null : Number(r.derniere);
  const prochaine = r.prochaine === null ? null : Number(r.prochaine);
  const nb = Number(r.nb);
  return {
    id: String(r.id), prenom: String(r.prenom), nom: String(r.nom), ville: (r.ville as string | null) ?? null,
    origine: (r.origine as string | null) ?? null, creeeLe: Number(r.created_at), derniere, prochaine, nbSeances: nb,
    typeProchaine: (r.type_prochaine as string | null) ?? null,
    premiereFois: prochaine !== null && (r.nature_prochaine === 'rencontre' || nb === 0),
    aReprogrammer: prochaine === null && derniere !== null && derniere < maintenant - SEUILS.aReprogrammerJours * JOUR,
  };
};

/** Les dix fiches les plus récemment créées ou modifiées, et le compte des fiches : un lot de deux. */
export const lireRecents = async (db: D1Database, maintenant: number) => {
  const [liste, compte] = await db.batch([
    db.prepare(`SELECT * FROM ${FICHES} ORDER BY c.activite DESC, c.id LIMIT ?2`).bind(maintenant, LIGNES_RECENTS),
    db.prepare('SELECT COUNT(*) AS n FROM clients'),
  ]);
  return {
    recents: (liste.results as Record<string, unknown>[]).map((r) => enLigne(r, maintenant)),
    fiches: Number((compte.results[0] as { n: number }).n),
  };
};

// ─── Toutes les fiches ──────────────────────────────────────────────────────

export type Statut = 'en_cours' | 'en_pause' | 'jamais';
const STATUT: Record<Statut, string> = {
  en_cours: `(c.derniere >= ?1 - ${SEUILS.enCoursJours * JOUR} OR c.prochaine IS NOT NULL)`,
  jamais: 'c.nb = 0',
  en_pause: `(c.nb > 0 AND NOT (c.derniere >= ?1 - ${SEUILS.enCoursJours * JOUR} OR c.prochaine IS NOT NULL))`,
};
const CREEE: Record<string, number> = { '30j': 30, '90j': 90, an: 365 };
const TRIS = { nom: 'c.nom_recherche', ville: "COALESCE(c.ville, '')", provenance: "COALESCE(c.origine, '')", seances: 'c.nb', derniere: 'COALESCE(c.derniere, 0)', prochaine: 'COALESCE(c.prochaine, 9e15)' } as const;
export type Tri = keyof typeof TRIS;

export type FiltresToutes = {
  q?: string; statut?: Statut; ville?: string; provenance?: string; creee?: '30j' | '90j' | 'an';
  /** L'abécédaire (29/11/2026) : la première lettre du prénom, sans accent — « É » compte pour « e ». */
  lettre?: string;
  tri?: Tri; sens?: 'asc' | 'desc'; page?: number;
};

/** `%`, `_` et la barre de fuite de la saisie ne sont que des caractères. */
const motifLike = (texte: string) => `%${texte.replace(/[\\%_]/g, (x) => `\\${x}`)}%`;

/** Les chiffres d'un téléphone ; un 0 national se cherche aussi en +33. */
const chiffres = (q: string) => q.replace(/\D/g, '');

/**
 * Toutes les fiches, filtrées et triées, 50 par page, avec le total : UNE
 * instruction (`COUNT(*) OVER ()`). La recherche porte sur le prénom et le
 * nom sans accents, l'e-mail, et les chiffres du téléphone.
 */
export const lireToutes = async (db: D1Database, f: FiltresToutes, maintenant: number) => {
  const conditions: string[] = [];
  const valeurs: unknown[] = [maintenant];
  const lier = (v: unknown) => { valeurs.push(v); return `?${valeurs.length}`; };
  const q = (f.q ?? '').trim();
  if (q) {
    const parties = [`c.nom_recherche LIKE ${lier(motifLike(nomRecherche(q, '')))} ESCAPE '\\'`];
    const email = normaliserEmail(q);
    if (email.includes('@') || /[a-z]/.test(email)) parties.push(`LOWER(COALESCE(c.email, '')) LIKE ${lier(motifLike(email))} ESCAPE '\\'`);
    const tel = chiffres(q);
    if (tel.length >= 4) {
      const nu = `REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(c.telephone, ''), ' ', ''), '.', ''), '-', ''), '+', '')`;
      parties.push(`${nu} LIKE ${lier(`%${tel}%`)}`);
      if (tel.startsWith('0')) parties.push(`${nu} LIKE ${lier(`%33${tel.slice(1)}%`)}`);
    }
    conditions.push(`(${parties.join(' OR ')})`);
  }
  if (f.statut) conditions.push(STATUT[f.statut]);
  if (f.ville) conditions.push(`c.ville = ${lier(f.ville)}`);
  if (f.provenance) conditions.push(`c.origine = ${lier(f.provenance)}`);
  if (f.creee) conditions.push(`c.created_at >= ?1 - ${CREEE[f.creee] * JOUR}`);
  // `nom_recherche` commence par le prénom, sans accents ni casse (`nomRecherche`).
  if (f.lettre) conditions.push(`c.nom_recherche LIKE ${lier(`${f.lettre}%`)}`);
  const tri = TRIS[f.tri ?? 'derniere'];
  const sens = (f.sens ?? (f.tri && f.tri !== 'derniere' ? 'asc' : 'desc')) === 'asc' ? 'ASC' : 'DESC';
  // Une recherche sans tri explicite : ce qui commence par la saisie d'abord.
  const pertinence = q && !f.tri ? `(c.nom_recherche LIKE ${lier(`${nomRecherche(q, '')}%`)}) DESC, ` : '';
  const page = f.page ?? 0;
  const { results } = await db.prepare(`
    SELECT *, COUNT(*) OVER () AS total FROM ${FICHES}
    ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
    ORDER BY ${pertinence}${tri} ${sens}, c.nom_recherche, c.id
    LIMIT ${lier(PAR_PAGE_TOUTES)} OFFSET ${lier(page * PAR_PAGE_TOUTES)}`).bind(...valeurs).all();
  const lignes = results as Record<string, unknown>[];
  const total = lignes.length ? Number(lignes[0].total) : 0;
  return { fiches: lignes.map((r) => enLigne(r, maintenant)), total, suite: (page + 1) * PAR_PAGE_TOUTES < total };
};

// ─── Les valeurs ────────────────────────────────────────────────────────────

/** Sans accents ni casse, pour reconnaître « Google ads » et « Google Ads ». */
export const sansAccents = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Les valeurs distinctes d'une colonne libre, avec leur nombre d'usages, de la
 * plus fréquente à la moins fréquente. Les variantes de casse et d'accents se
 * fondent sous l'écriture la plus fréquente (§5.2). Une instruction.
 */
const valeursDe = async (db: D1Database, colonne: 'origine' | 'ville'): Promise<{ valeur: string; n: number }[]> => {
  const { results } = await db.prepare(`SELECT ${colonne} AS v, COUNT(*) AS n FROM clients WHERE TRIM(COALESCE(${colonne}, '')) <> '' GROUP BY ${colonne}`).all();
  const fondues = new Map<string, { valeur: string; n: number; meilleure: number }>();
  for (const r of results as { v: string; n: number }[]) {
    const cle = sansAccents(r.v);
    const deja = fondues.get(cle);
    if (!deja) fondues.set(cle, { valeur: r.v.trim(), n: Number(r.n), meilleure: Number(r.n) });
    else {
      deja.n += Number(r.n);
      if (Number(r.n) > deja.meilleure) { deja.valeur = r.v.trim(); deja.meilleure = Number(r.n); }
    }
  }
  return [...fondues.values()].map(({ valeur, n }) => ({ valeur, n })).sort((a, b) => b.n - a.n || a.valeur.localeCompare(b.valeur, 'fr'));
};

export const valeursFiches = async (db: D1Database) => {
  const [origines, villes] = await Promise.all([valeursDe(db, 'origine'), valeursDe(db, 'ville')]);
  return { origines, villes };
};
