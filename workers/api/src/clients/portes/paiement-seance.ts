/**
 * Payer une séance par le lien reçu (contrat §3.4 ; SPEC §14.6.6).
 *
 * Le lien porte un jeton `paiement` signé par gestion : il n'ouvre que le
 * paiement de cette séance, à cette version de ses liens. Le voir ne le
 * consomme pas ; c'est l'état de la séance — payée, annulée — qui dit s'il
 * sert encore.
 *
 *   - `ouvrirPaiementSeance` — `POST /v1/paiement-seance` : le libellé, le
 *     montant, et l'adresse de paiement de Stancer — créée à l'instant par
 *     gestion s'il le faut (v3.11 : sans intermédiaire). La fiche sans adresse la donne
 *     d'abord (`adresse_requise`) : Qonto ne facturerait pas sans elle.
 *   - `adressePaiementSeance` — `POST /v1/paiement-seance/adresse` : l'adresse
 *     de facturation, dans les champs vides de la fiche seulement.
 *   - `etatPaiementSeance` — `POST /v1/paiement-seance/etat` : au retour de
 *     Stancer, gestion relit le paiement chez Stancer et décide.
 *
 * **La séance ne passe à « payée » que lorsque gestion a vérifié, chez
 * Stancer, ce paiement-là et son montant** (contrat §3.4) — jamais sur la
 * seule foi du retour de la page.
 *
 * Rien d'autre n'est rendu : ni le nom, ni les autres séances de la personne.
 */
import {
  refuser, invalide, valider, champPiegeRempli, paiementSeance as schemaPaiement, etatPaiementSeance as schemaEtat,
  adressePaiementSeance as schemaAdresse, type Reponse,
} from '@luminose/contrat';
import type { Env } from '../../env';
import { baseClients, clientsReliee } from '../base';
import { verifierJeton } from '../jetons';
import { seancePayable, lienDePaiement } from '../paiements';
import { preparerPaiement, verifierPaiement, facturerApresPaiement, RELECTURE_ECHOUE_H } from '../stancer';
import { libelleDePaiement, dateLongue } from '../../stancer-libelle';
import { StancerRefuse } from '../../stancer-api';

const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";
const JOUR = 24 * 3_600_000;
/** Au-delà, on cesse de créer des paiements pour une même séance : Florent regarde. */
export const CREATIONS_MAX = 5;

type Reception = { reponse: Reponse; suite: () => Promise<void> };
const RIEN = async () => {};

type Lue = {
  id: string; statut: string; etat_paiement: string; montant_centimes: number; debut: number; liens_version: number; type: string | null;
  client_id: string | null; prenom: string | null; nom: string | null; email: string | null; stancer_customer_id: string | null;
  identite_recue: string | null;
  /** 1 : la séance a une fiche, et cette fiche n'a aucune adresse — Qonto ne facturerait pas (§14.6.6). */
  sans_adresse: number;
  /** Le mode de la séance, sinon le lieu de son type : `sur_place`, `visio`, `appel`, `visio_ou_appel`. */
  lieu: string | null;
};
type Tentative = { id: string; reference: string; statut: string; montant_centimes: number; url_paiement: string | null; created_at: number; n: number };

/**
 * UNE lecture groupée : l'interrupteur, la séance et sa fiche, sa dernière
 * tentative Stancer (une réussie d'abord) et leur nombre. Le jeton est vérifié
 * avant : faux, échu ou d'un autre usage, rien n'est lu.
 */
const lire = async (env: Env, jeton: string, maintenant: number) => {
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  const contenu = await verifierJeton(env, jeton, 'paiement', maintenant);
  const db = baseClients(env);
  const seanceId = contenu?.objet ?? '';
  const [reglage, seances, tentatives] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`
      SELECT s.id, s.statut, s.etat_paiement, s.montant_centimes, s.debut, s.liens_version, s.identite_recue, t.libelle AS type,
        COALESCE(s.mode, t.lieu) AS lieu,
        c.id AS client_id, c.prenom, c.nom, c.email, c.stancer_customer_id,
        (c.id IS NOT NULL AND COALESCE(TRIM(c.adresse), '') = '' AND COALESCE(TRIM(c.code_postal), '') = ''
          AND COALESCE(TRIM(c.ville), '') = '') AS sans_adresse
      FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id
      WHERE s.id = ?1`).bind(seanceId),
    db.prepare(`
      SELECT id, reference, statut, montant_centimes, url_paiement, created_at,
        (SELECT COUNT(*) FROM paiements q WHERE q.seance_id = ?1 AND q.prestataire = 'stancer') AS n
      FROM paiements WHERE seance_id = ?1 AND prestataire = 'stancer'
      ORDER BY (statut = 'reussi') DESC, created_at DESC LIMIT 1`).bind(seanceId),
  ]);
  const ouverte = Number((reglage.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) === 1;
  const s = seances.results?.[0] as Lue | undefined;
  // Un jeton d'une ancienne version des liens (révoqué), ou une séance annulée : le même refus.
  const valable = !!contenu && !!s && Number(s.liens_version) === contenu.version && s.statut !== 'annulee';
  const t = (tentatives.results?.[0] as Tentative | undefined) ?? null;
  return { db, ouverte, seance: valable ? s! : null, tentative: t, essais: Number(t?.n ?? 0) };
};

const libelleDe = (s: Lue) => `${s.type ?? 'Séance'} du ${dateLongue(Number(s.debut))}`.slice(0, 200);

/** Ni guillemet double ni barre oblique inverse dans ce qui part chez Stancer : un libellé, pas du code. */
const net = (t: string) => t.replace(/["\\]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Créer le paiement de la séance chez Stancer, et rendre son adresse. Le
 * retour porte le jeton après le « # » : la page le relit sans rien garder
 * dans le navigateur. L'échéance du jeton est arrondie au jour, pour qu'une
 * seconde demande le même jour soit la même pour Stancer (clé d'idempotence).
 * `null` : trop d'essais, ou personne à qui rattacher le paiement.
 */
const creer = async (env: Env, l: Awaited<ReturnType<typeof lire>>, s: Lue, maintenant: number): Promise<string | null> => {
  if (l.essais >= CREATIONS_MAX) return null;
  let recue: { prenom?: string; nom?: string; email?: string } = {};
  try { recue = JSON.parse(String(s.identite_recue ?? '{}')); } catch { /* sans identité reçue */ }
  const nom = net(`${s.prenom ?? recue.prenom ?? ''} ${s.nom ?? recue.nom ?? ''}`);
  const email = String(s.email ?? recue.email ?? '').trim();
  if (!nom || !email) return null;
  const lien = await lienDePaiement(env, s.id, Number(s.liens_version), Math.floor(maintenant / JOUR) * JOUR);
  if (!lien) throw new Error('incident: page_paiement_absente');
  const retour = new URL(lien);
  retour.searchParams.set('retour', 'stancer');
  const p = await preparerPaiement(env, l.db, {
    seanceId: s.id, inscriptionId: null, clientId: s.client_id, stancerClientId: s.stancer_customer_id, nom, email,
    montantCentimes: Number(s.montant_centimes), description: libelleDePaiement({ sorte: 'seance', type: s.type, debut: Number(s.debut), nom }),
    commande: s.id.replace(/[^A-Za-z0-9]/g, ''), retour: retour.toString(), essai: l.essais,
  }, maintenant);
  return p.url;
};

/** `POST /v1/paiement-seance`. */
export const ouvrirPaiementSeance = async (env: Env, envoi: unknown, maintenant: number): Promise<Reception> => {
  const v = valider(schemaPaiement, envoi);
  if (!v.valide) return { reponse: v.refus, suite: RIEN };
  const l = await lire(env, v.donnees.jeton, maintenant);
  if (!l.ouverte) return { reponse: refuser('ferme'), suite: RIEN };
  const s = l.seance;
  if (!s) return { reponse: refuser('lien_invalide'), suite: RIEN };
  // `sur_place` : la page n'y demande pas le pays de l'adresse, la France (Florent, 07/12/2026).
  const base = { ok: true as const, libelle: libelleDe(s), adresse_requise: Number(s.sans_adresse) === 1, sur_place: s.lieu === 'sur_place' };

  if (s.etat_paiement === 'payee' || l.tentative?.statut === 'reussi') {
    return { reponse: { ...base, montant_centimes: Math.max(1, Number(l.tentative?.montant_centimes ?? s.montant_centimes)), paiement: 'recu' }, suite: RIEN };
  }
  if (!seancePayable(s)) return { reponse: refuser('lien_invalide'), suite: RIEN };
  const montant = Number(s.montant_centimes);
  // L'adresse d'abord : la page la demande, puis rouvre le paiement.
  if (base.adresse_requise) return { reponse: { ...base, montant_centimes: montant, paiement: 'en_preparation' }, suite: RIEN };

  // Une tentative prête, du montant d'aujourd'hui : la page y envoie la personne.
  if (l.tentative?.statut === 'cree' && l.tentative.url_paiement && Number(l.tentative.montant_centimes) === montant) {
    return { reponse: { ...base, montant_centimes: montant, paiement: 'pret', url_paiement: l.tentative.url_paiement }, suite: RIEN };
  }
  let url: string | null;
  try {
    url = await creer(env, l, s, maintenant);
  } catch (e) {
    // Stancer refuse une donnée (13/12/2026) : Florent est alerté, la page dit d'appeler.
    if (e instanceof StancerRefuse) return { reponse: refuser('ferme'), suite: RIEN };
    throw e;
  }
  // Sans paiement possible, la page dit d'appeler Florent : la même réponse qu'une porte coupée.
  if (!url) return { reponse: refuser('ferme'), suite: RIEN };
  return { reponse: { ...base, montant_centimes: montant, paiement: 'pret', url_paiement: url }, suite: RIEN };
};

/** `POST /v1/paiement-seance/etat`. */
export const etatPaiementSeance = async (env: Env, envoi: unknown, maintenant: number): Promise<Reception> => {
  const v = valider(schemaEtat, envoi);
  if (!v.valide) return { reponse: v.refus, suite: RIEN };
  const l = await lire(env, v.donnees.jeton, maintenant);
  if (!l.ouverte) return { reponse: refuser('ferme'), suite: RIEN };
  const s = l.seance;
  if (!s) return { reponse: refuser('lien_invalide'), suite: RIEN };
  const t = l.tentative;
  if (t?.statut === 'reussi' || s.etat_paiement === 'payee') {
    return { reponse: { ok: true, paiement: 'recu', montant_centimes: Number(t?.montant_centimes ?? s.montant_centimes) }, suite: RIEN };
  }
  // Une carte refusée peut être suivie d'une autre, sur la même page Stancer : une tentative
  // manquée récente se relit encore (revue du 19/12/2026).
  const relire = t?.statut === 'echoue' && Number(t.created_at) > maintenant - RELECTURE_ECHOUE_H * 3_600_000;
  if (!t || (t.statut === 'echoue' && !relire) || t.statut === 'rembourse') {
    return { reponse: { ok: true, paiement: t ? 'echoue' : 'en_cours', montant_centimes: Number(s.montant_centimes) }, suite: RIEN };
  }
  // Pas encore tranché : gestion relit Stancer, maintenant.
  const r = await verifierPaiement(env, l.db, { id: t.id, reference: t.reference, seance_id: s.id }, maintenant);
  const paiement = r.etat === 'reussi' ? 'recu' : r.etat === 'echoue' ? 'echoue' : 'en_cours';
  return {
    reponse: { ok: true, paiement, montant_centimes: Number(t.montant_centimes) },
    // La facture de la séance payée : tout de suite si elle est passée, sinon à sa fin.
    suite: r.seancePayee ? () => facturerApresPaiement(env, l.db, r.seancePayee!) : RIEN,
  };
};

/**
 * `POST /v1/paiement-seance/adresse` (contrat §3.4) : l'adresse de facturation
 * d'une fiche qui n'en a pas. **Elle ne remplit que des champs vides** (§14.4 :
 * la porte ne modifie jamais une fiche existante) — dans une seule
 * instruction, si bien qu'un rejeu, ou une fiche complétée entre-temps par
 * Florent, n'écrit rien. La page rouvre ensuite le paiement.
 */
export const adressePaiementSeance = async (env: Env, envoi: unknown, maintenant: number): Promise<Reception> => {
  if (champPiegeRempli(envoi)) return { reponse: invalide(), suite: RIEN };
  const v = valider(schemaAdresse, envoi);
  if (!v.valide) return { reponse: v.refus, suite: RIEN };
  const a = v.donnees;
  const l = await lire(env, a.jeton, maintenant);
  if (!l.ouverte) return { reponse: refuser('ferme'), suite: RIEN };
  const s = l.seance;
  if (!s || !seancePayable(s) || s.etat_paiement === 'payee' || l.tentative?.statut === 'reussi') {
    return { reponse: refuser('lien_invalide'), suite: RIEN };
  }
  await l.db.prepare(`
    UPDATE clients SET adresse = ?2, code_postal = ?3, ville = ?4, pays = COALESCE(NULLIF(TRIM(pays), ''), ?5), updated_at = ?6
    WHERE id = (SELECT client_id FROM seances WHERE id = ?1)
      AND COALESCE(TRIM(adresse), '') = '' AND COALESCE(TRIM(code_postal), '') = '' AND COALESCE(TRIM(ville), '') = ''`)
    .bind(s.id, a.adresse.trim(), a.code_postal.trim(), a.ville.trim(), a.pays, maintenant).run();
  return { reponse: { ok: true, paiement: 'en_preparation' }, suite: RIEN };
};
