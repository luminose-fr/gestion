/**
 * Effacer une personne (SPEC §14.2, règle 8 ; §14.11, phase S4 ; Annexe C,
 * la matrice d'effacement — NORMATIF).
 *
 * Après un effacement, plus aucune ligne ne mène à la personne, hors ses
 * paiements, détachés : ce sont des pièces comptables.
 *
 * Ce que la base fait seule, en cascade, quand la fiche part : ses séances et
 * leurs mouvements, notes, réponses et résumés ; sa personne de confiance ; ses
 * notes ; ses réponses de santé ; ses inscriptions. Les paiements perdent leur
 * séance ou leur inscription ; les fiches qui la désignaient perdent ce lien.
 *
 * Ce qu'aucune cascade n'atteint, et que ce module cherche :
 * - les séances, inscriptions et réponses de santé « à rapprocher » (sans fiche)
 *   qui portent son e-mail ou son téléphone — pas son seul nom : un homonyme
 *   n'est pas elle ;
 * - les réponses de santé sans fiche reliées à une séance ou une inscription retirée ;
 * - les commandes, ordres et alertes qui désignent l'une de ces lignes, ou la
 *   fiche, ou un ordre retiré (liens polymorphes, sans clé étrangère).
 *
 * Deux lots, un nombre d'instructions fixe : la lecture (huit), puis
 * l'écriture, d'un seul tenant (une transaction D1). Rien n'est journalisé.
 * La trace (`effacements`) garde les identifiants retirés, pas l'identité :
 * elle sert à rejouer l'effacement après une restauration. Elle garde aussi, le
 * temps de les retirer de l'agenda Google, les évènements de ses séances : leur
 * titre porte son nom, et la séance qui y menait n'existe plus (Florent, 24/12/2026).
 */
import { normaliserEmail } from '@luminose/pratique';
import { newId } from '../db';
import { Refus } from '../refus';
import { lireQuestionnairesAEffacer, neufChiffres, sqlEffacerQuestionnairesSansFiche } from './sensible';

/** `agenda` : les évènements Google encore à retirer (`retirerLesEffaces`, agenda-seances.ts) ; absent quand il n'en reste pas. */
export type Retires = { seances: string[]; inscriptions: string[]; sante: string[]; agenda?: string[] };
export type BilanEffacement = { seances: number; inscriptions: number; sante: number; paiements: number };

const ids = (r: D1Result) => (r.results as { id: string }[]).map((l) => l.id);
/** Une identité reçue (JSON) qui porte cet e-mail ou ce téléphone. `?2` e-mail, `?3` neuf chiffres. */
const porteLIdentite = (colonne: string) => `(
  (?2 <> '' AND LOWER(TRIM(json_extract(${colonne}, '$.email'))) = ?2)
  OR (LENGTH(?3) = 9 AND ${neufChiffres(`json_extract(${colonne}, '$.telephone')`)} = ?3))`;

/** Ce que l'effacement retirerait : pour l'écran de confirmation, sans rien écrire. */
const recenser = async (db: D1Database, clientId: string) => {
  const fiche = await db.prepare('SELECT email, telephone FROM clients WHERE id = ?').bind(clientId)
    .first<{ email: string | null; telephone: string | null }>();
  if (!fiche) throw new Refus('Fiche introuvable.', 404);
  const email = normaliserEmail(fiche.email ?? '');
  const tel = (fiche.telephone ?? '').replace(/\D/g, '').slice(-9);
  const [seances, inscriptions, paiements] = await db.batch([
    db.prepare(`SELECT id, agenda_evenement_id AS evenement FROM seances WHERE client_id = ?1 OR (client_id IS NULL AND ${porteLIdentite('identite_recue')})`).bind(clientId, email, tel),
    db.prepare(`SELECT id FROM inscriptions WHERE client_id = ?1 OR (client_id IS NULL AND ${porteLIdentite('identite_recue')})`).bind(clientId, email, tel),
    db.prepare(`SELECT COUNT(*) AS n FROM paiements p WHERE p.seance_id IN (SELECT id FROM seances WHERE client_id = ?1)
      OR p.inscription_id IN (SELECT id FROM inscriptions WHERE client_id = ?1)`).bind(clientId),
  ]);
  const s = ids(seances), i = ids(inscriptions);
  const q = ids(await lireQuestionnairesAEffacer(db, clientId, email, tel, s, i).all());
  const agenda = (seances.results as { evenement: string | null }[]).flatMap((l) => (l.evenement ? [l.evenement] : []));
  return { seances: s, inscriptions: i, sante: q, agenda, paiements: Number((paiements.results[0] as { n: number }).n) };
};

export const apercuEffacement = async (db: D1Database, clientId: string): Promise<BilanEffacement> => {
  const r = await recenser(db, clientId);
  return { seances: r.seances.length, inscriptions: r.inscriptions.length, sante: r.sante.length, paiements: r.paiements };
};

export type Instruction = { sql: string; params: unknown[] };

/**
 * Les instructions qui retirent la personne et tout ce qui mène à elle. Sans
 * base, rejouables : elles ne visent que des identifiants. Le Worker les
 * exécute ; la restauration (sauvegarde/restaurer.ts) les rejoue après coup.
 */
export const planEffacement = (clientId: string, r: Retires): Instruction[] => {
  const objets = JSON.stringify([
    ['client', clientId], ...r.seances.map((id) => ['seance', id]), ...r.inscriptions.map((id) => ['inscription', id]),
    ...r.sante.map((id) => ['questionnaire', id]),
  ]);
  // Les ordres qui désignent ces lignes, puis ce qui désigne ces ordres.
  const vise = (alias: string) => `EXISTS (SELECT 1 FROM json_each(?1) j WHERE json_extract(j.value, '$[0]') = ${alias}.objet_type AND json_extract(j.value, '$[1]') = ${alias}.objet_id)`;
  const ordres = `SELECT o.id FROM ordres o WHERE ${vise('o')}`;
  return [
    { sql: `DELETE FROM alertes WHERE ${vise('alertes')} OR (objet_type = 'ordre' AND objet_id IN (${ordres}))`, params: [objets] },
    { sql: `DELETE FROM commandes WHERE ${vise('commandes')} OR (objet_type = 'ordre' AND objet_id IN (${ordres}))`, params: [objets] },
    { sql: `DELETE FROM ordres WHERE ${vise('ordres')}`, params: [objets] },
    sqlEffacerQuestionnairesSansFiche(r.sante),
    { sql: 'DELETE FROM inscriptions WHERE client_id IS NULL AND id IN (SELECT value FROM json_each(?1))', params: [JSON.stringify(r.inscriptions)] },
    { sql: 'DELETE FROM seances WHERE client_id IS NULL AND id IN (SELECT value FROM json_each(?1))', params: [JSON.stringify(r.seances)] },
    // Ses achats restent, détachés : ce sont des pièces comptables, comme ses paiements.
    { sql: 'UPDATE achats SET client_id = NULL WHERE client_id = ?1', params: [clientId] },
    // La fiche, et la cascade de l'Annexe C.
    { sql: 'DELETE FROM clients WHERE id = ?1', params: [clientId] },
  ];
};

export const effacer = async (db: D1Database, clientId: string, maintenant: number): Promise<BilanEffacement> => {
  const r = await recenser(db, clientId);
  const retires: Retires = { seances: r.seances, inscriptions: r.inscriptions, sante: r.sante, ...(r.agenda.length ? { agenda: r.agenda } : {}) };
  await db.batch([
    ...planEffacement(clientId, retires).map((i) => db.prepare(i.sql).bind(...i.params)),
    db.prepare('INSERT INTO effacements (id, client_id, retires, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind(newId(), clientId, JSON.stringify(retires), maintenant, maintenant),
  ]);
  return { seances: r.seances.length, inscriptions: r.inscriptions.length, sante: r.sante.length, paiements: r.paiements };
};
