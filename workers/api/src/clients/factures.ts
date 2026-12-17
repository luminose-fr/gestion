/**
 * La facture brouillon d'une séance, dans Qonto (décision du 29/11/2026).
 *
 * L'ancienne automatisation la créait quand Stancer confirmait un paiement ; les séances payées
 * autrement — espèces, virement, carte au terminal — n'en avaient pas. Florent
 * la demande depuis l'écran de la séance : gestion lit la séance et la fiche,
 * appelle Qonto, et range l'identifiant de la facture sur la séance.
 *
 * Écart assumé à la règle 9 du §14.2 (« Gestion décide, un service exécute ») : ici
 * Florent attend la réponse à l'écran, et l'ancienne automatisation n'avait rien à qui
 * remettre un ordre `facture.qonto.creer`. SPEC §15.3 le dit.
 *
 * Une facture ne se crée qu'une fois : la séance est PRISE avant l'appel, par
 * une écriture conditionnelle (`facture_qonto_id = 'en_cours:<instant>'`) —
 * un double clic n'appelle qu'une fois. Une prise restée en plan (le Worker
 * tombé pendant l'appel) se reprend après deux minutes.
 *
 * Requêtes D1 : une lecture, une prise, une écriture finale (ou la levée de la
 * prise sur un échec). Trois, quel que soit le volume.
 */
import { isoDeParis, lireMiseEnPage } from '@luminose/pratique';
import type { Env } from '../env';
import { Refus } from '../refus';
import { resolveApiKey } from '../keys';
import { clientQonto, connexionQonto, creerFactureBrouillon, ibanDeLOrganisation, ligneDeStage } from '../qonto';
import { dates } from './messages-inscriptions';
import { CLE_MISE_EN_PAGE } from './messages';

export const PRISE_EXPIREE_MS = 2 * 60_000;

export const MESSAGE_SEANCE_INTROUVABLE = 'Cette séance n’existe pas.';
export const MESSAGE_SANS_FICHE = 'Cette séance n’est rattachée à aucune fiche : rattachez-la avant de la facturer.';
export const MESSAGE_SANS_MONTANT = 'Cette séance n’a pas de montant : il n’y a rien à facturer.';
export const MESSAGE_NON_FACTURABLE = 'Une séance offerte ou annulée ne se facture pas.';
export const MESSAGE_DEJA_FACTUREE = 'Cette séance a déjà sa facture dans Qonto.';
export const MESSAGE_FACTURE_EN_COURS = 'La facture de cette séance est en train de se créer.';

type Lue = {
  client_id: string | null; debut: number; etat_paiement: string; montant_centimes: number;
  facture_qonto_id: string | null; facture_paiement: string | null;
  prenom: string | null; nom: string | null; email: string | null; adresse: string | null;
  code_postal: string | null; ville: string | null; pays: string | null; qonto_client_id: string | null;
};

/** La condition de la prise : libre, ou prise depuis plus de deux minutes. `?2` : l'instant. */
const LIBRE = `(facture_qonto_id IS NULL OR (facture_qonto_id LIKE 'en_cours:%'
  AND CAST(substr(facture_qonto_id, 10) AS INTEGER) < ?2 - ${PRISE_EXPIREE_MS}))`;

export type FactureCreee = { id: string; numero: string | null; bacASable: boolean };

/**
 * L'IBAN des factures est celui des virements (Florent, 17/12/2026) : un seul, saisi dans
 * Réglages › Coordonnées et habillage. Qonto l'imprime s'il est l'un des comptes de
 * l'organisation ; sinon, ou s'il manque, la facture porte le compte principal.
 */
export const ibanDesCoordonnees = async (db: D1Database): Promise<string | undefined> => {
  const lue = await db.prepare(`
    SELECT corps FROM messages_modeles
    WHERE cle = ?1 AND canal = 'email' AND cible = 'commun' AND deleted_at IS NULL ORDER BY version DESC LIMIT 1`)
    .bind(CLE_MISE_EN_PAGE).first<{ corps: string }>();
  return lireMiseEnPage(lue?.corps).iban || undefined;
};

export const creerFactureDeSeance = async (env: Env, db: D1Database, seanceId: string, maintenant: number): Promise<FactureCreee> => {
  const s = await db.prepare(`
    SELECT s.client_id, s.debut, s.etat_paiement, s.montant_centimes, s.facture_qonto_id,
      (SELECT p.facture_qonto_id FROM paiements p WHERE p.seance_id = s.id AND p.facture_qonto_id IS NOT NULL LIMIT 1) AS facture_paiement,
      c.prenom, c.nom, c.email, c.adresse, c.code_postal, c.ville, c.pays, c.qonto_client_id
    FROM seances s LEFT JOIN clients c ON c.id = s.client_id
    WHERE s.id = ?1`).bind(seanceId).first<Lue>();
  if (!s) throw new Refus(MESSAGE_SEANCE_INTROUVABLE, 404);
  if (s.facture_paiement || (s.facture_qonto_id && !s.facture_qonto_id.startsWith('en_cours:'))) throw new Refus(MESSAGE_DEJA_FACTUREE, 409);
  if (!s.client_id || s.prenom === null) throw new Refus(MESSAGE_SANS_FICHE, 409);
  if (s.etat_paiement === 'offerte' || s.etat_paiement === 'annulee') throw new Refus(MESSAGE_NON_FACTURABLE, 409);
  if (!(s.montant_centimes > 0)) throw new Refus(MESSAGE_SANS_MONTANT, 409);

  // Avant toute prise : la clé et l'environnement. Un refus ici ne laisse rien.
  const cx = connexionQonto(env, await resolveApiKey(env, 'qonto'));

  // La prise se lie comme un texte déjà composé : un nombre concaténé en SQL
  // ressortirait en réel (« 1795…159.0 ») et ne se retrouverait plus.
  const jeton = `en_cours:${maintenant}`;
  const prise = await db.prepare(`
    UPDATE seances SET facture_qonto_id = ?3, updated_at = ?2
    WHERE id = ?1 AND ${LIBRE}
      AND NOT EXISTS (SELECT 1 FROM paiements p WHERE p.seance_id = seances.id AND p.facture_qonto_id IS NOT NULL)`)
    .bind(seanceId, maintenant, jeton).run();
  if (prise.meta.changes !== 1) {
    throw new Refus(s.facture_qonto_id?.startsWith('en_cours:') ? MESSAGE_FACTURE_EN_COURS : MESSAGE_DEJA_FACTUREE, 409);
  }

  try {
    const [iban, client] = await Promise.all([
      ibanDeLOrganisation(cx, await ibanDesCoordonnees(db)),
      clientQonto(cx, s.qonto_client_id, {
        prenom: s.prenom, nom: s.nom ?? '', email: s.email, adresse: s.adresse,
        codePostal: s.code_postal, ville: s.ville, pays: s.pays,
      }),
    ]);
    const facture = await creerFactureBrouillon(cx, {
      clientId: client.id, iban, jour: isoDeParis(maintenant).slice(0, 10),
      prestation: isoDeParis(s.debut).slice(0, 10), ttcCentimes: s.montant_centimes,
    });
    await db.batch([
      db.prepare(`
        UPDATE seances SET facture_qonto_id = ?2, facture_qonto_numero = ?3, facture_creee_le = ?4, updated_at = ?4
        WHERE id = ?1 AND facture_qonto_id = ?5`).bind(seanceId, facture.id, facture.numero, maintenant, jeton),
      ...(client.nouveau
        ? [db.prepare('UPDATE clients SET qonto_client_id = ?2, updated_at = ?3 WHERE id = ?1').bind(s.client_id, client.id, maintenant)]
        : []),
    ]);
    return { ...facture, bacASable: cx.bacASable };
  } catch (e) {
    // Rien n'a été créé chez Qonto, ou on ne le sait pas : la séance redevient libre.
    await db.prepare('UPDATE seances SET facture_qonto_id = NULL, updated_at = ?2 WHERE id = ?1 AND facture_qonto_id = ?3')
      .bind(seanceId, maintenant, jeton).run();
    throw e;
  }
};

// ─── La facture d'un stage (02/12/2026) ─────────────────────────────────────

export const MESSAGE_INSCRIPTION_INTROUVABLE = 'Cette inscription n’existe pas.';
export const MESSAGE_INSCRIPTION_SANS_FICHE = 'Cette inscription n’est rattachée à aucune fiche : rattachez-la avant de la facturer.';
export const MESSAGE_INSCRIPTION_NON_PAYEE = 'Aucun paiement n’est enregistré pour cette inscription : il n’y a rien à facturer.';
export const MESSAGE_INSCRIPTION_ANNULEE = 'Une inscription annulée ne se facture pas.';

type InscriptionLue = Omit<Lue, 'debut' | 'etat_paiement' | 'montant_centimes' | 'facture_paiement'> & {
  statut: string; paye: number; evenement_nom: string; evenement_debut: number; evenement_fin: number | null; evenement_ville: string | null;
};

/**
 * La facture brouillon d'un stage, du montant RÉELLEMENT payé (code promo
 * déduit), comme celle d'une séance : la même prise, le même client Qonto, la
 * même TVA ; la ligne porte le nom du stage et ses dates. Trois requêtes D1.
 */
export const creerFactureDInscription = async (env: Env, db: D1Database, inscriptionId: string, maintenant: number): Promise<FactureCreee> => {
  const i = await db.prepare(`
    SELECT i.client_id, i.statut, i.facture_qonto_id,
      COALESCE((SELECT SUM(p.montant_centimes) FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi'), 0) AS paye,
      e.nom AS evenement_nom, e.debut AS evenement_debut, e.fin AS evenement_fin, e.ville AS evenement_ville,
      c.prenom, c.nom, c.email, c.adresse, c.code_postal, c.ville, c.pays, c.qonto_client_id
    FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id LEFT JOIN clients c ON c.id = i.client_id
    WHERE i.id = ?1`).bind(inscriptionId).first<InscriptionLue>();
  if (!i) throw new Refus(MESSAGE_INSCRIPTION_INTROUVABLE, 404);
  if (i.facture_qonto_id && !i.facture_qonto_id.startsWith('en_cours:')) throw new Refus(MESSAGE_DEJA_FACTUREE_STAGE, 409);
  if (!i.client_id || i.prenom === null) throw new Refus(MESSAGE_INSCRIPTION_SANS_FICHE, 409);
  if (i.statut === 'annulee') throw new Refus(MESSAGE_INSCRIPTION_ANNULEE, 409);
  if (!(Number(i.paye) > 0)) throw new Refus(MESSAGE_INSCRIPTION_NON_PAYEE, 409);

  const cx = connexionQonto(env, await resolveApiKey(env, 'qonto'));
  const jeton = `en_cours:${maintenant}`;
  const prise = await db.prepare(`UPDATE inscriptions SET facture_qonto_id = ?3, updated_at = ?2 WHERE id = ?1 AND ${LIBRE}`)
    .bind(inscriptionId, maintenant, jeton).run();
  if (prise.meta.changes !== 1) {
    throw new Refus(i.facture_qonto_id?.startsWith('en_cours:') ? MESSAGE_FACTURE_EN_COURS_STAGE : MESSAGE_DEJA_FACTUREE_STAGE, 409);
  }

  try {
    const [iban, client] = await Promise.all([
      ibanDeLOrganisation(cx, await ibanDesCoordonnees(db)),
      clientQonto(cx, i.qonto_client_id, {
        prenom: i.prenom, nom: i.nom ?? '', email: i.email, adresse: i.adresse,
        codePostal: i.code_postal, ville: i.ville, pays: i.pays,
      }),
    ]);
    const debut = Number(i.evenement_debut);
    const fin = i.evenement_fin === null ? debut : Number(i.evenement_fin);
    const annee = isoDeParis(fin).slice(0, 4);
    const quand = dates(debut, fin);
    const description = `${quand.charAt(0).toUpperCase()}${quand.slice(1)} ${annee}${i.evenement_ville ? `, ${i.evenement_ville}` : ''}`;
    const facture = await creerFactureBrouillon(cx, {
      clientId: client.id, iban, jour: isoDeParis(maintenant).slice(0, 10),
      prestation: isoDeParis(debut).slice(0, 10), prestationFin: isoDeParis(fin).slice(0, 10),
      ttcCentimes: Number(i.paye), ligne: ligneDeStage(i.evenement_nom, description),
    });
    await db.batch([
      db.prepare(`
        UPDATE inscriptions SET facture_qonto_id = ?2, facture_qonto_numero = ?3, facture_creee_le = ?4, updated_at = ?4
        WHERE id = ?1 AND facture_qonto_id = ?5`).bind(inscriptionId, facture.id, facture.numero, maintenant, jeton),
      ...(client.nouveau
        ? [db.prepare('UPDATE clients SET qonto_client_id = ?2, updated_at = ?3 WHERE id = ?1').bind(i.client_id, client.id, maintenant)]
        : []),
    ]);
    return { ...facture, bacASable: cx.bacASable };
  } catch (e) {
    await db.prepare('UPDATE inscriptions SET facture_qonto_id = NULL, updated_at = ?2 WHERE id = ?1 AND facture_qonto_id = ?3')
      .bind(inscriptionId, maintenant, jeton).run();
    throw e;
  }
};

export const MESSAGE_DEJA_FACTUREE_STAGE = 'Cette inscription a déjà sa facture dans Qonto.';
export const MESSAGE_FACTURE_EN_COURS_STAGE = 'La facture de cette inscription est en train de se créer.';

// Les refus de la facture d'une commande de l'Oracle (lot 7) : ici, avec les autres, pour que
// `stancer.ts` les range sans dépendre de `oracle.ts` au chargement.
export const MESSAGE_COMMANDE_INTROUVABLE = 'Cette commande n’existe pas.';
export const MESSAGE_COMMANDE_NON_PAYEE = 'Cette commande n’est pas payée : il n’y a rien à facturer.';
export const MESSAGE_DEJA_FACTUREE_COMMANDE = 'Cette commande a déjà sa facture dans Qonto.';
