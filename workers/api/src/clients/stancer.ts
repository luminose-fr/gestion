/**
 * Le paiement par Stancer, en direct (SPEC §14.6.6, v3.11 — 02/12/2026) : une
 * séance par le lien reçu, une inscription à un stage.
 *
 * Jusqu'au 02/12, un scénario d'automatisation créait et relisait les paiements de Stancer (ordres
 * `paiement.stancer.*`). Gestion parle désormais à Stancer lui-même, comme il
 * le faisait avec Stripe : la page n'attend plus qu'un scénario se réveille,
 * et la clé vit dans Réglages → Connexions (sens unique, §5.5).
 *
 *   - `preparerPaiement` — créer le paiement chez Stancer et ranger la
 *     tentative (`cree`, avec son adresse de paiement) ;
 *   - `verifierPaiement` — relire la tentative chez Stancer ; gestion lit le
 *     statut et décide (`confirmerPaiement`, `marquerEchoue`) ;
 *   - `relancerLesVerifications` — le passage planifié relit les tentatives
 *     restées en attente : la personne a pu payer puis fermer l'onglet.
 *
 * Hors production, l'adresse e-mail transmise à Stancer est celle du
 * détournement : Stancer peut écrire au client, et la recette n'écrit à
 * personne d'autre que Florent. Le client de test ne se range pas sur la fiche.
 */
import type { Env } from '../env';
import { baseClients } from './base';
import { inscrireOrdre } from './ordres';
import { ouvrirAlerte } from './alertes';
import { confirmerPaiement, marquerEchoue } from './paiements';
import {
  creerFactureDeSeance, creerFactureDInscription, MESSAGE_SEANCE_INTROUVABLE, MESSAGE_SANS_FICHE, MESSAGE_SANS_MONTANT, MESSAGE_NON_FACTURABLE,
  MESSAGE_DEJA_FACTUREE, MESSAGE_FACTURE_EN_COURS, MESSAGE_DEJA_FACTUREE_STAGE, MESSAGE_FACTURE_EN_COURS_STAGE,
  MESSAGE_INSCRIPTION_INTROUVABLE, MESSAGE_INSCRIPTION_SANS_FICHE, MESSAGE_INSCRIPTION_ANNULEE, MESSAGE_INSCRIPTION_NON_PAYEE,
  MESSAGE_COMMANDE_INTROUVABLE, MESSAGE_COMMANDE_NON_PAYEE, MESSAGE_DEJA_FACTUREE_COMMANDE,
} from './factures';
import { Refus } from '../refus';
import { creerFactureDeCommande } from './oracle';
import { MESSAGE_CLE_QONTO_ABSENTE, MESSAGE_BAC_A_SABLE_ABSENT, MESSAGE_CLE_QONTO_REFUSEE } from '../qonto';
import { resolveApiKey } from '../keys';
import {
  connexionStancer, creerClientStancer, creerPaiementStancer, lirePaiementStancer, etatDuStatut, StancerRefuse, type ConnexionStancer,
} from '../stancer-api';
import { EMAIL_CLIENT_MAX, LIBELLE_MAX, identifiantStancer, nomClientStancer, raccourcir } from '../stancer-libelle';
import { inscrireAlertePaiementRefuse, inscrireAlerteEchec, notifierApresPaiement } from './notifications';

/** Les refus connus de la facture, par leur début : leur rang se journalise, jamais leur texte. -1 : un refus de Qonto. */
const REFUS_FACTURE = [
  MESSAGE_SEANCE_INTROUVABLE, MESSAGE_SANS_FICHE, MESSAGE_SANS_MONTANT, MESSAGE_NON_FACTURABLE, MESSAGE_DEJA_FACTUREE,
  MESSAGE_FACTURE_EN_COURS, MESSAGE_CLE_QONTO_ABSENTE, MESSAGE_BAC_A_SABLE_ABSENT, MESSAGE_CLE_QONTO_REFUSEE, 'Qonto refuse la fiche', 'Qonto refuse la facture', 'Qonto n’indique aucun compte',
  // Ceux d'un stage, à la suite : les codes déjà vus gardent leur rang.
  MESSAGE_INSCRIPTION_INTROUVABLE, MESSAGE_INSCRIPTION_SANS_FICHE, MESSAGE_INSCRIPTION_ANNULEE, MESSAGE_INSCRIPTION_NON_PAYEE,
  MESSAGE_DEJA_FACTUREE_STAGE, MESSAGE_FACTURE_EN_COURS_STAGE,
  // Ceux de l'Oracle (lot 7).
  MESSAGE_COMMANDE_INTROUVABLE, MESSAGE_COMMANDE_NON_PAYEE, MESSAGE_DEJA_FACTUREE_COMMANDE,
];

const MINUTE = 60_000;
/**
 * Une tentative lue « manquée » se relit encore tant d'heures (revue du 19/12/2026) : si
 * Stancer laisse réessayer une autre carte sur la même page, le paiement finit par aboutir,
 * et rien d'autre ne le verrait.
 */
export const RELECTURE_ECHOUE_H = 24;
const ADRESSE_UNIQUE = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/;

/** La connexion à Stancer de cet environnement. Sans clé, une panne pour la page — qui affiche le téléphone. */
export const stancerDe = async (env: Env): Promise<ConnexionStancer> => connexionStancer(env, await resolveApiKey(env, 'stancer'));

/** Ce qu'il faut pour créer un paiement : la personne, le montant, le libellé, la commande, le retour. */
export type APayer = {
  seanceId: string | null;
  inscriptionId: string | null;
  clientId: string | null;
  stancerClientId: string | null;
  nom: string;
  email: string;
  montantCentimes: number;
  description: string;
  commande: string;
  retour: string;
  /** Une tentative de plus pour le même objet et le même montant : une autre clé d'idempotence. */
  essai: number;
};

/**
 * Créer le paiement chez Stancer, et ranger la tentative. Le client Stancer :
 * celui de la fiche s'il est connu (production), sinon un nouveau — rangé sur
 * la fiche en production seulement. La clé d'idempotence porte l'objet, le
 * montant et l'essai : deux pages ouvertes en même temps obtiennent le même
 * paiement, et la tentative, de référence unique, ne s'écrit qu'une fois.
 */
export const preparerPaiement = async (env: Env, db: D1Database, p: APayer, maintenant: number): Promise<{ id: string; url: string }> => {
  const cx = await stancerDe(env);
  let email = p.email;
  let client = p.stancerClientId;
  if (cx.test) {
    const detour = env.DETOURNEMENT_EMAIL?.trim() ?? '';
    if (!ADRESSE_UNIQUE.test(detour)) throw new Error('incident: detournement_absent');
    email = detour;
    client = null;
  }
  const objet = p.seanceId ? `seance:${p.seanceId}` : `inscription:${p.inscriptionId}`;
  let pi: Awaited<ReturnType<typeof creerPaiementStancer>>;
  try {
    // Une adresse que Stancer refuserait (plus de 64 caractères) : le même chemin qu'un refus.
    if (email.length > EMAIL_CLIENT_MAX) throw new StancerRefuse('client', 422);
    if (!client) {
      // `external_id` : un identifiant nu, 36 caractères au plus — au-delà, Stancer refuse (422,
      // vu en recette le 02/12/2026 avec « inscription:<uuid> »).
      const reference = (p.clientId ?? p.seanceId ?? p.inscriptionId ?? '').slice(0, 36);
      client = await creerClientStancer(cx, { nom: nomClientStancer(p.nom), email, reference });
    }
    pi = await creerPaiementStancer(cx, {
      // Le libellé arrive composé par `libelleDePaiement` ; la borne se garantit encore ici.
      montantCentimes: p.montantCentimes, description: raccourcir(p.description, LIBELLE_MAX), commande: identifiantStancer(p.commande),
      retour: p.retour, client, idempotence: `${objet}:${p.montantCentimes}:${p.essai}`,
    });
  } catch (e) {
    if (e instanceof StancerRefuse) await signalerPaiementRefuse(db, p, maintenant);
    throw e;
  }
  await db.batch([
    db.prepare(`
      INSERT INTO paiements (id, seance_id, inscription_id, prestataire, reference, montant_centimes, devise, statut, test,
        url_paiement, created_at, updated_at)
      VALUES (?1, ?2, ?3, 'stancer', ?4, ?5, 'EUR', 'cree', ?6, ?7, ?8, ?8)
      ON CONFLICT DO NOTHING`).bind(crypto.randomUUID(), p.seanceId, p.inscriptionId, pi.id, pi.montant, cx.test ? 1 : 0, pi.url, maintenant),
    // Le client Stancer se range sur la fiche — en production seulement.
    ...(!cx.test && p.clientId && client !== p.stancerClientId
      ? [db.prepare('UPDATE clients SET stancer_customer_id = ?2, updated_at = ?3 WHERE id = ?1 AND stancer_customer_id IS NULL')
        .bind(p.clientId, client, maintenant)]
      : []),
  ]);
  return { id: pi.id, url: pi.url! };
};

/**
 * Stancer a refusé une donnée (13/12/2026) : Florent est alerté — une
 * notification, et pour une inscription l'alerte « à contacter » de la
 * console. La page, elle, reçoit `ferme` de l'appelant : réessayer n'y
 * changerait rien.
 */
const signalerPaiementRefuse = async (db: D1Database, p: APayer, maintenant: number) => {
  const objetType = p.seanceId ? 'seance' : 'inscription';
  const objetId = (p.seanceId ?? p.inscriptionId)!;
  await db.batch([
    inscrireAlertePaiementRefuse(db, objetType, objetId, maintenant),
    ...(p.inscriptionId ? [ouvrirAlerte(db, { sorte: 'a_contacter', objetType: 'inscription', objetId: p.inscriptionId }, maintenant)] : []),
  ]);
};

/**
 * Relire une tentative chez Stancer et en tirer l'état. Abouti : la
 * confirmation du §14.4 (prestataire, référence, montant, devise,
 * environnement) ; manqué : `echoue` ; sinon rien. Rend l'état lu, et la
 * séance payée à l'instant s'il y en a une — pour sa facture.
 */
export const verifierPaiement = async (
  env: Env, db: D1Database, t: { id: string; reference: string; seance_id: string | null }, maintenant: number,
): Promise<{ etat: 'reussi' | 'echoue' | 'en_cours'; seancePayee: string | null }> => {
  const cx = await stancerDe(env);
  const pi = await lirePaiementStancer(cx, t.reference);
  await db.prepare('UPDATE paiements SET verifie_le = ?2, updated_at = ?2 WHERE id = ?1').bind(t.id, maintenant).run();
  const etat = etatDuStatut(pi.statut);
  if (etat === 'reussi') {
    const issue = await confirmerPaiement(db, {
      prestataire: 'stancer', reference: pi.id, montantCentimes: pi.montant, devise: pi.devise, test: cx.test,
    }, maintenant);
    // L'alerte du geste qui attendait ce paiement, tout de suite (16/12/2026) ; le passage la reprend sinon.
    if (issue === 'confirme') {
      try { await notifierApresPaiement(env, t.id, maintenant); } catch { console.error('incident: notification_paiement'); }
    }
    // Un écart (montant, devise, environnement) n'est pas un paiement : Florent regarde.
    // Reçu mais sans solder la séance (son prix a changé) : pas de facture automatique.
    const soldee = issue === 'confirme' && t.seance_id
      ? (await db.prepare("SELECT 1 AS un FROM seances WHERE id = ?1 AND etat_paiement = 'payee'").bind(t.seance_id).first()) !== null
      : false;
    return { etat: issue === 'confirme' || issue === 'deja' ? 'reussi' : 'en_cours', seancePayee: soldee ? t.seance_id : null };
  }
  if (etat === 'echoue') await marquerEchoue(db, 'stancer', pi.id, maintenant).run();
  return { etat, seancePayee: null };
};

// ─── La facture ─────────────────────────────────────────────────────────────

/** Le code d'un échec de facture : jamais le texte, qui peut reprendre ce que Qonto a reçu. */
const codeDeFacture = (e: unknown) => e instanceof Refus ? `refus_${REFUS_FACTURE.findIndex((m) => e.message.startsWith(m))}`
  : e instanceof Error && /^qonto_[a-z_0-9]+$/.test(e.message) ? e.message : 'panne';

/**
 * La facture brouillon d'une séance payée en ligne, comme l'ancien scénario la faisait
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
  const s = await db.prepare('SELECT debut, duree_min, statut FROM seances WHERE id = ?1').bind(seanceId).first<{ debut: number; duree_min: number; statut: string }>();
  if (!s || s.statut === 'annulee') return;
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
 * séance passée, et celles des stages, une fois le stage terminé — le montant
 * est celui payé à ce moment-là. Deux par passage — un appel à Qonto en coûte trois. Faite, ou
 * déjà faite (le bouton de Florent a pu passer avant) : l'ordre est `fait`. Un
 * refus de Qonto ne se représente pas : `echec`, avec son code, et l'alerte
 * d'un message en échec — Florent la crée à la main. Une panne se représente
 * au passage suivant, cinq fois au plus.
 */
export const facturerLesSeancesPassees = async (env: Env, maintenant: number, limite = 2): Promise<number> => {
  const db = baseClients(env);
  const { results } = await db.prepare(`
    SELECT id, objet_type, objet_id, tentatives FROM ordres
    WHERE sorte = 'facture.qonto.creer' AND etat = 'prevu' AND prevu_le <= ?1
      AND (objet_type IN ('seance', 'commande_oracle') OR (objet_type = 'inscription' AND EXISTS (
        SELECT 1 FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id
        WHERE i.id = ordres.objet_id AND COALESCE(e.fin, e.debut) <= ?1)))
    ORDER BY prevu_le LIMIT ?2`).bind(maintenant, limite).all();
  let faites = 0;
  for (const o of results as { id: string; objet_type: 'seance' | 'inscription' | 'commande_oracle'; objet_id: string; tentatives: number }[]) {
    const prise = await db.prepare(`UPDATE ordres SET tentatives = tentatives + 1, confie_le = ?2, updated_at = ?2
      WHERE id = ?1 AND etat = 'prevu' AND tentatives = ?3`).bind(o.id, maintenant, o.tentatives).run();
    if (prise.meta.changes !== 1) continue;
    // Payée puis annulée : pas de facture d'office, comme pour un stage (Florent, 15/12/2026 : il
    // gère lui-même). Regardé ici et non à l'annulation : une séance rétablie garde son ordre. Le
    // bouton de la séance, lui, facture toujours — une annulation tardive reste due.
    if (o.objet_type === 'seance') {
      const annulee = await db.prepare(`UPDATE ordres SET etat = 'annule', motif = 'seance_annulee', termine_le = ?2, updated_at = ?2
        WHERE id = ?1 AND etat = 'prevu' AND EXISTS (SELECT 1 FROM seances s WHERE s.id = ordres.objet_id AND s.statut = 'annulee')`)
        .bind(o.id, maintenant).run();
      if (annulee.meta.changes === 1) continue;
    }
    const clore = (etat: 'fait' | 'echec', motif: string | null, resultat: string | null) => db.prepare(`
      UPDATE ordres SET etat = ?2, motif = ?3, resultat = ?4, termine_le = ?5, updated_at = ?5 WHERE id = ?1 AND etat = 'prevu'`)
      .bind(o.id, etat, motif, resultat, maintenant);
    try {
      const f = o.objet_type === 'inscription' ? await creerFactureDInscription(env, db, o.objet_id, maintenant)
        : o.objet_type === 'commande_oracle' ? await creerFactureDeCommande(env, db, o.objet_id, maintenant)
          : await creerFactureDeSeance(env, db, o.objet_id, maintenant);
      await clore('fait', null, JSON.stringify({ identifiant_externe: f.id })).run();
      faites += 1;
    } catch (e) {
      const code = codeDeFacture(e);
      if (e instanceof Refus && (e.message.startsWith(MESSAGE_DEJA_FACTUREE) || e.message === MESSAGE_DEJA_FACTUREE_STAGE || e.message === MESSAGE_DEJA_FACTUREE_COMMANDE)) { await clore('fait', 'deja_facturee', null).run(); continue; }
      // Une inscription annulée entre-temps : pas de facture, et pas d'alerte (Florent, 15/12/2026 :
      // il gère lui-même). L'annulation retire déjà l'ordre ; ceci couvre celui qu'elle n'a pas vu.
      if (e instanceof Refus && e.message === MESSAGE_INSCRIPTION_ANNULEE) {
        await db.prepare(`UPDATE ordres SET etat = 'annule', motif = 'inscription_annulee', termine_le = ?2, updated_at = ?2
          WHERE id = ?1 AND etat = 'prevu'`).bind(o.id, maintenant).run();
        continue;
      }
      console.warn(`incident: facture_apres_seance ${code}`);
      if (e instanceof Refus || o.tentatives + 1 >= 5) {
        // Lot 4 du 13/12/2026 : la raison lisible (le motif de Qonto, que le code `refus_10`
        // taisait) reste sur l'ordre, et Florent reçoit l'alerte « Une facture n'a pas pu
        // être créée », en plus de la ligne d'« À traiter ».
        const raison = e instanceof Refus ? e.message.slice(0, 500) : null;
        await db.batch([
          clore('echec', code.slice(0, 64), raison ? JSON.stringify({ raison }) : null),
          ouvrirAlerte(db, { sorte: 'message_echec', objetType: 'ordre', objetId: o.id }, maintenant,
            "EXISTS (SELECT 1 FROM ordres WHERE id = ?4 AND etat = 'echec')"),
          inscrireAlerteEchec(db, o.id, maintenant),
        ]);
      }
    }
  }
  return faites;
};

// ─── Le filet ───────────────────────────────────────────────────────────────

/**
 * Le passage planifié : une tentative restée `cree`, de moins de sept jours
 * (Stancer fait expirer une autorisation au-delà), est relue chez Stancer — la
 * page de retour fait la même chose ; ceci couvre la personne qui a payé puis
 * fermé l'onglet. Toutes les cinq minutes la première heure, puis toutes les
 * demi-heures. Cinq par passage, une lecture chacune.
 */
export const relancerLesVerifications = async (env: Env, maintenant: number, limite = 5): Promise<{ relues: number; payees: string[] }> => {
  const db = baseClients(env);
  const { results } = await db.prepare(`
    SELECT id, reference, seance_id FROM paiements
    WHERE prestataire = 'stancer' AND ((statut = 'cree'
      AND created_at < ?1 - ${2 * MINUTE} AND created_at > ?1 - ${7 * 24 * 60 * MINUTE}
      AND (verifie_le IS NULL
        OR (created_at > ?1 - ${60 * MINUTE} AND verifie_le < ?1 - ${4 * MINUTE})
        OR verifie_le < ?1 - ${30 * MINUTE}))
      -- Une tentative lue « manquée » (carte refusée) peut encore aboutir si la personne
      -- réessaie sur la même page Stancer : relue toutes les demi-heures, pendant ${RELECTURE_ECHOUE_H} heures.
      OR (statut = 'echoue' AND created_at > ?1 - ${RELECTURE_ECHOUE_H * 60 * MINUTE}
        AND (verifie_le IS NULL OR verifie_le < ?1 - ${30 * MINUTE})))
    ORDER BY COALESCE(verifie_le, 0) LIMIT ?2`).bind(maintenant, limite).all();
  const payees: string[] = [];
  let relues = 0;
  for (const t of results as { id: string; reference: string; seance_id: string | null }[]) {
    try {
      const r = await verifierPaiement(env, db, t, maintenant);
      relues += 1;
      if (r.seancePayee) payees.push(r.seancePayee);
    } catch {
      // Une tentative illisible (créée avec une autre clé, effacée chez Stancer…) n'empêche pas
      // de relire les autres ; elle est notée vérifiée, pour ne pas revenir en tête à chaque passage.
      await db.prepare('UPDATE paiements SET verifie_le = ?2 WHERE id = ?1').bind(t.id, maintenant).run();
      console.warn('incident: verification_stancer');
    }
  }
  return { relues, payees };
};
