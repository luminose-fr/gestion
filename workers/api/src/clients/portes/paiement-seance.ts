/**
 * Payer une séance par le lien reçu (contrat §3.4 ; SPEC §14.6.6).
 *
 * Le lien porte un jeton `paiement` signé par gestion : il n'ouvre que le
 * paiement de cette séance, à cette version de ses liens. Le voir ne le
 * consomme pas ; c'est l'état de la séance — payée, annulée — qui dit s'il
 * sert encore.
 *
 *   - `ouvrirPaiementSeance` — `POST /v1/paiement-seance` : le libellé, le
 *     montant, et l'adresse de Stancer quand Make l'a rendue. Sinon
 *     `en_preparation` : l'ordre de création est inscrit (une fois), remis à
 *     Make dans la suite, et la page redemande après quelques secondes.
 *   - `etatPaiementSeance` — `POST /v1/paiement-seance/etat` : au retour de
 *     Stancer. Tant que le paiement n'est pas tranché, un ordre de
 *     vérification part (au plus un par intervalle) et la page redemande.
 *
 * **La séance ne passe à « payée » que lorsque gestion a fait vérifier, chez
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
import { seancePayable } from '../paiements';
import { ordresDe, inscrireCreation, inscrireVerification, remettreOrdresStancer, CREATIONS_MAX, VERIFICATIONS_MAX } from '../stancer';

const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";

type Reception = { reponse: Reponse; suite: () => Promise<void> };
const RIEN = async () => {};

type Lue = {
  id: string; statut: string; etat_paiement: string; montant_centimes: number; debut: number; liens_version: number; type: string | null;
  /** 1 : la séance a une fiche, et cette fiche n'a aucune adresse — Qonto ne facturerait pas (§14.6.6). */
  sans_adresse: number;
};
type Tentative = { id: string; statut: string; montant_centimes: number; url_paiement: string | null };

const jourLong = (instant: number) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' }).format(instant);

/**
 * UNE lecture groupée : l'interrupteur, la séance, sa dernière tentative
 * Stancer (une réussie d'abord), ses ordres de création. Le jeton est vérifié
 * avant : faux, échu ou d'un autre usage, rien n'est lu.
 */
const lire = async (env: Env, jeton: string, maintenant: number) => {
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  const contenu = await verifierJeton(env, jeton, 'paiement', maintenant);
  const db = baseClients(env);
  const seanceId = contenu?.objet ?? '';
  const [reglage, seances, tentatives, creations] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`
      SELECT s.id, s.statut, s.etat_paiement, s.montant_centimes, s.debut, s.liens_version, t.libelle AS type,
        (c.id IS NOT NULL AND COALESCE(TRIM(c.adresse), '') = '' AND COALESCE(TRIM(c.code_postal), '') = ''
          AND COALESCE(TRIM(c.ville), '') = '') AS sans_adresse
      FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id
      WHERE s.id = ?1`).bind(seanceId),
    db.prepare(`
      SELECT id, statut, montant_centimes, url_paiement FROM paiements
      WHERE seance_id = ?1 AND prestataire = 'stancer'
      ORDER BY (statut = 'reussi') DESC, created_at DESC LIMIT 1`).bind(seanceId),
    ordresDe(db, 'paiement.stancer.creer', seanceId),
  ]);
  const ouverte = Number((reglage.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) === 1;
  const s = seances.results?.[0] as Lue | undefined;
  // Un jeton d'une ancienne version des liens (révoqué), ou une séance annulée : le même refus.
  const valable = !!contenu && !!s && Number(s.liens_version) === contenu.version && s.statut !== 'annulee';
  return {
    db, ouverte, seance: valable ? s! : null,
    tentative: (tentatives.results?.[0] as Tentative | undefined) ?? null,
    creations: creations.results?.[0] as { n: number; en_cours: number },
  };
};

const libelleDe = (s: Lue) => `${s.type ?? 'Séance'} du ${jourLong(Number(s.debut))}`.slice(0, 200);

/** `POST /v1/paiement-seance`. */
export const ouvrirPaiementSeance = async (env: Env, envoi: unknown, maintenant: number): Promise<Reception> => {
  const v = valider(schemaPaiement, envoi);
  if (!v.valide) return { reponse: v.refus, suite: RIEN };
  const l = await lire(env, v.donnees.jeton, maintenant);
  if (!l.ouverte) return { reponse: refuser('ferme'), suite: RIEN };
  const s = l.seance;
  if (!s) return { reponse: refuser('lien_invalide'), suite: RIEN };
  const base = { ok: true as const, libelle: libelleDe(s), adresse_requise: Number(s.sans_adresse) === 1 };

  if (s.etat_paiement === 'payee' || l.tentative?.statut === 'reussi') {
    return { reponse: { ...base, montant_centimes: Math.max(1, Number(l.tentative?.montant_centimes ?? s.montant_centimes)), paiement: 'recu' }, suite: RIEN };
  }
  if (!seancePayable(s)) return { reponse: refuser('lien_invalide'), suite: RIEN };
  const montant = Number(s.montant_centimes);

  // Une tentative prête, du montant d'aujourd'hui : la page y envoie la personne.
  if (l.tentative?.statut === 'cree' && l.tentative.url_paiement && Number(l.tentative.montant_centimes) === montant) {
    return { reponse: { ...base, montant_centimes: montant, paiement: 'pret', url_paiement: l.tentative.url_paiement }, suite: RIEN };
  }

  // Sinon, la créer — une fois : un ordre en cours suffit. Après trop d'essais, on attend Florent.
  const reponse: Reponse = { ...base, montant_centimes: montant, paiement: 'en_preparation' };
  // L'adresse d'abord : la page la demande, et c'est son envoi qui lance le paiement.
  if (base.adresse_requise) return { reponse, suite: RIEN };
  return preparer(env, l, s, maintenant, reponse);
};

/** Inscrire l'ordre de création chez Stancer (une fois), et le remettre à Make après la réponse. */
const preparer = async (
  env: Env, l: Awaited<ReturnType<typeof lire>>, s: Lue, maintenant: number, reponse: Reponse,
): Promise<Reception> => {
  if (Number(l.creations.en_cours) > 0) {
    return { reponse, suite: async () => { await remettreOrdresStancer(env, Date.now(), 1, await ordreEnCours(l.db, s.id)); } };
  }
  if (Number(l.creations.n) >= CREATIONS_MAX) return { reponse, suite: RIEN };
  await inscrireCreation(l.db, s.id, Number(l.creations.n), maintenant).run();
  return { reponse, suite: async () => { await remettreOrdresStancer(env, Date.now(), 1, await ordreEnCours(l.db, s.id)); } };
};

/** L'ordre de création en cours d'une séance, pour le remettre seul. */
const ordreEnCours = async (db: D1Database, seanceId: string): Promise<string | undefined> =>
  (await db.prepare(`SELECT id FROM ordres WHERE sorte = 'paiement.stancer.creer' AND objet_id = ?1 AND etat IN ('prevu', 'confie_a_make')
    ORDER BY created_at DESC LIMIT 1`).bind(seanceId).first<{ id: string }>())?.id ?? '';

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
  if (!t || t.statut === 'echoue' || t.statut === 'rembourse') {
    return { reponse: { ok: true, paiement: t ? 'echoue' : 'en_cours', montant_centimes: Number(s.montant_centimes) }, suite: RIEN };
  }
  // Pas encore tranché : faire relire Stancer — au plus une fois par intervalle, et un nombre borné de fois.
  const reponse: Reponse = { ok: true, paiement: 'en_cours', montant_centimes: Number(t.montant_centimes) };
  const verifs = await ordresDe(l.db, 'paiement.stancer.verifier', t.id).first<{ n: number; en_cours: number }>();
  if (Number(verifs?.n ?? 0) >= VERIFICATIONS_MAX) return { reponse, suite: RIEN };
  const ecrit = await inscrireVerification(l.db, t.id, Number(verifs?.n ?? 0), maintenant).run();
  return {
    reponse,
    suite: async () => {
      if ((ecrit.meta.changes ?? 0) === 0 && Number(verifs?.en_cours ?? 0) === 0) return;
      const o = await l.db.prepare(`SELECT id FROM ordres WHERE sorte = 'paiement.stancer.verifier' AND objet_id = ?1
        AND etat IN ('prevu', 'confie_a_make') ORDER BY created_at DESC LIMIT 1`).bind(t.id).first<{ id: string }>();
      if (o) await remettreOrdresStancer(env, Date.now(), 1, o.id);
    },
  };
};

/**
 * `POST /v1/paiement-seance/adresse` (contrat §3.4) : l'adresse de facturation
 * d'une fiche qui n'en a pas, puis le paiement se prépare. **Elle ne remplit que
 * des champs vides** (§14.4 : la porte ne modifie jamais une fiche existante) —
 * dans une seule instruction, si bien qu'un rejeu, ou une fiche complétée
 * entre-temps par Florent, n'écrit rien. La clé de l'envoi n'est pas rangée :
 * l'écriture est sans effet la seconde fois, et la réponse est la même.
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
  return preparer(env, l, s, maintenant, { ok: true, paiement: 'en_preparation' });
};
