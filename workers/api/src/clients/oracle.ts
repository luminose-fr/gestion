/**
 * L'Oracle (SPEC §14.6.9, v3.19, lot 7) : le jeu de cartes de Florent, commandé
 * sur le site et payé chez Stancer.
 *
 * Il se payait par un lien Stripe ; l'ancien scénario d'automatisation créait ensuite la
 * facture brouillon dans Qonto et écrivait à Florent. Désormais tout passe par
 * gestion, avec les modules qui servent déjà aux séances et aux stages :
 *
 *   - `prixOracle` — `GET /v1/oracle/prix` : le prix réglé, que le site affiche ;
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
 *   - `lireCommandes`, `lireCommande`, `marquerExpediee`, `remettreAExpedier`,
 *     `annulerCommande` — l'écran.
 *
 * **Une commande ne passe à « payée » que lorsque gestion a vérifié, chez
 * Stancer, ce paiement-là et son montant** — comme une séance (contrat §3.4).
 *
 * Un achat (table `achats`, migration 0025) se rattache à une fiche (retours
 * de Florent, 10/12/2026) : retrouvée par sa clé (prénom, nom, adresse
 * e-mail), ou créée au paiement — des personnes accompagnées ont acheté
 * l'Oracle, et la facture Qonto en a besoin. La fiche reçoit l'adresse de
 * facturation si elle n'en a pas, et la personne rejoint la liste de la lettre
 * d'information (`contacts.ts`).
 */
import {
  refuser, invalide, valider, champPiegeRempli, commandeOracle as schemaCommande, etatCommandeOracle as schemaEtat, lecturePrixOracle,
  type Reponse,
} from '@luminose/contrat';
import { instantDeParis, isoDeParis, jourDeParis, lignesAdresse } from '@luminose/pratique';
import type { Env } from '../env';
import { signalerFicheJumelle } from './jumelles';
import { Refus } from '../refus';
import { resolveApiKey } from '../keys';
import { clientQonto, connexionQonto, creerFactureBrouillon, ibanDeLOrganisation } from '../qonto';
import { creerClientStancer, creerPaiementStancer, lirePaiementStancer, etatDuStatut, StancerRefuse } from '../stancer-api';
import { EMAIL_CLIENT_MAX, identifiantStancer, libelleDePaiement, nomClientStancer } from '../stancer-libelle';
import { inscrireAlertePaiementRefuse } from './notifications';
import { baseClients, clientsReliee } from './base';
import { inscrireOrdre } from './ordres';
import { ouvrirAlerte } from './alertes';
import { stancerDe } from './stancer';
import { newId } from '../db';
import { completerCivilite, completerTelephone, identite as identiteDeFiche } from './fiches';
import { inscrireContactBrevo, remettreLesContactsAussitot } from './contacts';
import { ibanDesCoordonnees, MESSAGE_COMMANDE_INTROUVABLE, MESSAGE_COMMANDE_NON_PAYEE, MESSAGE_DEJA_FACTUREE_COMMANDE } from './factures';

const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;
const REGLAGES_PRIX = "SELECT cle, valeur FROM reglages WHERE cle IN ('oracle_prix_centimes', 'oracle_port_centimes')";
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
  client_id: string | null; facturation_nom: string | null; facturation_adresse: string | null; facturation_complement: string | null;
  facturation_code_postal: string | null; facturation_ville: string | null; facturation_pays: string | null;
  civilite: string | null;
};

/** L'adresse de facturation : la sienne si elle est donnée, sinon celle de la livraison. */
export const adresseDeFacturation = (c: CommandeLue) => c.facturation_adresse
  ? { adresse: c.facturation_adresse, complement: c.facturation_complement, code_postal: c.facturation_code_postal ?? '',
    ville: c.facturation_ville ?? '', pays: c.facturation_pays ?? 'FR' }
  : { adresse: c.adresse, complement: c.complement, code_postal: c.code_postal, ville: c.ville, pays: c.pays };

/** Une référence de commande : 24 caractères tirés au hasard, sans signification. */
const tirerReference = () => {
  const octets = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...octets)).replace(/\+/g, '-').replace(/\//g, '_');
};

/** Ni guillemet double ni barre oblique inverse dans ce qui part chez Stancer. */
const net = (t: string) => t.replace(/["\\]/g, '').replace(/\s+/g, ' ').trim();

/** L'adresse de livraison, sur trois lignes au plus : celle que la confirmation et l'écran affichent. */
export const adresseDeLivraison = (c: Pick<CommandeLue, 'adresse' | 'complement' | 'code_postal' | 'ville' | 'pays'>) =>
  lignesAdresse({ adresse: c.adresse, complement: c.complement, codePostal: c.code_postal, ville: c.ville, pays: c.pays }).join('\n');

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
  const nom = net(`${c.prenom} ${c.nom}`);
  let pi: Awaited<ReturnType<typeof creerPaiementStancer>>;
  try {
    if (email.length > EMAIL_CLIENT_MAX) throw new StancerRefuse('client', 422);
    const client = await creerClientStancer(cx, { nom: nomClientStancer(nom), email, reference: c.id.slice(0, 36) });
    pi = await creerPaiementStancer(cx, {
      montantCentimes: c.montant_centimes,
      description: libelleDePaiement({ sorte: 'oracle', quantite: Number(c.quantite), nom }),
      commande: identifiantStancer(c.id), retour, client,
      idempotence: `oracle:${c.id}:${c.montant_centimes}:${c.essais}`,
    });
  } catch (e) {
    // Une donnée refusée (13/12/2026) : Florent est alerté ; la page dit d'écrire (`ferme`).
    if (e instanceof StancerRefuse) await inscrireAlertePaiementRefuse(db, 'commande_oracle', c.id, maintenant).run();
    throw e;
  }
  await db.prepare(`
    UPDATE achats SET stancer_paiement_id = ?2, url_paiement = ?3, test = ?4, essais = essais + 1, updated_at = ?5
    WHERE id = ?1 AND statut = 'en_attente'`).bind(c.id, pi.id, pi.url, cx.test ? 1 : 0, maintenant).run();
  return pi.url!;
};

const exigerLaBase = (env: Env) => {
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  return baseClients(env);
};

/** Le prix réglé dans Gestion (port compris), et le port, qui ne le dépasse jamais. Le prix affiché et le prix débité se lisent ici tous les deux. */
const prixRegle = (lignes: unknown[] | undefined): { prix: number; port: number } => {
  const r = Object.fromEntries(((lignes ?? []) as { cle: string; valeur: number }[]).map((x) => [x.cle, Number(x.valeur)]));
  const prix = r.oracle_prix_centimes ?? 0;
  return { prix, port: Math.min(r.oracle_port_centimes ?? 0, prix) };
};

/** `GET /v1/oracle/prix`. Deux requêtes, en un lot. `ferme` dans les cas où la commande le serait aussi : porte coupée, prix non réglé. */
export const prixOracle = async (env: Env, lecture: unknown): Promise<Reponse> => {
  const v = valider(lecturePrixOracle, lecture);
  if (!v.valide) return v.refus;
  const db = exigerLaBase(env);
  const [interrupteur, reglages] = await db.batch([db.prepare(INTERRUPTEUR), db.prepare(REGLAGES_PRIX)]);
  const { prix, port } = prixRegle(reglages.results);
  if (Number((interrupteur.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) !== 1 || !(prix > 0)) return refuser('ferme');
  return { ok: true, prix_centimes: prix, port_centimes: port };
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
    db.prepare('SELECT * FROM achats WHERE cle = ?1').bind(d.cle),
    db.prepare(REGLAGES_PRIX),
    db.prepare('SELECT COUNT(*) AS n FROM achats WHERE created_at > ?1').bind(maintenant - JOUR),
  ]);
  if (Number((interrupteur.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) !== 1) return { reponse: refuser('ferme'), suite: RIEN };
  const { prix, port } = prixRegle(reglages.results);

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
    const f = d.facturation ?? null;
    await db.prepare(`
      INSERT INTO achats (id, cle, reference, statut, prenom, nom, email, telephone, adresse, complement, code_postal, ville, pays,
        quantite, prix_centimes, port_centimes, montant_centimes, created_at, updated_at,
        facturation_nom, facturation_adresse, facturation_complement, facturation_code_postal, facturation_ville, facturation_pays, civilite)
      VALUES (?1, ?2, ?3, 'en_attente', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24)
      ON CONFLICT (cle) DO NOTHING`)
      .bind(id, d.cle, reference, d.prenom.trim(), d.nom.trim(), d.email.trim().toLowerCase(), d.telephone?.trim() || null,
        d.adresse.trim(), d.complement?.trim() || null, d.code_postal.trim(), d.ville.trim(), d.pays,
        d.quantite, prix, port, prix * d.quantite, maintenant,
        f?.nom?.trim() || null, f?.adresse.trim() ?? null, f?.complement?.trim() || null, f?.code_postal.trim() ?? null,
        f?.ville.trim() ?? null, f?.pays ?? null, d.civilite ?? null).run();
    // Deux envois simultanés de la même clé : la commande écrite est celle de l'autre.
    c = (await db.prepare('SELECT * FROM achats WHERE cle = ?1').bind(d.cle).first<CommandeLue>()) ?? undefined;
    if (!c) throw new Error('incident: commande_absente');
  }

  const base = { ok: true as const, commande: c.reference, montant_centimes: c.montant_centimes, port_centimes: c.port_centimes * c.quantite };
  if (c.url_paiement && c.stancer_paiement_id) {
    // Un paiement déjà créé : relu chez Stancer. Payé, la page le dit ; en cours, elle le
    // reprend ; manqué (« Réessayer » après un refus de la banque), un nouveau se crée.
    let etat: 'reussi' | 'echoue' | 'en_cours' = 'en_cours';
    try { etat = await verifierCommande(env, db, c, maintenant); } catch (e) { if (!(e instanceof Refus)) throw e; }
    if (etat === 'reussi') return { reponse: { ...base, paiement: 'recu' }, suite: () => remettreLesContactsAussitot(env) };
    if (etat === 'en_cours') return { reponse: { ...base, paiement: 'pret', url_paiement: c.url_paiement }, suite: RIEN };
  }
  const retour = retourDe(env, c.reference);
  if (!retour || c.essais >= CREATIONS_MAX) return { reponse: refuser('ferme'), suite: RIEN };
  try {
    const url = await creerPaiement(env, db, c, retour, maintenant);
    return { reponse: { ...base, paiement: 'pret', url_paiement: url }, suite: RIEN };
  } catch (e) {
    // Sans clé Stancer (ou une clé refusée), ou une donnée refusée : la page dit d'écrire à Florent. Pas une panne.
    if (e instanceof Refus || e instanceof StancerRefuse) return { reponse: refuser('ferme'), suite: RIEN };
    throw e;
  }
};

/**
 * Relire le paiement d'une commande chez Stancer et en tirer l'état. Abouti,
 * au bon montant, dans le bon mode : la commande est payée, et dans le même
 * lot — seulement si ce passage a eu lieu — la confirmation à la personne,
 * l'alerte à Florent, la facture. Un écart : l'alerte `paiement_ecart`.
 *
 * Une commande annulée pendant que la personne était sur la page de carte redevient
 * une commande payée (essais du 25/12/2026) : elle est débitée, et aucune place n'est à
 * reprendre. `annulee_le` reste, et l'alerte à Florent le dit.
 */
export const verifierCommande = async (
  env: Env, db: D1Database, c: Pick<CommandeLue, 'id' | 'stancer_paiement_id' | 'montant_centimes'>, maintenant: number,
): Promise<'reussi' | 'echoue' | 'en_cours'> => {
  if (!c.stancer_paiement_id) return 'en_cours';
  const cx = await stancerDe(env);
  const pi = await lirePaiementStancer(cx, c.stancer_paiement_id);
  await db.prepare('UPDATE achats SET verifiee_le = ?2 WHERE id = ?1').bind(c.id, maintenant).run();
  const etat = etatDuStatut(pi.statut);
  if (etat !== 'reussi') return etat;
  if (pi.montant !== Number(c.montant_centimes) || pi.devise !== 'EUR') {
    await ouvrirAlerte(db, { sorte: 'paiement_ecart', objetType: 'commande_oracle', objetId: c.id }, maintenant).run();
    return 'en_cours';
  }
  const payeeIci = `EXISTS (SELECT 1 FROM achats WHERE id = ?5 AND statut = 'payee' AND payee_le = ${Math.trunc(maintenant)})`;
  const a = await db.prepare('SELECT * FROM achats WHERE id = ?1').bind(c.id).first<CommandeLue>();
  if (!a) return 'en_cours';
  const fiche = identiteDeFiche(a.prenom, a.nom, a.email);
  const fact = adresseDeFacturation(a);
  const clientNeuf = newId();
  const passee = `EXISTS (SELECT 1 FROM achats WHERE id = ?1 AND statut = 'payee' AND payee_le = ${Math.trunc(maintenant)})`;
  await db.batch([
    db.prepare(`
      UPDATE achats SET statut = 'payee', payee_le = ?2, test = ?3, updated_at = ?2
      WHERE id = ?1 AND statut IN ('en_attente', 'annulee') AND stancer_paiement_id = ?4`).bind(c.id, maintenant, cx.test ? 1 : 0, pi.id),
    // La fiche de l'acheteur, si aucune n'a sa clé — comme une réservation du site.
    db.prepare(`
      INSERT INTO clients (id, prenom, nom, nom_recherche, cle_client, email, telephone, adresse, code_postal, ville, pays,
        origine, created_at, updated_at, civilite)
      SELECT ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'oracle', ?13, ?13, ?14
      WHERE ${passee} AND ?6 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.cle_client = ?6)`)
      .bind(c.id, clientNeuf, fiche.prenom, fiche.nom, fiche.nomRecherche, fiche.cleClient, fiche.email, a.telephone,
        [fact.adresse, fact.complement].filter(Boolean).join(', '), fact.code_postal, fact.ville, fact.pays, maintenant,
        a.civilite ?? null),
    // Une fiche déjà connue sans civilité ou sans téléphone reçoit ceux de la commande, comme à une réservation.
    completerCivilite(db, fiche.cleClient, a.civilite ?? null, passee.replace(/\?1/g, `'${c.id}'`), maintenant),
    completerTelephone(db, fiche.cleClient, a.telephone ?? null, passee.replace(/\?1/g, `'${c.id}'`), maintenant),
    // Rattachée si elle est seule de sa clé ; sinon l'achat attend que Florent rapproche.
    db.prepare(`
      UPDATE achats SET client_id = (SELECT c.id FROM clients c WHERE c.cle_client = ?2), updated_at = ?3
      WHERE id = ?1 AND client_id IS NULL AND ${passee} AND (SELECT COUNT(*) FROM clients d WHERE d.cle_client = ?2) = 1`)
      .bind(c.id, fiche.cleClient, maintenant),
    // Une fiche sans adresse reçoit celle de la facturation ; une adresse connue ne se remplace pas.
    db.prepare(`
      UPDATE clients SET adresse = ?2, code_postal = ?3, ville = ?4, pays = ?5, updated_at = ?6
      WHERE id = (SELECT client_id FROM achats WHERE id = ?1) AND ${passee}
        AND COALESCE(TRIM(adresse), '') = '' AND COALESCE(TRIM(code_postal), '') = '' AND COALESCE(TRIM(ville), '') = ''`)
      .bind(c.id, [fact.adresse, fact.complement].filter(Boolean).join(', '), fact.code_postal, fact.ville, fact.pays, maintenant),
    inscrireContactBrevo(db, 'achats', c.id, maintenant),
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
  // La commande est payée quoi qu'il arrive ici : un signalement manqué ne la remet pas en question.
  try { await signalerFicheJumelle(db, clientNeuf, maintenant); } catch { console.error('incident: fiche_jumelle'); }
  return 'reussi';
};

/** `POST /v1/oracle/etat`. */
export const etatCommandeOracle = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(schemaEtat, envoi);
  if (!v.valide) return v.refus;
  const db = exigerLaBase(env);
  const c = await db.prepare('SELECT id, statut, stancer_paiement_id, montant_centimes FROM achats WHERE reference = ?1')
    .bind(v.donnees.commande).first<Pick<CommandeLue, 'id' | 'statut' | 'stancer_paiement_id' | 'montant_centimes'>>();
  if (!c) return refuser('lien_invalide');
  const montant = Number(c.montant_centimes);
  if (c.statut === 'payee' || c.statut === 'expediee') return { ok: true, paiement: 'recu', montant_centimes: montant };
  if (c.statut === 'annulee' && !c.stancer_paiement_id) return { ok: true, paiement: 'echoue', montant_centimes: montant };
  try {
    const etat = await verifierCommande(env, db, c, maintenant);
    return { ok: true, paiement: etat === 'reussi' ? 'recu' : etat, montant_centimes: montant };
  } catch (e) {
    if (e instanceof Refus) return { ok: true, paiement: 'en_cours', montant_centimes: montant };
    throw e;
  }
};

/**
 * Le passage planifié : une commande en attente ou annulée, de moins de sept jours, est
 * relue chez Stancer — toutes les cinq minutes la première heure, puis toutes
 * les demi-heures. Trois par passage, une lecture chacune.
 */
export const relancerLesCommandes = async (env: Env, maintenant: number, limite = 3): Promise<number> => {
  const db = baseClients(env);
  const { results } = await db.prepare(`
    SELECT id, stancer_paiement_id, montant_centimes FROM achats
    WHERE statut IN ('en_attente', 'annulee') AND stancer_paiement_id IS NOT NULL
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
      await db.prepare('UPDATE achats SET verifiee_le = ?2 WHERE id = ?1').bind(c.id, maintenant).run();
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

const commandeEnClair = (n: number) => `Oracle de mes ressources, ${n} exemplaire${n > 1 ? 's' : ''}`;

/** La confirmation d'une commande : relue au départ, toujours payée. */
export const messageDeCommande = async (db: D1Database, commandeId: string): Promise<MessageDeCommande> => {
  const c = await db.prepare('SELECT * FROM achats WHERE id = ?1').bind(commandeId).first<CommandeLue>();
  if (!c) return { annuler: 'objet_absent' };
  if (c.statut !== 'payee' && c.statut !== 'expediee') return { annuler: 'commande_changee' };
  return {
    destinataire: { prenom: c.prenom, nom: c.nom, email: c.email, telephone: c.telephone },
    valeurs: { prenom: c.prenom, montant: euros(Number(c.montant_centimes)), adresse_livraison: adresseDeLivraison(c), quantite: String(c.quantite), commande: commandeEnClair(c.quantite) },
  };
};

// ─── La facture ─────────────────────────────────────────────────────────────


/**
 * Un nom de facturation libre, en client « individual » de Qonto : le dernier mot
 * pour le nom, le reste pour le prénom ; un seul mot sert aux deux. Exporté pour
 * les tests.
 */
export const nomEnPersonne = (texte: string): { prenom: string; nom: string } => {
  const mots = texte.replace(/\s+/g, ' ').trim().split(' ');
  return mots.length > 1 ? { prenom: mots.slice(0, -1).join(' '), nom: mots[mots.length - 1] } : { prenom: mots[0], nom: mots[0] };
};

/**
 * La facture brouillon d'une commande payée, comme l'ancien scénario la faisait : le client
 * Qonto retrouvé par son adresse e-mail ou créé, deux lignes (le livre, la
 * livraison), TVA à 5,5 %. Datée du jour du paiement.
 */
export const creerFactureDeCommande = async (env: Env, db: D1Database, commandeId: string, maintenant: number) => {
  const c = await db.prepare('SELECT * FROM achats WHERE id = ?1').bind(commandeId).first<CommandeLue>();
  if (!c) throw new Refus(MESSAGE_COMMANDE_INTROUVABLE, 404);
  if (c.facture_qonto_id && !c.facture_qonto_id.startsWith('en_cours:')) throw new Refus(MESSAGE_DEJA_FACTUREE_COMMANDE, 409);
  if (c.statut !== 'payee' && c.statut !== 'expediee') throw new Refus(MESSAGE_COMMANDE_NON_PAYEE, 409);

  const cx = connexionQonto(env, await resolveApiKey(env, 'qonto'));
  const jeton = `en_cours:${maintenant}`;
  const prise = await db.prepare(`
    UPDATE achats SET facture_qonto_id = ?3, updated_at = ?2
    WHERE id = ?1 AND (facture_qonto_id IS NULL OR (facture_qonto_id LIKE 'en_cours:%' AND CAST(substr(facture_qonto_id, 10) AS INTEGER) < ?2 - 600000))`)
    .bind(commandeId, maintenant, jeton).run();
  if (prise.meta.changes !== 1) throw new Refus(MESSAGE_DEJA_FACTUREE_COMMANDE, 409);
  try {
    const fact = adresseDeFacturation(c);
    const connu = c.client_id
      ? (await db.prepare('SELECT qonto_client_id FROM clients WHERE id = ?1').bind(c.client_id).first<{ qonto_client_id: string | null }>())?.qonto_client_id ?? null
      : null;
    // Un autre nom de facturation (une entreprise, la personne qui offre) : un client Qonto à ce nom.
    // Un particulier, même pour une raison sociale (lot 4 du 13/12/2026) : Qonto refuse la facture
    // d'un client « company » sans SIREN (`tax_identification_number`), et le site ne le demande pas.
    // C'était le `refus_10` de la recette du 13/12. Florent peut le changer en entreprise dans Qonto.
    const autreNom = c.facturation_nom?.trim();
    const autre = autreNom ? nomEnPersonne(autreNom) : null;
    // Une autre adresse de facturation, même au nom de l'acheteur : un client Qonto à part, lui
    // aussi. Le client déjà connu garde la sienne, qui sert à ses séances (essais du 25/12/2026).
    const aPart = Boolean(autreNom || c.facturation_adresse);
    const [iban, client] = await Promise.all([
      ibanDeLOrganisation(cx, await ibanDesCoordonnees(db)),
      clientQonto(cx, aPart ? null : connu, {
        prenom: autre?.prenom ?? c.prenom, nom: autre?.nom ?? c.nom, email: aPart ? null : c.email,
        adresse: [fact.adresse, fact.complement].filter(Boolean).join(', '),
        codePostal: fact.code_postal, ville: fact.ville, pays: fact.pays,
      }),
    ]);
    if (!aPart && c.client_id && client.nouveau) {
      await db.prepare('UPDATE clients SET qonto_client_id = ?2, updated_at = ?3 WHERE id = ?1').bind(c.client_id, client.id, maintenant).run();
    }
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
      UPDATE achats SET facture_qonto_id = ?2, facture_qonto_numero = ?3, facture_creee_le = ?4, updated_at = ?4
      WHERE id = ?1 AND facture_qonto_id = ?5`).bind(commandeId, facture.id, facture.numero, maintenant, jeton).run();
    return { ...facture, bacASable: cx.bacASable };
  } catch (e) {
    await db.prepare('UPDATE achats SET facture_qonto_id = NULL, updated_at = ?2 WHERE id = ?1 AND facture_qonto_id = ?3')
      .bind(commandeId, maintenant, jeton).run();
    throw e;
  }
};

// ─── L'écran ────────────────────────────────────────────────────────────────

/**
 * La liste (lot 10, 20/12/2026) : une ligne par commande, par lots de cinquante, avec ses
 * onglets — « À expédier », « Expédiées », « Toutes » — sa recherche et son tri. Avec cent
 * ventes, l'écran d'avant devenait un long mur de cartes : le détail est sur la page de la
 * commande.
 */
export const PAR_PAGE = 50;
export type OngletCommandes = 'a_expedier' | 'expediees' | 'toutes';
export type TriCommandes = 'date' | 'personne' | 'ville' | 'qte' | 'montant' | 'etat';
export type FiltreCommandes = { onglet?: OngletCommandes; q?: string; tri?: TriCommandes; sens?: 'asc' | 'desc'; page?: number };

const ONGLETS: Record<OngletCommandes, string> = {
  a_expedier: "a.statut = 'payee'",
  expediees: "a.statut = 'expediee'",
  toutes: '1 = 1',
};
const TRIS: Record<TriCommandes, string> = {
  date: 'a.created_at',
  personne: "lower(a.prenom || ' ' || a.nom)",
  ville: 'lower(a.ville)',
  qte: 'a.quantite',
  montant: 'a.montant_centimes',
  // L'ordre de ce qu'il reste à faire : à expédier, puis non payée, expédiée, annulée.
  etat: "CASE a.statut WHEN 'payee' THEN 0 WHEN 'en_attente' THEN 1 WHEN 'expediee' THEN 2 ELSE 3 END",
};

/** Ce qui compte : à expédier, expédiées, toutes, et les commandes payées depuis le lancement. */
const COMPTES = `
  SELECT COALESCE(SUM(statut = 'payee'), 0) AS a_expedier, COALESCE(SUM(statut = 'expediee'), 0) AS expediees,
    COUNT(*) AS toutes, COALESCE(SUM(statut IN ('payee', 'expediee')), 0) AS payees FROM achats`;

/** `GET /api/oracle` : l'état de la page de commande et les nombres — la pastille de la navigation. Une requête. */
export const lireComptes = async (db: D1Database) => {
  const r = await db.prepare(COMPTES).first<Record<string, number>>();
  return { aExpedier: Number(r?.a_expedier ?? 0), expediees: Number(r?.expediees ?? 0), toutes: Number(r?.toutes ?? 0) };
};

/** Un « % » ou un « _ » tapé se cherche tel quel. */
const motif = (q: string) => `%${q.toLowerCase().replace(/[\\%_]/g, (x) => `\\${x}`)}%`;

/**
 * `POST /api/oracle/liste`. Deux allers à la base, quel que soit le volume : les nombres
 * (qui choisissent l'onglet par défaut), puis la page et son total. Sans onglet demandé,
 * « À expédier » s'il y a quelque chose à expédier, sinon « Toutes ».
 */
export const lireCommandes = async (db: D1Database, f: FiltreCommandes, maintenant: number) => {
  const jour = jourDeParis(maintenant);
  const debutMois = instantDeParis(`${jour.slice(0, 8)}01`, '00:00');
  const [comptes, mois] = await db.batch([
    db.prepare(COMPTES),
    db.prepare(`SELECT COALESCE(SUM(quantite), 0) AS exemplaires, COALESCE(SUM(montant_centimes), 0) AS montant
      FROM achats WHERE statut IN ('payee', 'expediee') AND payee_le >= ?1`).bind(debutMois),
  ]);
  const n = comptes.results[0] as Record<string, number>;
  const m = mois.results[0] as Record<string, number>;
  const onglet: OngletCommandes = f.onglet ?? (Number(n.a_expedier) > 0 ? 'a_expedier' : 'toutes');
  const tri = f.tri ?? 'date';
  const sens = f.sens ?? (tri === 'date' || tri === 'montant' || tri === 'qte' ? 'desc' : 'asc');
  const page = Math.max(0, Math.trunc(f.page ?? 0));
  const q = f.q?.trim() ?? '';
  const ou = `${ONGLETS[onglet]}${q ? ` AND (lower(a.prenom || ' ' || a.nom) LIKE ?1 ESCAPE '\\' OR lower(a.email) LIKE ?1 ESCAPE '\\' OR lower(a.ville) LIKE ?1 ESCAPE '\\')` : ''}`;
  const lies = q ? [motif(q)] : [];
  const [lignes, total] = await db.batch([
    db.prepare(`
      SELECT a.id, a.statut, a.prenom, a.nom, a.ville, a.quantite, a.montant_centimes, a.test, a.created_at, a.client_id,
        (c.origine = 'oracle' AND c.created_at = a.payee_le) AS fiche_creee
      FROM achats a LEFT JOIN clients c ON c.id = a.client_id
      WHERE ${ou}
      ORDER BY ${TRIS[tri]} ${sens === 'asc' ? 'ASC' : 'DESC'}, a.created_at DESC, a.id
      LIMIT ${PAR_PAGE + 1} OFFSET ${page * PAR_PAGE}`).bind(...lies),
    db.prepare(`SELECT COUNT(*) AS n FROM achats a WHERE ${ou}`).bind(...lies),
  ]);
  const rangs = lignes.results as Record<string, unknown>[];
  return {
    onglet, tri, sens,
    comptes: { aExpedier: Number(n.a_expedier), expediees: Number(n.expediees), toutes: Number(n.toutes) },
    chiffres: { exemplairesDuMois: Number(m.exemplaires), montantDuMoisCentimes: Number(m.montant), commandesPayees: Number(n.payees) },
    total: Number((total.results[0] as { n: number }).n),
    suite: rangs.length > PAR_PAGE,
    commandes: rangs.slice(0, PAR_PAGE).map((c) => ({
      id: String(c.id), statut: c.statut as CommandeLue['statut'], prenom: String(c.prenom), nom: String(c.nom), ville: String(c.ville),
      quantite: Number(c.quantite), montantCentimes: Number(c.montant_centimes), test: Number(c.test) === 1,
      creeeLe: Number(c.created_at), clientId: (c.client_id as string | null) ?? null, ficheCreee: Number(c.fiche_creee) === 1,
    })),
  };
};

/** Les lignes d'une adresse sur une étiquette : le nom, puis l'adresse — le code postal et la ville sur une ligne. */
const etiquette = (nom: string, a: { adresse: string; complement: string | null; code_postal: string; ville: string; pays: string }) =>
  [nom, ...lignesAdresse({ adresse: a.adresse, complement: a.complement, codePostal: a.code_postal, ville: a.ville, pays: a.pays })];

export type Mouvement = { geste: 'expediee' | 'remise_a_expedier'; numeroSuivi: string | null; le: number };

/**
 * `GET /api/oracle/:id` : la page d'une commande. Une lecture groupée de quatre
 * instructions — la commande et sa fiche, les séances de la fiche, le journal, la
 * confirmation. Les montants sont ceux de la commande, jamais les prix d'aujourd'hui.
 */
export const lireCommande = async (db: D1Database, id: string) => {
  const [achat, seances, mouvements, confirmation] = await db.batch([
    db.prepare(`
      SELECT a.*, c.id AS fiche_id, c.prenom AS fiche_prenom, c.nom AS fiche_nom, c.civilite AS fiche_civilite,
        c.email AS fiche_email, c.telephone AS fiche_telephone, c.created_at AS fiche_creee_le,
        (c.origine = 'oracle' AND c.created_at = a.payee_le) AS fiche_creee
      FROM achats a LEFT JOIN clients c ON c.id = a.client_id WHERE a.id = ?1`).bind(id),
    db.prepare(`SELECT COUNT(*) AS n FROM seances WHERE client_id = (SELECT client_id FROM achats WHERE id = ?1) AND statut <> 'annulee'`).bind(id),
    db.prepare('SELECT geste, numero_suivi, created_at FROM achats_mouvements WHERE achat_id = ?1 ORDER BY created_at, rowid').bind(id),
    db.prepare(`SELECT etat FROM ordres WHERE objet_type = 'commande_oracle' AND objet_id = ?1 AND modele_cle = 'oracle_confirmation'
      ORDER BY created_at DESC LIMIT 1`).bind(id),
  ]);
  const a = achat.results[0] as (CommandeLue & Record<string, unknown>) | undefined;
  if (!a) return null;
  const nom = `${a.prenom} ${a.nom}`.trim();
  const facturation = a.facturation_adresse
    ? etiquette(a.facturation_nom?.trim() || nom, adresseDeFacturation(a))
    : null;
  const journal: Mouvement[] = (mouvements.results as Record<string, unknown>[]).map((x) => ({
    geste: x.geste as Mouvement['geste'], numeroSuivi: (x.numero_suivi as string | null) ?? null, le: Number(x.created_at),
  }));
  // Une commande expédiée avant le journal (lot 10) : son expédition s'en déduit.
  if (journal.length === 0 && a.expediee_le !== null) journal.push({ geste: 'expediee', numeroSuivi: null, le: Number(a.expediee_le) });
  const etatConfirmation = (confirmation.results[0] as { etat?: string } | undefined)?.etat ?? null;
  return {
    id: a.id, statut: a.statut, test: Number(a.test) === 1, prenom: a.prenom, nom: a.nom, email: a.email, telephone: a.telephone,
    quantite: Number(a.quantite), prixCentimes: Number(a.prix_centimes), portCentimes: Number(a.port_centimes),
    montantCentimes: Number(a.montant_centimes),
    livraison: etiquette(nom, a), facturation,
    creeeLe: Number(a.created_at), payeeLe: a.payee_le === null ? null : Number(a.payee_le),
    expedieeLe: a.expediee_le === null ? null : Number(a.expediee_le), annuleeLe: a.annulee_le === null ? null : Number(a.annulee_le),
    numeroSuivi: (a.numero_suivi as string | null) ?? null,
    stancerPaiementId: a.stancer_paiement_id,
    confirmationEnvoyee: etatConfirmation === 'fait',
    facture: a.facture_qonto_id && !a.facture_qonto_id.startsWith('en_cours:')
      ? { id: a.facture_qonto_id, numero: a.facture_qonto_numero, creeeLe: a.facture_creee_le === null ? null : Number(a.facture_creee_le) }
      : null,
    fiche: a.fiche_id ? {
      id: String(a.fiche_id), prenom: String(a.fiche_prenom), nom: String(a.fiche_nom), civilite: (a.fiche_civilite as string | null) ?? null,
      email: (a.fiche_email as string | null) ?? null, telephone: (a.fiche_telephone as string | null) ?? null,
      creeeLe: Number(a.fiche_creee_le), creeeParLaCommande: Number(a.fiche_creee) === 1,
      seances: Number((seances.results[0] as { n: number }).n),
    } : null,
    journal,
  };
};

export const MESSAGE_EXPEDITION_IMPOSSIBLE = 'Seule une commande payée peut être marquée expédiée.';
export const MESSAGE_ANNULATION_IMPOSSIBLE = 'Seule une commande en attente de paiement peut être annulée.';

/** Le dernier geste du journal : un geste rejoué dans la même milliseconde ne s'y écrit pas deux fois. */
const dernierGeste = '(SELECT geste FROM achats_mouvements WHERE achat_id = ?2 ORDER BY created_at DESC, rowid DESC LIMIT 1)';

export const MESSAGE_REMISE_IMPOSSIBLE = 'Seule une commande expédiée peut être remise « à expédier ».';

/**
 * « Marquer expédiée » : une commande payée, avec son numéro de suivi s'il est donné.
 * Rejouée, rien ne change. Rien ne part vers la personne (lot 10) ; le journal note le geste.
 */
export const marquerExpediee = async (db: D1Database, id: string, maintenant: number, numeroSuivi: string | null = null) => {
  const [r] = await db.batch([
    db.prepare(`
      UPDATE achats SET statut = 'expediee', expediee_le = ?2, numero_suivi = COALESCE(?3, numero_suivi), updated_at = ?2
      WHERE id = ?1 AND statut = 'payee'`).bind(id, maintenant, numeroSuivi),
    db.prepare(`
      INSERT INTO achats_mouvements (id, achat_id, geste, numero_suivi, created_at, updated_at)
      SELECT ?1, ?2, 'expediee', ?3, ?4, ?4 WHERE EXISTS (SELECT 1 FROM achats WHERE id = ?2 AND statut = 'expediee' AND expediee_le = ?4)
        AND ${dernierGeste} IS NOT 'expediee'`)
      .bind(newId(), id, numeroSuivi, maintenant),
  ]);
  if (r.meta.changes === 1) return;
  const deja = await db.prepare("SELECT 1 AS un FROM achats WHERE id = ?1 AND statut = 'expediee'").bind(id).first();
  if (!deja) throw new Refus(MESSAGE_EXPEDITION_IMPOSSIBLE, 409);
};

/**
 * « Remettre “à expédier” » (lot 10) : une erreur de clic se répare. Sans confirmation, et
 * rien ne part vers la personne. Le numéro de suivi reste ; le journal note le geste.
 */
export const remettreAExpedier = async (db: D1Database, id: string, maintenant: number) => {
  const [r] = await db.batch([
    db.prepare(`
      UPDATE achats SET statut = 'payee', expediee_le = NULL, updated_at = ?2 WHERE id = ?1 AND statut = 'expediee'`).bind(id, maintenant),
    db.prepare(`
      INSERT INTO achats_mouvements (id, achat_id, geste, numero_suivi, created_at, updated_at)
      SELECT ?1, ?2, 'remise_a_expedier', NULL, ?3, ?3 WHERE EXISTS (SELECT 1 FROM achats WHERE id = ?2 AND statut = 'payee' AND updated_at = ?3)
        AND ${dernierGeste} IS NOT 'remise_a_expedier'`)
      .bind(newId(), id, maintenant),
  ]);
  if (r.meta.changes !== 1) throw new Refus(MESSAGE_REMISE_IMPOSSIBLE, 409);
};

/** Annuler une commande dont le paiement n'est jamais venu : elle quitte la liste des attentes. */
export const annulerCommande = async (db: D1Database, id: string, maintenant: number) => {
  const r = await db.prepare(`
    UPDATE achats SET statut = 'annulee', annulee_le = ?2, updated_at = ?2 WHERE id = ?1 AND statut = 'en_attente'`)
    .bind(id, maintenant).run();
  if (r.meta.changes !== 1) throw new Refus(MESSAGE_ANNULATION_IMPOSSIBLE, 409);
};
