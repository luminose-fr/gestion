/**
 * Le paiement en ligne, ce que Stripe et Stancer partagent (SPEC §14.6.6) :
 * le lien de paiement d'une séance, et la confirmation d'un paiement.
 *
 * **Un paiement confirmé** (§14.4, règle 6) est le passage d'une tentative
 * attendue de `cree` à `reussi` — jamais une insertion — et il n'a lieu que
 * si le prestataire, la référence, le montant, la devise et l'environnement
 * (réel ou test) sont ceux de la tentative. La seconde annonce n'écrit rien.
 * Tout ce qui en dépend — la séance payée, l'inscription payée, la
 * confirmation à la personne, la facture, l'alerte de Florent — part dans le
 * même lot, sous la condition que CE passage-là vient d'avoir lieu.
 *
 * **Un paiement arrivé après que la place a été rendue** est enregistré et
 * signalé (`paiement_tardif`) ; il ne reprend pas la place.
 */
import type { Env } from '../env';
import { signerJeton, secretDesPortes } from './jetons';
import { inscrireOrdre } from './ordres';
import { ouvrirAlerte } from './alertes';
import { inscrireMessageInscription } from './messages-inscriptions';
import { inscrireAlertePaiement, avancerAlerteDuGeste } from './notifications';

/**
 * L'ordre de la facture brouillon d'un stage (Florent, 02/12/2026) : un par
 * inscription, quel que soit le nombre de paiements. Le passage planifié ne
 * le traite qu'une fois le stage terminé (`facturerApresLesStages`), du
 * montant payé à ce moment-là.
 */
export const ordreFactureInscription = (db: D1Database, inscriptionId: string, maintenant: number, condition = '1') =>
  inscrireOrdre(db, {
    sorte: 'facture.qonto.creer', modeleCle: null, objetType: 'inscription', objetId: inscriptionId,
    prevuLe: maintenant, cleUnicite: `facture:inscription:${inscriptionId}`,
  }, maintenant, condition);

const JOUR = 24 * 3_600_000;
/** Un lien de paiement vaut deux mois : il se recalcule à chaque message qui le porte. */
export const DUREE_LIEN_PAIEMENT_MS = 60 * JOUR;
/**
 * Le délai de grâce d'un paiement par carte commencé : le temps que Stancer
 * l'annonce, avant que la personne reçoive l'e-mail d'un paiement non abouti.
 */
export const GRACE_RETENUE_MS = 10 * 60_000;

/** Une séance attend-elle un paiement ? Ni annulée, ni réglée, ni offerte, et un montant. */
export const seancePayable = (s: { statut?: unknown; etat_paiement?: unknown; montant_centimes?: unknown }) =>
  s.statut !== 'annulee' && (s.etat_paiement === 'a_payer' || s.etat_paiement === 'attente_especes') && Number(s.montant_centimes) > 0;

/**
 * Le lien de paiement d'une séance : `<PAGE_PAIEMENT>#paiement=<jeton>`, ou
 * `null` si cet environnement n'en fabrique pas (page ou secret absents). Le
 * jeton n'ouvre que le paiement de cette séance, à cette version des liens.
 */
export const lienDePaiement = async (
  env: Pick<Env, 'PAGE_PAIEMENT' | 'PORTES_SECRET'>, seanceId: string, liensVersion: number, maintenant: number,
): Promise<string | null> => {
  const page = env.PAGE_PAIEMENT?.trim();
  if (!page || !/^https?:\/\//.test(page) || !secretDesPortes(env)) return null;
  const jeton = await signerJeton(env, { usage: 'paiement', objet: seanceId, echeance: maintenant + DUREE_LIEN_PAIEMENT_MS, version: liensVersion });
  return `${page.replace(/#.*$/, '')}#paiement=${jeton}`;
};

/**
 * Le lien de paiement d'une inscription à un stage (03/12/2026) :
 * `<PAGE_INSCRIPTION>#paiement=<jeton>`, ou `null` si cet environnement n'en
 * fabrique pas. Le jeton (usage `paiement_inscription`) n'ouvre que le
 * paiement de cette inscription, à cette version de ses liens ; il vaut deux
 * mois, et pas au-delà du début du stage.
 */
export const lienDePaiementInscription = async (
  env: Pick<Env, 'PAGE_INSCRIPTION' | 'PORTES_SECRET'>, inscriptionId: string, liensVersion: number, debut: number, maintenant: number,
): Promise<string | null> => {
  const page = env.PAGE_INSCRIPTION?.trim();
  if (!page || !/^https?:\/\//.test(page) || !secretDesPortes(env)) return null;
  const echeance = Math.min(maintenant + DUREE_LIEN_PAIEMENT_MS, debut);
  if (echeance <= maintenant) return null;
  const jeton = await signerJeton(env, { usage: 'paiement_inscription', objet: inscriptionId, echeance, version: liensVersion });
  return `${page.replace(/#.*$/, '')}#paiement=${jeton}`;
};

/** Ce qu'un prestataire annonce d'un paiement abouti. */
export type Annonce = {
  prestataire: 'stripe' | 'stancer';
  reference: string;
  montantCentimes: number;
  /** En capitales : `EUR`. */
  devise: string;
  test: boolean;
};

export type IssueConfirmation = 'confirme' | 'deja' | 'ecart' | 'inconnu';

type Tentative = { id: string; seance_id: string | null; inscription_id: string | null; statut: string };

/**
 * Confirmer un paiement abouti. Requêtes : une lecture, un lot ; une de plus
 * pour l'alerte d'un écart.
 *
 * - `confirme` : le passage a eu lieu, et ce qui en dépend avec lui ;
 * - `deja` : il avait déjà eu lieu — rien n'est écrit ;
 * - `ecart` : la tentative existe mais l'annonce n'est pas la sienne (montant,
 *   devise, environnement) — rien n'est payé, Florent regarde ;
 * - `inconnu` : aucune tentative de cette référence — rien n'est écrit.
 */
export const confirmerPaiement = async (db: D1Database, a: Annonce, maintenant: number): Promise<IssueConfirmation> => {
  const t = await db.prepare('SELECT id, seance_id, inscription_id, statut FROM paiements WHERE prestataire = ?1 AND reference = ?2')
    .bind(a.prestataire, a.reference).first<Tentative>();
  if (!t) return 'inconnu';
  if (t.statut === 'reussi') return 'deja';
  // Un remboursement ne se défait pas par une relecture : Florent seul y revient.
  if (t.statut === 'rembourse') return 'ecart';
  const recu = Math.trunc(a.montantCentimes);

  // La condition qui lie chaque écriture au passage de CETTE tentative, à CET instant.
  // L'identifiant est le nôtre (un UUID tiré par gestion) : il s'écrit tel quel.
  const passe = `EXISTS (SELECT 1 FROM paiements WHERE id = '${t.id}' AND statut = 'reussi' AND reussi_le = ${Math.trunc(maintenant)})`;
  const instructions: D1PreparedStatement[] = [
    db.prepare(`
      UPDATE paiements SET statut = 'reussi', reussi_le = ?2, updated_at = ?2
      WHERE id = ?1 AND statut IN ('cree', 'echoue') AND montant_centimes = ?3 AND devise = ?4 AND test = ?5`)
      .bind(t.id, maintenant, a.montantCentimes, a.devise.toUpperCase(), a.test ? 1 : 0),
  ];
  if (t.seance_id) {
    // Une séance que Florent a entre-temps offerte ou annulée garde son état : le
    // paiement est là, la console le montre, Florent tranche.
    // Le montant reçu doit être celui que la séance demande AUJOURD'HUI : une tentative créée
    // avant que Florent change le prix reste payable chez Stancer, et ne solde pas la séance.
    instructions.push(db.prepare(`
      UPDATE seances SET etat_paiement = 'payee', updated_at = ?2
      WHERE id = ?1 AND etat_paiement IN ('a_payer', 'attente_especes') AND montant_centimes = ?3 AND ${passe}`)
      .bind(t.seance_id, maintenant, recu));
    // Par carte, depuis le site (16/12/2026) : la confirmation attendait de savoir si le
    // paiement aboutirait. Il a abouti : elle part au passage suivant, et le dit.
    instructions.push(db.prepare(`
      UPDATE ordres SET prevu_le = ?2, updated_at = ?2
      WHERE objet_type = 'seance' AND objet_id = ?1 AND sorte = 'message.email' AND modele_cle = 'seance_confirmation'
        AND etat = 'prevu' AND prevu_le > ?2 AND ${passe}`).bind(t.seance_id, maintenant));
  }
  if (t.inscription_id) {
    instructions.push(
      // Une retenue ne s'échoit plus (03/12/2026) : tant que Florent ne l'a pas
      // désinscrite, l'inscription retenue passe payée.
      // Au montant qu'elle demande aujourd'hui, comme une séance.
      db.prepare(`
        UPDATE inscriptions SET statut = 'payee', updated_at = ?2
        WHERE id = ?1 AND statut = 'retenue' AND ${passe}
          AND COALESCE(montant_centimes, (SELECT e.prix_centimes FROM evenements e WHERE e.id = inscriptions.evenement_id), 0) = ?3`)
        .bind(t.inscription_id, maintenant, recu),
      inscrireMessageInscription(db, 'inscription_confirmation', t.inscription_id, maintenant,
        `${passe} AND EXISTS (SELECT 1 FROM inscriptions WHERE id = ?5 AND statut IN ('payee', 'confirmee'))`),
      ouvrirAlerte(db, { sorte: 'paiement_tardif', objetType: 'paiement', objetId: t.id }, maintenant,
        `${passe} AND NOT EXISTS (SELECT 1 FROM inscriptions WHERE id = '${t.inscription_id}' AND statut IN ('retenue', 'payee', 'confirmee'))`),
      // La facture brouillon du stage, une fois le stage passé (passage planifié, §14.6.6).
      ordreFactureInscription(db, t.inscription_id, maintenant, passe),
    );
  }
  // Un geste, une alerte (16/12/2026) : l'alerte de la réservation ou de l'inscription qui
  // attendait ce paiement part maintenant, et le dit ; le paiement n'a alors pas la sienne.
  instructions.push(avancerAlerteDuGeste(db, t.id, maintenant, passe));
  instructions.push(inscrireAlertePaiement(db, t.id, maintenant, passe));
  // L'argent est reçu, mais il ne solde pas ce qu'il devait solder (revue du 19/12/2026) :
  // le montant a changé depuis la création du paiement, ou un autre paiement l'avait déjà
  // réglé (deux pages de paiement payées). Le paiement reste enregistré ; Florent regarde.
  const objet = t.seance_id
    ? `EXISTS (SELECT 1 FROM seances WHERE id = '${t.seance_id}' AND etat_paiement IN ('a_payer', 'attente_especes'))
       OR EXISTS (SELECT 1 FROM paiements q WHERE q.seance_id = '${t.seance_id}' AND q.id <> '${t.id}' AND q.statut = 'reussi')`
    : t.inscription_id
      ? `EXISTS (SELECT 1 FROM inscriptions WHERE id = '${t.inscription_id}' AND statut = 'retenue')
       OR EXISTS (SELECT 1 FROM paiements q WHERE q.inscription_id = '${t.inscription_id}' AND q.id <> '${t.id}' AND q.statut = 'reussi')`
      : '0';
  instructions.push(ouvrirAlerte(db, { sorte: 'paiement_ecart', objetType: 'paiement', objetId: t.id }, maintenant, `${passe} AND (${objet})`));

  const [passage] = await db.batch(instructions);
  if (passage.meta.changes === 1) return 'confirme';
  const apres = await db.prepare('SELECT statut FROM paiements WHERE id = ?1').bind(t.id).first<{ statut: string }>();
  if (apres?.statut === 'reussi') return 'deja';
  await ouvrirAlerte(db, { sorte: 'paiement_ecart', objetType: 'paiement', objetId: t.id }, maintenant).run();
  return 'ecart';
};

/**
 * Une tentative manquée : `cree` → `echoue`. Une tentative réussie ne recule jamais ; une
 * tentative manquée peut encore aboutir (`confirmerPaiement`), si Stancer la dit payée ensuite.
 */
export const marquerEchoue = (db: D1Database, prestataire: 'stripe' | 'stancer', reference: string, maintenant: number) =>
  db.prepare(`UPDATE paiements SET statut = 'echoue', updated_at = ?3 WHERE prestataire = ?1 AND reference = ?2 AND statut = 'cree'`)
    .bind(prestataire, reference, maintenant);
