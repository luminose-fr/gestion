/**
 * L'Oracle (SPEC §14.6.9, v3.19, lot 7) : le jeu de cartes de Florent, commandé
 * sur le site et payé chez Stancer.
 *
 * Il se payait par un lien Stripe ; l'ancien scénario d'automatisation créait ensuite la
 * facture brouillon dans Qonto et écrivait à Florent. Désormais tout passe par
 * gestion, avec les modules qui servent déjà aux séances et aux stages :
 *
 *   - `commanderOracle` — `POST /v1/oracle/commande` : la commande s'enregistre,
 *     son montant est fixé par les réglages (jamais par la page), et le
 *     paiement se crée chez Stancer ;
 *   - `etatCommandeOracle` — `POST /v1/oracle/etat` : au retour de Stancer,
 *     gestion relit le paiement et décide ;
 *   - `relancerLesCommandes` — le passage planifié relit les paiements restés
 *     en attente (la personne a payé puis fermé l'onglet) ;
 *   - `creerFactureDeCommande` — la facture brouillon, deux lignes comme celle
 *     d'avant : le livre, la livraison Colissimo, TVA à 5,5 % ;
 *   - `messageDeCommande` — de quoi composer la confirmation à la personne ;
 *   - `lireCommandes`, `marquerExpediee`, `annulerCommande` — l'écran.
 *
 * **Une commande ne passe à « payée » que lorsque gestion a vérifié, chez
 * Stancer, ce paiement-là et son montant** — comme une séance (contrat §3.4).
 *
 * Une commande n'est pas une fiche : la personne qui achète un jeu n'est pas
 * une personne accompagnée, et rien ne s'écrit dans `clients`.
 */
import {
  refuser, invalide, valider, champPiegeRempli, commandeOracle as schemaCommande, etatCommandeOracle as schemaEtat,
  type Reponse,
} from '@luminose/contrat';
import { isoDeParis } from '@luminose/pratique';
import type { Env } from '../env';
import { Refus } from '../refus';
import { resolveApiKey } from '../keys';
import { clientQonto, connexionQonto, creerFactureBrouillon, ibanDeLOrganisation } from '../qonto';
import { creerClientStancer, creerPaiementStancer, lirePaiementStancer, etatDuStatut } from '../stancer-api';
import { baseClients, clientsReliee } from './base';
import { inscrireOrdre } from './ordres';
import { ouvrirAlerte } from './alertes';
import { stancerDe } from './stancer';
import { newId } from '../db';
import { MESSAGE_COMMANDE_INTROUVABLE, MESSAGE_COMMANDE_NON_PAYEE, MESSAGE_DEJA_FACTUREE_COMMANDE } from './factures';

const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;
const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";
/** Au-delà, on cesse de créer des paiements pour une même commande : Florent regarde. */
export const CREATIONS_MAX = 5;
/** Au plus tant de commandes enregistrées en un jour : au-delà, ce n'est plus une personne. */
export const COMMANDES_MAX_JOUR = 20;
/** La TVA du livre, et de sa livraison (celle de l'ancien scénario). */
export const TVA_LIVRE = '0.055';
const ADRESSE_UNIQUE = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/;

/** Les deux lignes de la facture : le livre, la livraison. Les intitulés d'avant. */
export const LIGNE_LIVRE = { titre: 'Livre "L\'Oracle de mes ressources"', description: '', tauxTva: TVA_LIVRE };
export const LIGNE_LIVRAISON = { titre: 'Livraison Colissimo', description: '', tauxTva: TVA_LIVRE };

type Reception = { reponse: Reponse; suite: () => Promise<void> };
const RIEN = async () => {};

export type CommandeLue = {
  id: string; reference: string; statut: 'en_attente' | 'payee' | 'expediee' | 'annulee';
  prenom: string; nom: string; email: string; telephone: string | null;
  adresse: string; complement: string | null; code_postal: string; ville: string; pays: string;
  quantite: number; prix_centimes: number; port_centimes: number; montant_centimes: number;
  stancer_paiement_id: string | null; url_paiement: string | null; test: number; essais: number;
  verifiee_le: number | null; payee_le: number | null; expediee_le: number | null; annulee_le: number | null;
  facture_qonto_id: string | null; facture_qonto_numero: string | null; created_at: number;
};

/** Une référence de commande : 24 caractères tirés au hasard, sans signification. */
const tirerReference = () => {
  const octets = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...octets)).replace(/\+/g, '-').replace(/\//g, '_');
};

/** Ni guillemet double ni barre oblique inverse dans ce qui part chez Stancer. */
const net = (t: string) => t.replace(/["\\]/g, '').replace(/\s+/g, ' ').trim();

/** L'adresse de livraison, sur trois lignes au plus : celle que la confirmation et l'écran affichent. */
export const adresseDeLivraison = (c: Pick<CommandeLue, 'adresse' | 'complement' | 'code_postal' | 'ville' | 'pays'>) =>
  [c.adresse, c.complement, `${c.code_postal} ${c.ville}${c.pays && c.pays !== 'FR' ? ` (${c.pays})` : ''}`]
    .map((l) => (l ?? '').trim()).filter(Boolean).join('\n');

/**
 * Où Stancer renvoie la personne : la page de l'Oracle (`PAGE_ORACLE`), la
 * référence après le « # » — la page la relit sans rien garder. Sans page, la
 * commande est « en attente » : la porte répond `ferme`, la page dit d'écrire.
 */
const retourDe = (env: Env, reference: string): string | null => {
  const page = env.PAGE_ORACLE?.trim();
  if (!page) return null;
  try {
    const u = new URL(page);
    if (u.protocol !== 'https:' && env.ENVIRONNEMENT === 'production') return null;
    u.searchParams.set('retour', 'stancer');
    u.hash = reference;
    return u.toString();
  } catch {
    return null;
  }
};

/** Ce que la page de l'Oracle peut faire, vu de la console. */
export type EtatOracle = 'pret' | 'sans_page';
export const etatOracle = (env: Env): EtatOracle => (env.PAGE_ORACLE?.trim() ? 'pret' : 'sans_page');

/**
 * Créer le paiement chez Stancer, et le ranger sur la commande. Hors
 * production, l'adresse transmise est celle du détournement — Stancer peut
 * écrire à la personne. La clé d'idempotence porte la commande et l'essai :
 * deux pages ouvertes obtiennent le même paiement.
 */
const creerPaiement = async (env: Env, db: D1Database, c: CommandeLue, retour: string, maintenant: number): Promise<string> => {
  const cx = await stancerDe(env);
  let email = c.email;
  if (cx.test) {
    const detour = env.DETOURNEMENT_EMAIL?.trim() ?? '';
    if (!ADRESSE_UNIQUE.test(detour)) throw new Error('incident: detournement_absent');
    email = detour;
  }
  const nom = net(`${c.prenom} ${c.nom}`).slice(0, 170);
  const client = await creerClientStancer(cx, { nom, email, reference: c.id.slice(0, 36) });
  const pi = await creerPaiementStancer(cx, {
    montantCentimes: c.montant_centimes,
    description: net(`L’Oracle de mes ressources × ${c.quantite} — ${nom}`).slice(0, 200),
    commande: c.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 36), retour, client,
    idempotence: `oracle:${c.id}:${c.montant_centimes}:${c.essais}`,
  });
  await db.prepare(`
    UPDATE commandes_oracle SET stancer_paiement_id = ?2, url_paiement = ?3, test = ?4, essais = essais + 1, updated_at = ?5
    WHERE id = ?1 AND statut = 'en_attente'`).bind(c.id, pi.id, pi.url, cx.test ? 1 : 0, maintenant).run();
  return pi.url!;
};

const exigerLaBase = (env: Env) => {
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  return baseClients(env);
};

/** `POST /v1/oracle/commande`. */
export const commanderOracle = async (env: Env, envoi: unknown, maintenant: number): Promise<Reception> => {
  if (champPiegeRempli(envoi)) return { reponse: invalide(), suite: RIEN };
  const v = valider(schemaCommande, envoi);
  if (!v.valide) return { reponse: v.refus, suite: RIEN };
  const d = v.donnees;
  const db = exigerLaBase(env);
  const [interrupteur, existante, reglages, jour] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare('SELECT * FROM commandes_oracle WHERE cle = ?1').bind(d.cle),
    db.prepare("SELECT cle, valeur FROM reglages WHERE cle IN ('oracle_prix_centimes', 'oracle_port_centimes')"),
    db.prepare('SELECT COUNT(*) AS n FROM commandes_oracle WHERE created_at > ?1').bind(maintenant - JOUR),
  ]);
  if (Number((interrupteur.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) !== 1) return { reponse: refuser('ferme'), suite: RIEN };
  const r = Object.fromEntries((reglages.results as { cle: string; valeur: number }[]).map((x) => [x.cle, Number(x.valeur)]));
  const prix = r.oracle_prix_centimes ?? 0;
  const port = Math.min(r.oracle_port_centimes ?? 0, prix);

  let c = existante.results?.[0] as CommandeLue | undefined;
  if (c) {
    // La même clé : la même commande. Payée, la page le dit ; sinon elle reprend son paiement.
    if (c.statut === 'payee' || c.statut === 'expediee') {
      return { reponse: { ok: true, commande: c.reference, montant_centimes: c.montant_centimes, port_centimes: c.port_centimes * c.quantite, paiement: 'recu' }, suite: RIEN };
    }
    if (c.statut === 'annulee') return { reponse: refuser('lien_invalide'), suite: RIEN };
  } else {
    if (!(prix > 0)) return { reponse: refuser('ferme'), suite: RIEN };
    if (Number((jour.results?.[0] as { n?: number } | undefined)?.n ?? 0) >= COMMANDES_MAX_JOUR) return { reponse: refuser('trop_de_demandes'), suite: RIEN };
    const id = newId();
    const reference = tirerReference();
    await db.prepare(`
      INSERT INTO commandes_oracle (id, cle, reference, statut, prenom, nom, email, telephone, adresse, complement, code_postal, ville, pays,
        quantite, prix_centimes, port_centimes, montant_centimes, created_at, updated_at)
      VALUES (?1, ?2, ?3, 'en_attente', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?17)
      ON CONFLICT (cle) DO NOTHING`)
      .bind(id, d.cle, reference, d.prenom.trim(), d.nom.trim(), d.email.trim().toLowerCase(), d.telephone?.trim() || null,
        d.adresse.trim(), d.complement?.trim() || null, d.code_postal.trim(), d.ville.trim(), d.pays,
        d.quantite, prix, port, prix * d.quantite, maintenant).run();
    // Deux envois simultanés de la même clé : la commande écrite est celle de l'autre.
    c = (await db.prepare('SELECT * FROM commandes_oracle WHERE cle = ?1').bind(d.cle).first<CommandeLue>()) ?? undefined;
    if (!c) throw new Error('incident: commande_absente');
  }

  const base = { ok: true as const, commande: c.reference, montant_centimes: c.montant_centimes, port_centimes: c.port_centimes * c.quantite };
  if (c.url_paiement && c.stancer_paiement_id) {
    // Un paiement déjà créé : relu chez Stancer. Payé, la page le dit ; en cours, elle le
    // reprend ; manqué (« Réessayer » après un refus de la banque), un nouveau se crée.
    let etat: 'reussi' | 'echoue' | 'en_cours' = 'en_cours';
    try { etat = await verifierCommande(env, db, c, maintenant); } catch (e) { if (!(e instanceof Refus)) throw e; }
    if (etat === 'reussi') return { reponse: { ...base, paiement: 'recu' }, suite: RIEN };
    if (etat === 'en_cours') return { reponse: { ...base, paiement: 'pret', url_paiement: c.url_paiement }, suite: RIEN };
  }
  const retour = retourDe(env, c.reference);
  if (!retour || c.essais >= CREATIONS_MAX) return { reponse: refuser('ferme'), suite: RIEN };
  try {
    const url = await creerPaiement(env, db, c, retour, maintenant);
    return { reponse: { ...base, paiement: 'pret', url_paiement: url }, suite: RIEN };
  } catch (e) {
    // Sans clé Stancer (ou une clé refusée) : la page dit d'écrire à Florent. Pas une panne.
    if (e instanceof Refus) return { reponse: refuser('ferme'), suite: RIEN };
    throw e;
  }
};

/**
 * Relire le paiement d'une commande chez Stancer et en tirer l'état. Abouti,
 * au bon montant, dans le bon mode : la commande est payée, et dans le même
 * lot — seulement si ce passage a eu lieu — la confirmation à la personne,
 * l'alerte à Florent, la facture. Un écart : l'alerte `paiement_ecart`.
 */
export const verifierCommande = async (
  env: Env, db: D1Database, c: Pick<CommandeLue, 'id' | 'stancer_paiement_id' | 'montant_centimes'>, maintenant: number,
): Promise<'reussi' | 'echoue' | 'en_cours'> => {
  if (!c.stancer_paiement_id) return 'en_cours';
  const cx = await stancerDe(env);
  const pi = await lirePaiementStancer(cx, c.stancer_paiement_id);
  await db.prepare('UPDATE commandes_oracle SET verifiee_le = ?2 WHERE id = ?1').bind(c.id, maintenant).run();
  const etat = etatDuStatut(pi.statut);
  if (etat !== 'reussi') return etat;
  if (pi.montant !== Number(c.montant_centimes) || pi.devise !== 'EUR') {
    await ouvrirAlerte(db, { sorte: 'paiement_ecart', objetType: 'commande_oracle', objetId: c.id }, maintenant).run();
    return 'en_cours';
  }
  const payeeIci = `EXISTS (SELECT 1 FROM commandes_oracle WHERE id = ?5 AND statut = 'payee' AND payee_le = ${Math.trunc(maintenant)})`;
  await db.batch([
    db.prepare(`
      UPDATE commandes_oracle SET statut = 'payee', payee_le = ?2, test = ?3, updated_at = ?2
      WHERE id = ?1 AND statut = 'en_attente' AND stancer_paiement_id = ?4`).bind(c.id, maintenant, cx.test ? 1 : 0, pi.id),
    inscrireOrdre(db, {
      sorte: 'message.email', modeleCle: 'oracle_confirmation', objetType: 'commande_oracle', objetId: c.id,
      prevuLe: maintenant, cleUnicite: `oracle_confirmation:email:${c.id}`,
    }, maintenant, payeeIci),
    inscrireOrdre(db, {
      sorte: 'notification.florent', modeleCle: null, objetType: 'commande_oracle', objetId: c.id,
      prevuLe: maintenant, cleUnicite: `commande:${c.id}`,
    }, maintenant, payeeIci),
    inscrireOrdre(db, {
      sorte: 'facture.qonto.creer', modeleCle: null, objetType: 'commande_oracle', objetId: c.id,
      prevuLe: maintenant, cleUnicite: `facture:commande_oracle:${c.id}`,
    }, maintenant, payeeIci),
  ]);
  return 'reussi';
};

/** `POST /v1/oracle/etat`. */
export const etatCommandeOracle = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(schemaEtat, envoi);
  if (!v.valide) return v.refus;
  const db = exigerLaBase(env);
  const c = await db.prepare('SELECT id, statut, stancer_paiement_id, montant_centimes FROM commandes_oracle WHERE reference = ?1')
    .bind(v.donnees.commande).first<Pick<CommandeLue, 'id' | 'statut' | 'stancer_paiement_id' | 'montant_centimes'>>();
  if (!c) return refuser('lien_invalide');
  const montant = Number(c.montant_centimes);
  if (c.statut === 'payee' || c.statut === 'expediee') return { ok: true, paiement: 'recu', montant_centimes: montant };
  if (c.statut === 'annulee') return { ok: true, paiement: 'echoue', montant_centimes: montant };
  try {
    const etat = await verifierCommande(env, db, c, maintenant);
    return { ok: true, paiement: etat === 'reussi' ? 'recu' : etat, montant_centimes: montant };
  } catch (e) {
    if (e instanceof Refus) return { ok: true, paiement: 'en_cours', montant_centimes: montant };
    throw e;
  }
};

/**
 * Le passage planifié : une commande en attente, de moins de sept jours, est
 * relue chez Stancer — toutes les cinq minutes la première heure, puis toutes
 * les demi-heures. Trois par passage, une lecture chacune.
 */
export const relancerLesCommandes = async (env: Env, maintenant: number, limite = 3): Promise<number> => {
  const db = baseClients(env);
  const { results } = await db.prepare(`
    SELECT id, stancer_paiement_id, montant_centimes FROM commandes_oracle
    WHERE statut = 'en_attente' AND stancer_paiement_id IS NOT NULL
      AND created_at < ?1 - ${2 * MINUTE} AND created_at > ?1 - ${7 * JOUR}
      AND (verifiee_le IS NULL
        OR (created_at > ?1 - ${60 * MINUTE} AND verifiee_le < ?1 - ${4 * MINUTE})
        OR verifiee_le < ?1 - ${30 * MINUTE})
    ORDER BY COALESCE(verifiee_le, 0) LIMIT ?2`).bind(maintenant, limite).all<Pick<CommandeLue, 'id' | 'stancer_paiement_id' | 'montant_centimes'>>();
  let relues = 0;
  for (const c of results) {
    try {
      await verifierCommande(env, db, c, maintenant);
      relues += 1;
    } catch {
      // Illisible (une autre clé, une clé absente) : notée vérifiée, pour ne pas revenir en tête.
      await db.prepare('UPDATE commandes_oracle SET verifiee_le = ?2 WHERE id = ?1').bind(c.id, maintenant).run();
      console.warn('incident: verification_oracle');
    }
  }
  return relues;
};

// ─── Le message à la personne ───────────────────────────────────────────────

export type MessageDeCommande =
  | { annuler: string }
  | { destinataire: { prenom: string; nom: string; email: string; telephone: string | null }; valeurs: Record<string, string> };

const euros = (centimes: number) =>
  `${(centimes / 100).toLocaleString('fr-FR', { minimumFractionDigits: centimes % 100 ? 2 : 0, maximumFractionDigits: 2 })} €`;

/** La confirmation d'une commande : relue au départ, toujours payée. */
export const messageDeCommande = async (db: D1Database, commandeId: string): Promise<MessageDeCommande> => {
  const c = await db.prepare('SELECT * FROM commandes_oracle WHERE id = ?1').bind(commandeId).first<CommandeLue>();
  if (!c) return { annuler: 'objet_absent' };
  if (c.statut !== 'payee' && c.statut !== 'expediee') return { annuler: 'commande_changee' };
  return {
    destinataire: { prenom: c.prenom, nom: c.nom, email: c.email, telephone: c.telephone },
    valeurs: { prenom: c.prenom, montant: euros(Number(c.montant_centimes)), adresse_livraison: adresseDeLivraison(c), quantite: String(c.quantite) },
  };
};

// ─── La facture ─────────────────────────────────────────────────────────────


/**
 * La facture brouillon d'une commande payée, comme l'ancien scénario la faisait : le client
 * Qonto retrouvé par son adresse e-mail ou créé, deux lignes (le livre, la
 * livraison), TVA à 5,5 %. Datée du jour du paiement.
 */
export const creerFactureDeCommande = async (env: Env, db: D1Database, commandeId: string, maintenant: number) => {
  const c = await db.prepare('SELECT * FROM commandes_oracle WHERE id = ?1').bind(commandeId).first<CommandeLue>();
  if (!c) throw new Refus(MESSAGE_COMMANDE_INTROUVABLE, 404);
  if (c.facture_qonto_id && !c.facture_qonto_id.startsWith('en_cours:')) throw new Refus(MESSAGE_DEJA_FACTUREE_COMMANDE, 409);
  if (c.statut !== 'payee' && c.statut !== 'expediee') throw new Refus(MESSAGE_COMMANDE_NON_PAYEE, 409);

  const cx = connexionQonto(env, await resolveApiKey(env, 'qonto'));
  const jeton = `en_cours:${maintenant}`;
  const prise = await db.prepare(`
    UPDATE commandes_oracle SET facture_qonto_id = ?3, updated_at = ?2
    WHERE id = ?1 AND (facture_qonto_id IS NULL OR (facture_qonto_id LIKE 'en_cours:%' AND CAST(substr(facture_qonto_id, 10) AS INTEGER) < ?2 - 600000))`)
    .bind(commandeId, maintenant, jeton).run();
  if (prise.meta.changes !== 1) throw new Refus(MESSAGE_DEJA_FACTUREE_COMMANDE, 409);
  try {
    const [iban, client] = await Promise.all([
      ibanDeLOrganisation(cx, env.QONTO_IBAN),
      clientQonto(cx, null, {
        prenom: c.prenom, nom: c.nom, email: c.email, adresse: [c.adresse, c.complement].filter(Boolean).join(', '),
        codePostal: c.code_postal, ville: c.ville, pays: c.pays,
      }),
    ]);
    const jour = isoDeParis(Number(c.payee_le ?? maintenant)).slice(0, 10);
    const livre = Number(c.prix_centimes) - Number(c.port_centimes);
    const facture = await creerFactureBrouillon(cx, {
      clientId: client.id, iban, jour: isoDeParis(maintenant).slice(0, 10), prestation: jour, ttcCentimes: Number(c.montant_centimes),
      lignes: [
        { ligne: LIGNE_LIVRE, quantite: Number(c.quantite), ttcUnitaireCentimes: livre },
        ...(Number(c.port_centimes) > 0 ? [{ ligne: LIGNE_LIVRAISON, quantite: 1, ttcUnitaireCentimes: Number(c.port_centimes) * Number(c.quantite) }] : []),
      ],
    });
    await db.prepare(`
      UPDATE commandes_oracle SET facture_qonto_id = ?2, facture_qonto_numero = ?3, facture_creee_le = ?4, updated_at = ?4
      WHERE id = ?1 AND facture_qonto_id = ?5`).bind(commandeId, facture.id, facture.numero, maintenant, jeton).run();
    return { ...facture, bacASable: cx.bacASable };
  } catch (e) {
    await db.prepare('UPDATE commandes_oracle SET facture_qonto_id = NULL, updated_at = ?2 WHERE id = ?1 AND facture_qonto_id = ?3')
      .bind(commandeId, maintenant, jeton).run();
    throw e;
  }
};

// ─── L'écran ────────────────────────────────────────────────────────────────

/** Les commandes, les plus récentes d'abord : cent au plus. Une instruction. */
export const lireCommandes = async (db: D1Database) => {
  const { results } = await db.prepare(`
    SELECT * FROM commandes_oracle ORDER BY (statut = 'payee') DESC, created_at DESC LIMIT 100`).all<CommandeLue>();
  return results.map((c) => ({
    id: c.id, statut: c.statut, prenom: c.prenom, nom: c.nom, email: c.email, telephone: c.telephone,
    adresse: adresseDeLivraison(c), quantite: Number(c.quantite), montantCentimes: Number(c.montant_centimes),
    test: Number(c.test) === 1, factureNumero: c.facture_qonto_numero,
    facturee: !!c.facture_qonto_id && !c.facture_qonto_id.startsWith('en_cours:'),
    creeeLe: Number(c.created_at), payeeLe: c.payee_le === null ? null : Number(c.payee_le),
    expedieeLe: c.expediee_le === null ? null : Number(c.expediee_le),
  }));
};

export const MESSAGE_EXPEDITION_IMPOSSIBLE = 'Seule une commande payée peut être marquée expédiée.';
export const MESSAGE_ANNULATION_IMPOSSIBLE = 'Seule une commande en attente de paiement peut être annulée.';

/** « Marquer expédiée » : une commande payée. Rejouée, rien ne change. */
export const marquerExpediee = async (db: D1Database, id: string, maintenant: number) => {
  const r = await db.prepare(`
    UPDATE commandes_oracle SET statut = 'expediee', expediee_le = COALESCE(expediee_le, ?2), updated_at = ?2
    WHERE id = ?1 AND statut IN ('payee', 'expediee')`)
    .bind(id, maintenant).run();
  if (r.meta.changes !== 1) throw new Refus(MESSAGE_EXPEDITION_IMPOSSIBLE, 409);
};

/** Annuler une commande dont le paiement n'est jamais venu : elle quitte la liste des attentes. */
export const annulerCommande = async (db: D1Database, id: string, maintenant: number) => {
  const r = await db.prepare(`
    UPDATE commandes_oracle SET statut = 'annulee', annulee_le = ?2, updated_at = ?2 WHERE id = ?1 AND statut = 'en_attente'`)
    .bind(id, maintenant).run();
  if (r.meta.changes !== 1) throw new Refus(MESSAGE_ANNULATION_IMPOSSIBLE, 409);
};
