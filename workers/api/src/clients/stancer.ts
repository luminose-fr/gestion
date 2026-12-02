/**
 * Le paiement d'une séance par Stancer, par Make (contrat §3.4, §4.1, §8.2 ;
 * SPEC §14.6.6).
 *
 * Stancer reste chez Make (choix de fond du 26/11) : sa clé est dans le
 * trousseau de Make, gestion ne la voit jamais. Gestion décide, Make exécute
 * (règle 9) — deux ordres :
 *
 *   - `paiement.stancer.creer` (objet : la séance) — Make crée le client s'il
 *     n'existe pas, puis le paiement, et rend son identifiant, son adresse, le
 *     client et le montant. Gestion range la tentative (`cree`) ;
 *   - `paiement.stancer.verifier` (objet : la tentative) — Make relit le
 *     paiement chez Stancer et rend son statut BRUT et son montant. C'est
 *     gestion qui en déduit l'état : Make ne choisit rien.
 *
 * La page de paiement attend (`en_preparation`) : les ordres de paiement se
 * remettent TOUT DE SUITE, dans la suite de la requête qui les inscrit ; le
 * passage planifié n'est que le filet — et il relance la vérification d'un
 * paiement resté `cree`, pour le cas où la page n'est jamais revenue.
 *
 * Hors production, l'adresse e-mail transmise à Stancer est celle du
 * détournement : Stancer peut écrire au client, et la recette n'écrit à
 * personne d'autre que Florent.
 */
import {
  paiementStancerCreer, paiementStancerVerifier, type PaiementStancerCreer, type PaiementStancerVerifier,
} from '@luminose/contrat';
import type { Env } from '../env';
import { baseClients } from './base';
import { inscrireOrdre, EN_TETE_SECRET_MAKE } from './ordres';
import { ouvrirAlerte } from './alertes';
import { confirmerPaiement, marquerEchoue, seancePayable, lienDePaiement } from './paiements';
import {
  creerFactureDeSeance, MESSAGE_SEANCE_INTROUVABLE, MESSAGE_SANS_FICHE, MESSAGE_SANS_MONTANT, MESSAGE_NON_FACTURABLE,
  MESSAGE_DEJA_FACTUREE, MESSAGE_FACTURE_EN_COURS,
} from './factures';
import { Refus } from '../refus';
import { MESSAGE_CLE_QONTO_ABSENTE, MESSAGE_BAC_A_SABLE_ABSENT, MESSAGE_CLE_QONTO_REFUSEE } from '../qonto';

/** Les refus connus de la facture, par leur début : leur rang se journalise, jamais leur texte. -1 : un refus de Qonto. */
const REFUS_FACTURE = [
  MESSAGE_SEANCE_INTROUVABLE, MESSAGE_SANS_FICHE, MESSAGE_SANS_MONTANT, MESSAGE_NON_FACTURABLE, MESSAGE_DEJA_FACTUREE,
  MESSAGE_FACTURE_EN_COURS, MESSAGE_CLE_QONTO_ABSENTE, MESSAGE_BAC_A_SABLE_ABSENT, MESSAGE_CLE_QONTO_REFUSEE, 'Qonto refuse la fiche', 'Qonto refuse la facture', 'Qonto n’indique aucun compte',
];

const MINUTE = 60_000;
const DELAI_REMISE_MS = 10_000;
/** Au-delà, on cesse de créer des paiements pour une même séance : Florent regarde. */
export const CREATIONS_MAX = 5;
/** Au plus une vérification par tranche, et un nombre borné par tentative : chaque ordre coûte une opération Make. */
export const INTERVALLE_VERIFICATION_MS = 20_000;
export const VERIFICATIONS_MAX = 12;

const SORTES = ['paiement.stancer.creer', 'paiement.stancer.verifier'] as const;
type Sorte = (typeof SORTES)[number];

/**
 * Les statuts d'un paiement Stancer (`/v2/payment_intents`) que gestion lit
 * comme abouti ou manqué. Tout autre statut — en attente d'une carte, d'une
 * authentification, en cours — est « en cours ».
 */
export const STATUTS_REUSSIS = ['captured', 'authorized', 'to_capture', 'capture_sent'];
export const STATUTS_ECHOUES = ['canceled', 'refused', 'failed', 'expired', 'unpaid'];

const webhookDe = (env: Env, sorte: Sorte) =>
  (sorte === 'paiement.stancer.creer' ? env.MAKE_WEBHOOK_PAIEMENT_STANCER_CREER : env.MAKE_WEBHOOK_PAIEMENT_STANCER_VERIFIER)?.trim();

const ADRESSE_UNIQUE = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/;

// ─── Inscrire ───────────────────────────────────────────────────────────────

/**
 * L'ordre de créer le paiement d'une séance, s'il n'y en a pas déjà un en
 * cours — dans la même instruction, si bien que deux pages ouvertes en même
 * temps n'en inscrivent qu'un (la clé est la même). `n` : le nombre d'ordres
 * de création déjà inscrits pour cette séance.
 */
export const inscrireCreation = (db: D1Database, seanceId: string, n: number, maintenant: number) =>
  inscrireOrdre(db, {
    sorte: 'paiement.stancer.creer', modeleCle: null, objetType: 'seance', objetId: seanceId,
    prevuLe: maintenant, cleUnicite: `stancer.creer:${seanceId}:${n + 1}`,
  }, maintenant, `NOT EXISTS (SELECT 1 FROM ordres WHERE sorte = 'paiement.stancer.creer' AND objet_id = ?5
    AND etat IN ('prevu', 'confie_a_make'))`);

/** L'ordre de relire une tentative chez Stancer ; `n` : les vérifications déjà inscrites pour elle. */
export const inscrireVerification = (db: D1Database, paiementId: string, n: number, maintenant: number) =>
  inscrireOrdre(db, {
    sorte: 'paiement.stancer.verifier', modeleCle: null, objetType: 'paiement', objetId: paiementId,
    prevuLe: maintenant, cleUnicite: `stancer.verifier:${paiementId}:${n + 1}`,
  }, maintenant, `NOT EXISTS (SELECT 1 FROM ordres WHERE sorte = 'paiement.stancer.verifier' AND objet_id = ?5
    AND (etat IN ('prevu', 'confie_a_make') OR created_at > ?8 - ${INTERVALLE_VERIFICATION_MS}))`);

/** Où en sont les ordres d'un objet : combien, et l'un est-il encore en cours ? Une instruction. */
export const ordresDe = (db: D1Database, sorte: Sorte, objetId: string) => db.prepare(`
  SELECT COUNT(*) AS n, COALESCE(SUM(etat IN ('prevu', 'confie_a_make')), 0) AS en_cours, MAX(created_at) AS dernier
  FROM ordres WHERE sorte = ?1 AND objet_id = ?2`).bind(sorte, objetId);

// ─── Remettre ───────────────────────────────────────────────────────────────

type Candidat = { id: string; sorte: Sorte; objet_id: string; etat: 'prevu' | 'confie_a_make'; tentatives: number };

export type BilanStancer = { remis: number; annules: number; enEchec: number };

const clore = (db: D1Database, o: Candidat, etat: 'annule' | 'echec', motif: string, maintenant: number) =>
  db.prepare(`UPDATE ordres SET etat = ?2, motif = ?3, termine_le = ?4, updated_at = ?4 WHERE id = ?1 AND etat = ?5 AND tentatives = ?6`)
    .bind(o.id, etat, motif, maintenant, o.etat, o.tentatives);

const jourLong = (instant: number) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(instant);

/** Ce que Make reçoit pour créer un paiement, composé AU DÉPART depuis la séance du moment ; ou le motif d'annuler. */
const composerCreation = async (env: Env, db: D1Database, o: Candidat): Promise<PaiementStancerCreer | string> => {
  const s = await db.prepare(`
    SELECT s.statut, s.etat_paiement, s.montant_centimes, s.debut, s.identite_recue, s.client_id, s.liens_version,
      c.prenom, c.nom, c.email, c.stancer_customer_id,
      EXISTS (SELECT 1 FROM paiements p WHERE p.seance_id = s.id AND p.statut = 'reussi') AS deja
    FROM seances s LEFT JOIN clients c ON c.id = s.client_id WHERE s.id = ?1`).bind(o.objet_id).first<Record<string, string | number | null>>();
  if (!s) return 'objet_absent';
  if (!seancePayable(s) || Number(s.deja) === 1) return 'deja_reglee';
  let recue: { prenom?: string; nom?: string; email?: string } = {};
  try { recue = JSON.parse(String(s.identite_recue ?? '{}')); } catch { /* sans identité reçue */ }
  const prenom = String(s.prenom ?? recue.prenom ?? '').trim();
  const nom = `${prenom} ${String(s.nom ?? recue.nom ?? '').trim()}`.trim();
  let email = String(s.email ?? recue.email ?? '').trim();
  if (!nom || !email) return 'sans_destinataire';
  // Hors production, Stancer n'écrit qu'à Florent — et le client de test ne se mêle pas aux vrais.
  let stancerId = s.stancer_customer_id ? String(s.stancer_customer_id) : null;
  if (env.ENVIRONNEMENT !== 'production') {
    const detour = env.DETOURNEMENT_EMAIL?.trim() ?? '';
    if (!ADRESSE_UNIQUE.test(detour)) return 'detournement_absent';
    email = detour;
    stancerId = null;
  }
  const page = env.PAGE_PAIEMENT?.trim();
  if (!page || !/^https:\/\//.test(page)) return 'page_absente';
  // Le retour porte le jeton après le « # » : la page le relit sans rien garder dans le
  // navigateur (contrat §3.4). Le jeton n'ouvre que le paiement de cette séance.
  const lien = await lienDePaiement(env, o.objet_id, Number(s.liens_version), Date.now());
  if (!lien) return 'page_absente';
  const retour = new URL(lien);
  retour.searchParams.set('retour', 'stancer');
  // Le scénario insère le nom et la description tels quels dans du JSON : un guillemet
  // double ou une barre oblique inverse y casseraient la requête vers Stancer.
  const sur = (t: string) => t.replace(/["\\]/g, '').replace(/\s+/g, ' ').trim();
  return {
    ordre: o.id,
    type: 'paiement.stancer.creer',
    client: { stancer_id: stancerId, nom: sur(nom).slice(0, 170), email, reference: String(s.client_id ?? o.objet_id).slice(0, 64) },
    montant_centimes: Number(s.montant_centimes),
    devise: 'eur',
    description: sur(`Séance du ${jourLong(Number(s.debut))} — ${nom}`).slice(0, 200),
    commande: o.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 36),
    retour_url: retour.toString(),
  };
};

const composerVerification = async (db: D1Database, o: Candidat): Promise<PaiementStancerVerifier | string> => {
  const p = await db.prepare("SELECT reference, statut FROM paiements WHERE id = ?1 AND prestataire = 'stancer'")
    .bind(o.objet_id).first<{ reference: string; statut: string }>();
  if (!p) return 'objet_absent';
  if (p.statut !== 'cree') return 'deja_tranche';
  return { ordre: o.id, type: 'paiement.stancer.verifier', paiement: p.reference };
};

/**
 * Remettre à Make les ordres de paiement dus : les `prevu`, et les
 * `confie_a_make` non confirmés depuis `ordre_relance_min`, sous
 * `ordre_tentatives_max` — au-delà, un échec. `seulement` : un seul ordre, la
 * remise immédiate. Make n'est appelé qu'après avoir pris l'ordre par une
 * mise à jour conditionnelle : la suite et le passage n'appellent qu'une fois.
 *
 * Requêtes : une lecture, puis deux ou trois par ordre. Sans webhook ou sans
 * secret pour une sorte, ses ordres attendent `prevu`, et rien ne casse.
 */
export const remettreOrdresStancer = async (env: Env, maintenant: number, limite = 5, seulement?: string): Promise<BilanStancer> => {
  const bilan: BilanStancer = { remis: 0, annules: 0, enEchec: 0 };
  const secret = env.MAKE_SECRET?.trim();
  const actives = SORTES.filter((s) => /^https:\/\//.test(webhookDe(env, s) ?? ''));
  if (!secret || !actives.length) return bilan;
  const db = baseClients(env);
  const { results } = await db.prepare(`
    SELECT id, sorte, objet_id, etat, tentatives FROM ordres
    WHERE sorte IN (SELECT value FROM json_each(?3)) AND (?4 IS NULL OR id = ?4) AND (
      (etat = 'prevu' AND prevu_le <= ?1)
      OR (etat = 'confie_a_make' AND confie_le <= ?1 - COALESCE((SELECT valeur FROM reglages WHERE cle = 'ordre_relance_min'), 15) * ${MINUTE})
    )
    ORDER BY prevu_le, id LIMIT ?2`).bind(maintenant, limite, JSON.stringify(actives), seulement ?? null).all();
  const max = Number((await db.prepare("SELECT valeur FROM reglages WHERE cle = 'ordre_tentatives_max'").first<{ valeur: number }>())?.valeur ?? 5);

  for (const o of results as Candidat[]) {
    if (o.etat === 'confie_a_make' && o.tentatives >= max) {
      await db.batch([
        clore(db, o, 'echec', 'sans_confirmation', maintenant),
        ouvrirAlerte(db, { sorte: 'message_echec', objetType: 'ordre', objetId: o.id }, maintenant,
          "EXISTS (SELECT 1 FROM ordres WHERE id = ?4 AND etat = 'echec')"),
      ]);
      bilan.enEchec += 1;
      continue;
    }
    const corps = o.sorte === 'paiement.stancer.creer' ? await composerCreation(env, db, o) : await composerVerification(db, o);
    const schema = o.sorte === 'paiement.stancer.creer' ? paiementStancerCreer : paiementStancerVerifier;
    if (typeof corps === 'string' || !schema.safeParse(corps).success) {
      // Plus rien à payer, ou rien qu'on puisse envoyer : l'ordre ne part pas. Déjà remis, il reste tracé.
      await clore(db, o, o.etat === 'prevu' ? 'annule' : 'echec', typeof corps === 'string' ? corps : 'invalide', maintenant).run();
      if (o.etat === 'prevu') bilan.annules += 1; else bilan.enEchec += 1;
      continue;
    }
    const prise = await db.prepare(`
      UPDATE ordres SET etat = 'confie_a_make', tentatives = tentatives + 1, confie_le = ?2,
        premiere_remise_le = COALESCE(premiere_remise_le, ?2), updated_at = ?2
      WHERE id = ?1 AND etat = ?3 AND tentatives = ?4`).bind(o.id, maintenant, o.etat, o.tentatives).run();
    if (prise.meta.changes !== 1) continue;
    try {
      await fetch(webhookDe(env, o.sorte)!, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [EN_TETE_SECRET_MAKE]: secret },
        body: JSON.stringify(corps),
        signal: AbortSignal.timeout(DELAI_REMISE_MS),
      });
    } catch {
      console.warn('incident: remise_make_echouee');
    }
    bilan.remis += 1;
  }
  return bilan;
};

// ─── Ce que Make a rendu ────────────────────────────────────────────────────

type Resultat = { identifiant_externe?: string; url_paiement?: string; client_externe?: string; statut_externe?: string; montant_centimes?: number };

/**
 * Appliquer ce que Make a rendu pour un ordre de paiement qu'il vient de
 * confirmer `fait`. Sans effet pour un autre ordre. Rejouée, elle n'écrit rien
 * de plus : la tentative a une référence unique, et la confirmation d'un
 * paiement n'a lieu qu'une fois.
 *
 * Rend l'identifiant de la séance payée à l'instant, s'il y en a une — pour
 * sa facture, après la réponse.
 */
export const appliquerResultatStancer = async (env: Env, db: D1Database, ordreId: string, maintenant: number): Promise<{ seancePayee: string | null }> => {
  const o = await db.prepare("SELECT sorte, objet_id, etat, resultat FROM ordres WHERE id = ?1")
    .bind(ordreId).first<{ sorte: string; objet_id: string; etat: string; resultat: string | null }>();
  if (!o || o.etat !== 'fait' || !(SORTES as readonly string[]).includes(o.sorte)) return { seancePayee: null };
  let r: Resultat = {};
  try { r = JSON.parse(o.resultat ?? '{}') as Resultat; } catch { /* rien de lisible */ }
  const test = env.ENVIRONNEMENT !== 'production';

  if (o.sorte === 'paiement.stancer.creer') {
    if (!r.identifiant_externe || !r.url_paiement || r.montant_centimes === undefined) {
      await ouvrirAlerte(db, { sorte: 'paiement_ecart', objetType: 'ordre', objetId: ordreId }, maintenant).run();
      return { seancePayee: null };
    }
    // Le montant créé chez Stancer doit être celui de la séance À CET INSTANT ; sinon la
    // tentative n'est pas rangée — elle ne pourrait jamais être confirmée — et Florent regarde.
    const [tentative] = await db.batch([
      db.prepare(`
        INSERT INTO paiements (id, seance_id, inscription_id, prestataire, reference, montant_centimes, devise, statut, test,
          url_paiement, created_at, updated_at)
        SELECT ?1, s.id, NULL, 'stancer', ?3, ?4, 'EUR', 'cree', ?5, ?6, ?7, ?7
        FROM seances s WHERE s.id = ?2 AND s.montant_centimes = ?4
        ON CONFLICT DO NOTHING`).bind(crypto.randomUUID(), o.objet_id, r.identifiant_externe, r.montant_centimes, test ? 1 : 0, r.url_paiement, maintenant),
      // Le client Stancer se range sur la fiche — en production seulement : en recette,
      // c'est un client de test, au nom du détournement.
      db.prepare(`
        UPDATE clients SET stancer_customer_id = ?2, updated_at = ?3
        WHERE id = (SELECT client_id FROM seances WHERE id = ?1) AND stancer_customer_id IS NULL AND ?4 = 0 AND ?2 IS NOT NULL`)
        .bind(o.objet_id, r.client_externe ?? null, maintenant, test ? 1 : 0),
    ]);
    if (tentative.meta.changes !== 1) {
      const existe = await db.prepare("SELECT 1 AS la FROM paiements WHERE prestataire = 'stancer' AND reference = ?1").bind(r.identifiant_externe).first();
      if (!existe) await ouvrirAlerte(db, { sorte: 'paiement_ecart', objetType: 'seance', objetId: o.objet_id }, maintenant).run();
    }
    return { seancePayee: null };
  }

  // Une vérification : le statut brut, lu par gestion.
  const p = await db.prepare("SELECT id, reference, seance_id FROM paiements WHERE id = ?1 AND prestataire = 'stancer'")
    .bind(o.objet_id).first<{ id: string; reference: string; seance_id: string | null }>();
  if (!p) return { seancePayee: null };
  await db.prepare('UPDATE paiements SET verifie_le = ?2, updated_at = ?2 WHERE id = ?1').bind(p.id, maintenant).run();
  const statut = (r.statut_externe ?? '').toLowerCase();
  if (STATUTS_REUSSIS.includes(statut) && r.montant_centimes !== undefined) {
    const issue = await confirmerPaiement(db, {
      prestataire: 'stancer', reference: p.reference, montantCentimes: r.montant_centimes, devise: 'EUR', test,
    }, maintenant);
    return { seancePayee: issue === 'confirme' ? p.seance_id : null };
  }
  if (STATUTS_ECHOUES.includes(statut)) await marquerEchoue(db, 'stancer', p.reference, maintenant).run();
  return { seancePayee: null };
};

/** Le code d'un échec de facture : jamais le texte, qui peut reprendre ce que Qonto a reçu. */
const codeDeFacture = (e: unknown) => e instanceof Refus ? `refus_${REFUS_FACTURE.findIndex((m) => e.message.startsWith(m))}`
  : e instanceof Error && /^qonto_[a-z_0-9]+$/.test(e.message) ? e.message : 'panne';

/**
 * La facture brouillon d'une séance payée en ligne, comme Make la faisait
 * quand Stancer confirmait un paiement.
 *
 * **Une séance payée à l'avance se facture une fois passée, à sa date**
 * (choix de Florent du 02/12/2026, « Après la séance ») : Qonto refuse une
 * prestation datée dans le futur. Le paiement, lui, est enregistré tout de
 * suite ; la facture attend dans un ordre `facture.qonto.creer` (objet : la
 * séance), échu à la fin de la séance, que le passage planifié traite
 * (`facturerLesSeancesPassees`). Une séance déjà passée se facture aussitôt.
 *
 * Au mieux : sans clé Qonto, ou si Qonto refuse, rien ne casse — le bouton de
 * la séance reste là.
 */
export const facturerApresPaiement = async (env: Env, db: D1Database, seanceId: string) => {
  const maintenant = Date.now();
  const s = await db.prepare('SELECT debut, duree_min FROM seances WHERE id = ?1').bind(seanceId).first<{ debut: number; duree_min: number }>();
  if (!s) return;
  const fin = Number(s.debut) + Number(s.duree_min) * 60_000;
  if (fin > maintenant) {
    await inscrireOrdre(db, {
      sorte: 'facture.qonto.creer', modeleCle: null, objetType: 'seance', objetId: seanceId,
      prevuLe: fin, cleUnicite: `facture:seance:${seanceId}`,
    }, maintenant).run();
    return;
  }
  try {
    await creerFactureDeSeance(env, db, seanceId, maintenant);
  } catch (e) {
    console.warn(`incident: facture_apres_paiement ${codeDeFacture(e)}`);
  }
};

/**
 * Le passage planifié : les factures de séances payées à l'avance, une fois la
 * séance passée. Deux par passage — un appel à Qonto en coûte trois. Faite, ou
 * déjà faite (le bouton de Florent a pu passer avant) : l'ordre est `fait`. Un
 * refus de Qonto ne se représente pas : `echec`, avec son code, et l'alerte
 * d'un message en échec — Florent la crée à la main. Une panne se représente
 * au passage suivant, cinq fois au plus.
 */
export const facturerLesSeancesPassees = async (env: Env, maintenant: number, limite = 2): Promise<number> => {
  const db = baseClients(env);
  const { results } = await db.prepare(`
    SELECT id, objet_id, tentatives FROM ordres
    WHERE sorte = 'facture.qonto.creer' AND objet_type = 'seance' AND etat = 'prevu' AND prevu_le <= ?1
    ORDER BY prevu_le LIMIT ?2`).bind(maintenant, limite).all();
  let faites = 0;
  for (const o of results as { id: string; objet_id: string; tentatives: number }[]) {
    const prise = await db.prepare(`UPDATE ordres SET tentatives = tentatives + 1, confie_le = ?2, updated_at = ?2
      WHERE id = ?1 AND etat = 'prevu' AND tentatives = ?3`).bind(o.id, maintenant, o.tentatives).run();
    if (prise.meta.changes !== 1) continue;
    const clore = (etat: 'fait' | 'echec', motif: string | null, resultat: string | null) => db.prepare(`
      UPDATE ordres SET etat = ?2, motif = ?3, resultat = ?4, termine_le = ?5, updated_at = ?5 WHERE id = ?1 AND etat = 'prevu'`)
      .bind(o.id, etat, motif, resultat, maintenant);
    try {
      const f = await creerFactureDeSeance(env, db, o.objet_id, maintenant);
      await clore('fait', null, JSON.stringify({ identifiant_externe: f.id })).run();
      faites += 1;
    } catch (e) {
      const code = codeDeFacture(e);
      if (e instanceof Refus && e.message.startsWith(MESSAGE_DEJA_FACTUREE)) { await clore('fait', 'deja_facturee', null).run(); continue; }
      console.warn(`incident: facture_apres_seance ${code}`);
      if (e instanceof Refus || o.tentatives + 1 >= 5) {
        await db.batch([
          clore('echec', code.slice(0, 64), null),
          ouvrirAlerte(db, { sorte: 'message_echec', objetType: 'ordre', objetId: o.id }, maintenant,
            "EXISTS (SELECT 1 FROM ordres WHERE id = ?4 AND etat = 'echec')"),
        ]);
      }
    }
  }
  return faites;
};

// ─── Le filet ───────────────────────────────────────────────────────────────

/**
 * Le passage planifié : une tentative restée `cree` depuis plus de dix
 * minutes, de moins de sept jours, que personne n'a fait vérifier depuis une
 * demi-heure, est relue chez Stancer. La page de retour fait la même chose ;
 * ceci couvre la personne qui a payé puis fermé l'onglet. Trois par passage.
 */
export const relancerLesVerifications = async (env: Env, maintenant: number, limite = 3): Promise<number> => {
  if (!/^https:\/\//.test(env.MAKE_WEBHOOK_PAIEMENT_STANCER_VERIFIER?.trim() ?? '')) return 0;
  const db = baseClients(env);
  const { results } = await db.prepare(`
    SELECT p.id, (SELECT COUNT(*) FROM ordres o WHERE o.sorte = 'paiement.stancer.verifier' AND o.objet_id = p.id) AS n
    FROM paiements p
    WHERE p.prestataire = 'stancer' AND p.statut = 'cree'
      AND p.created_at < ?1 - ${10 * MINUTE} AND p.created_at > ?1 - ${7 * 24 * 60 * MINUTE}
      AND (p.verifie_le IS NULL OR p.verifie_le < ?1 - ${30 * MINUTE})
      AND NOT EXISTS (SELECT 1 FROM ordres o WHERE o.sorte = 'paiement.stancer.verifier' AND o.objet_id = p.id
        AND (o.etat IN ('prevu', 'confie_a_make') OR o.created_at > ?1 - ${30 * MINUTE}))
    ORDER BY p.created_at LIMIT ?2`).bind(maintenant, limite).all();
  let n = 0;
  for (const p of results as { id: string; n: number }[]) {
    n += (await inscrireVerification(db, p.id, Number(p.n), maintenant).run()).meta.changes ?? 0;
  }
  return n;
};
