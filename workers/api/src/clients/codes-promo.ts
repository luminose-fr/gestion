/**
 * Les codes promo des stages (Florent, 02/12/2026 ; SPEC §14.6.6). Les
 * séances n'en ont pas.
 *
 * **Le montant se calcule ici, jamais dans le navigateur.** La page envoie un
 * code ; gestion dit s'il vaut pour ce stage, à cet instant, et ce qu'il reste
 * à payer. L'inscription refait le calcul, et la dernière utilisation se
 * décide dans le lot qui garde la place (`conditionCode`) : deux inscriptions
 * simultanées ne dépassent pas la limite.
 *
 * Une utilisation compte dès que la place est gardée (retenue, payée,
 * confirmée) ; une place rendue ou annulée ne compte plus.
 */
import { newId } from '../db';

/** Ce que la personne tape, mis en forme : sans espaces autour, en capitales. */
export const normaliserCode = (code: string) => code.trim().toUpperCase();

/** Un code bien formé : lettres, chiffres, tiret et soulignement, de 2 à 40 caractères. */
export const CODE_VALIDE = /^[A-Z0-9_-]{2,40}$/;

const VIVANTES = "('retenue', 'payee', 'confirmee')";

/**
 * Le code vaut pour l'évènement `?ev`, à l'instant `?t` : actif, pour ce stage
 * ou pour tous, pas échu, sous sa limite. Une expression SQL sur `k`.
 */
export const codeApplicable = (k: string, ev: string, t: string) => `${k}.actif = 1
  AND (${k}.evenement_id IS NULL OR ${k}.evenement_id = ${ev})
  AND (${k}.fin_le IS NULL OR ${k}.fin_le >= ${t})
  AND (${k}.utilisations_max IS NULL OR ${k}.utilisations_max > (
    SELECT COUNT(*) FROM inscriptions u WHERE u.code_promo = ${k}.code AND u.statut IN ${VIVANTES}))`;

export type CodeLu = { code: string; reduction_pourcent: number | null; reduction_centimes: number | null };

/**
 * Le code, s'il vaut pour ce stage maintenant. Une instruction. Un code qui
 * ne laisserait rien à payer ne vaut pas (Florent, 02/12/2026 : « pas de
 * code à 100 % ») : l'appelant le refuse (`laisseAPayer`).
 */
export const lireCodeApplicable = (db: D1Database, code: string, evenementId: string, maintenant: number) =>
  db.prepare(`SELECT k.code, k.reduction_pourcent, k.reduction_centimes FROM codes_promo k
    WHERE k.code = ?1 AND ${codeApplicable('k', '?2', '?3')}`).bind(code, evenementId, maintenant);

/**
 * Ce qu'il reste à payer : le prix moins la réduction, jamais sous zéro. Un
 * pourcentage s'arrondit au centime — 15 % de 160 € : 136 €.
 */
export const montantApresCode = (prixCentimes: number, k: Pick<CodeLu, 'reduction_pourcent' | 'reduction_centimes'>) => {
  const prix = Math.max(0, Math.trunc(prixCentimes));
  const reduction = k.reduction_pourcent !== null
    ? Math.round((prix * Number(k.reduction_pourcent)) / 100)
    : Math.min(prix, Number(k.reduction_centimes ?? 0));
  return { montant: prix - reduction, reduction };
};

/** Le code laisse-t-il au moins 1 € à payer sur ce prix ? Sinon, il ne s'applique pas. */
export const laisseAPayer = (prixCentimes: number, k: Pick<CodeLu, 'reduction_pourcent' | 'reduction_centimes'>) =>
  montantApresCode(prixCentimes, k).montant >= 100;

/**
 * La condition du lot de l'inscription : le code vaut encore, pour ce stage, à
 * cet instant — dernière utilisation comprise. Les valeurs sont composées dans
 * l'expression : le code est déjà normalisé et vérifié (`CODE_VALIDE`).
 */
export const conditionCode = (code: string, evenementId: string, maintenant: number) => {
  if (!CODE_VALIDE.test(code) || !/^[A-Za-z0-9_-]+$/.test(evenementId)) throw new Error('incident: code_mal_forme');
  return `EXISTS (SELECT 1 FROM codes_promo k WHERE k.code = '${code}'
    AND ${codeApplicable('k', `'${evenementId}'`, String(Math.trunc(maintenant)))})`;
};

// ─── La console ─────────────────────────────────────────────────────────────

export type ChampsCode = {
  code?: string; reductionPourcent?: number | null; reductionCentimes?: number | null;
  evenementId?: string | null; finLe?: number | null; utilisationsMax?: number | null; actif?: boolean;
};

const COLONNES: Record<keyof ChampsCode, string> = {
  code: 'code', reductionPourcent: 'reduction_pourcent', reductionCentimes: 'reduction_centimes',
  evenementId: 'evenement_id', finLe: 'fin_le', utilisationsMax: 'utilisations_max', actif: 'actif',
};

/**
 * Tous les codes, du plus récent au plus ancien, avec leur stage et leurs
 * utilisations (places gardées ou payées). Une instruction.
 */
export const listeCodes = async (db: D1Database) => {
  const { results } = await db.prepare(`
    SELECT k.*, e.nom AS evenement_nom, e.debut AS evenement_debut,
      (SELECT COUNT(*) FROM inscriptions u WHERE u.code_promo = k.code AND u.statut IN ${VIVANTES}) AS utilisations
    FROM codes_promo k LEFT JOIN evenements e ON e.id = k.evenement_id
    ORDER BY k.created_at DESC, k.id LIMIT 500`).all();
  return results as Record<string, unknown>[];
};

export const creerCode = async (db: D1Database, champs: Required<Pick<ChampsCode, 'code'>> & ChampsCode, maintenant: number) => {
  const id = newId();
  const valeurs: Record<string, unknown> = { id, created_at: maintenant, updated_at: maintenant };
  for (const [cle, colonne] of Object.entries(COLONNES)) {
    const v = champs[cle as keyof ChampsCode];
    if (v !== undefined) valeurs[colonne] = typeof v === 'boolean' ? (v ? 1 : 0) : v;
  }
  const colonnes = Object.keys(valeurs);
  await db.prepare(`INSERT INTO codes_promo (${colonnes.join(', ')}) VALUES (${colonnes.map((_, i) => `?${i + 1}`).join(', ')})`)
    .bind(...colonnes.map((c) => valeurs[c])).run();
  return id;
};

/** `false` : aucun code de cet identifiant. */
export const modifierCode = async (db: D1Database, id: string, champs: ChampsCode, maintenant: number): Promise<boolean> => {
  const valeurs: unknown[] = [id, maintenant];
  const sets: string[] = [];
  for (const [cle, colonne] of Object.entries(COLONNES)) {
    const v = champs[cle as keyof ChampsCode];
    if (v === undefined) continue;
    valeurs.push(typeof v === 'boolean' ? (v ? 1 : 0) : v);
    sets.push(`${colonne} = ?${valeurs.length}`);
  }
  const r = await db.prepare(`UPDATE codes_promo SET ${[...sets, 'updated_at = ?2'].join(', ')} WHERE id = ?1`).bind(...valeurs).run();
  return r.meta.changes === 1;
};
