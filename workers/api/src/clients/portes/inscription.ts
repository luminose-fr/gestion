/**
 * S'inscrire à un stage et le payer par carte (contrat §3.3 ; SPEC §14.6.6).
 *
 * Trois entrées, et un travail du passage planifié :
 *
 *   - `inscrire` — `POST /v1/inscriptions` : la place gardée, le montant FIXÉ
 *     PAR GESTION (le prix de l'évènement), le paiement créé chez Stripe ;
 *   - `etatInscription` — `POST /v1/inscriptions/etat` : la page de retour
 *     demande où en est le paiement ; s'il est encore attendu, gestion relit
 *     Stripe (le filet du webhook) ;
 *   - `annonceStripe` — `POST /service/v1/stripe` : Stripe annonce un paiement
 *     abouti, signé ; gestion vérifie la signature avant tout décodage ;
 *   - `rendreLesPlaces` — passage planifié : une retenue par carte échue est
 *     rendue, et son paiement annulé chez Stripe, qui refusera de le confirmer.
 *
 * Comme les autres portes, rien ici ne sait d'où vient l'envoi : une fonction
 * reçoit ce qui est arrivé et rend une réponse du contrat ; une panne lève.
 *
 * **L'ordre des opérations** : le paiement se crée chez Stripe AVANT la
 * décision, parce que la réponse doit porter son secret ; la décision (la
 * dernière place, §14.4) se prend ensuite dans un seul lot. Refusée, le
 * paiement est annulé aussitôt — il n'a jamais été montré à personne.
 */
import {
  invalide, refuser, valider, champPiegeRempli, OK,
  inscription as schemaInscription, etatInscription as schemaEtat, type Reponse, type AutorisationRefusee,
} from '@luminose/contrat';
import { isoDeParis } from '@luminose/pratique';
import type { Env } from '../../env';
import { newId } from '../../db';
import { resolveApiKey } from '../../keys';
import {
  connexionStripe, creerPaiementStripe, lirePaiementStripe, annulerPaiementStripe, signatureStripeValide, type ConnexionStripe,
} from '../../stripe';
import { baseClients, clientsReliee } from '../base';
import { secretDesPortes } from '../jetons';
import { decisionCommande, empreinteDe, lireCommande, reponseAuRejeu, commandeExiste, type CommandeVue } from '../commandes';
import { placesOccupees } from '../decisions';
import { identite as identiteDeFiche } from '../fiches';
import { ouvrirAlerte, alerteBorne } from '../alertes';
import { confirmerPaiement, marquerEchoue, GRACE_RETENUE_MS } from '../paiements';

const HEURE = 3_600_000;
const BORNE = 'commandes_inscription_max_jour';
const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";
const REFUSEE: AutorisationRefusee = { autorisation: 'refusee' };

const exigerLaBase = (env: Env) => {
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  return baseClients(env);
};

/** Une référence d'inscription : 24 caractères tirés au hasard, sans signification. */
const tirerReference = () => {
  const octets = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...octets)).replace(/\+/g, '-').replace(/\//g, '_');
};

/** La connexion à Stripe de cet environnement. Sans clé, une panne pour la page — qui affiche le téléphone. */
export const stripeDe = async (env: Env): Promise<ConnexionStripe> => connexionStripe(env, await resolveApiKey(env, 'stripe'));

/**
 * L'évènement ouvert à l'inscription sur le site : présent, à venir, avec un
 * nombre de places, sans inscription ailleurs (`url_inscription` vide). Une
 * expression SQL sur `e`, l'instant en `maintenant`.
 */
const ouvert = (maintenant: number) =>
  `e.deleted_at IS NULL AND e.places_totales IS NOT NULL AND e.url_inscription IS NULL AND e.debut > ${Math.trunc(maintenant)}`;

type Recu = {
  ok: true; inscription: string; montant_centimes: number;
  retenue_jusqua?: string; paiement: { mode: 'carte' } | { mode: 'aucun' };
};

// ─── S'inscrire ─────────────────────────────────────────────────────────────

/**
 * `POST /v1/inscriptions`.
 *
 * 1. Le contrat, le champ piège, la base, le secret.
 * 2. UNE lecture groupée : l'interrupteur, l'évènement, la commande de cette
 *    clé, le délai de retenue. Une clé déjà vue rend son reçu — et le secret
 *    de son paiement, relu chez Stripe : il n'est jamais rangé.
 * 3. Le paiement chez Stripe, du prix de l'évènement.
 * 4. UN lot, qui décide : la commande — sous la borne du jour ET la dernière
 *    place, dans la transaction —, la fiche si aucune n'a cette clé,
 *    l'inscription retenue, la tentative de paiement.
 * 5. Après la réponse : une inscription sans fiche (deux fiches de cette clé,
 *    ou une inscription vivante déjà là) reste « à rapprocher », avec son alerte.
 *
 * Requêtes D1 : deux allers-retours ; trois quand le lot n'a rien écrit.
 */
export const inscrire = async (env: Env, envoi: unknown, maintenant: number): Promise<{ reponse: Reponse; suite: () => Promise<void> }> => {
  const rien = async () => {};
  if (champPiegeRempli(envoi)) return { reponse: invalide(), suite: rien };
  const v = valider(schemaInscription, envoi);
  if (!v.valide) return { reponse: v.refus, suite: rien };
  const r = v.donnees;

  if (!secretDesPortes(env)) throw new Error('incident: portes_secret_absent');
  const db = exigerLaBase(env);
  const empreinte = await empreinteDe(env, r);

  const [reglage, evenements, commande, retenue] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`
      SELECT e.id, e.nom, e.debut, e.prix_centimes, e.places_totales, ${placesOccupees('e', '?2')} AS occupees
      FROM evenements e WHERE e.id = ?1 AND ${ouvert(maintenant)}`).bind(r.evenement, maintenant),
    lireCommande(db, 'publique', r.cle),
    db.prepare("SELECT valeur FROM reglages WHERE cle = 'retenue_carte_h'"),
  ]);
  if (Number((reglage.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) !== 1) return { reponse: refuser('ferme'), suite: rien };
  const deja = (commande.results?.[0] as CommandeVue | undefined) ?? null;
  if (deja) return { reponse: await rejouer(env, db, deja, empreinte), suite: rien };
  const e = evenements.results?.[0] as { id: string; nom: string; debut: number; prix_centimes: number | null; places_totales: number; occupees: number } | undefined;
  if (!e) return { reponse: invalide(['evenement']), suite: rien };
  if (Number(e.occupees) >= Number(e.places_totales)) return { reponse: refuser('journee_complete'), suite: rien };

  const montant = Math.max(0, Number(e.prix_centimes ?? 0));
  const inscriptionId = newId();
  const reference = tirerReference();
  const fiche = identiteDeFiche(r.identite.prenom, r.identite.nom, r.identite.email);
  const retenueH = Number((retenue.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 1);
  const retenueJusqua = maintenant + Math.max(0.25, retenueH) * HEURE;

  // Le paiement d'abord : la réponse doit porter son secret. Un stage gratuit n'en a pas.
  let cx: ConnexionStripe | null = null;
  let paiement: { id: string; secretClient: string } | null = null;
  if (montant > 0) {
    cx = await stripeDe(env);
    paiement = await creerPaiementStripe(cx, {
      montantCentimes: montant,
      description: `Inscription : ${e.nom}`.slice(0, 200),
      metadata: { inscription: inscriptionId, evenement: e.id, environnement: env.ENVIRONNEMENT ?? 'local' },
      idempotence: `inscription:${inscriptionId}`,
    });
  }

  const recu: Recu = montant > 0
    ? { ok: true, inscription: reference, montant_centimes: montant, retenue_jusqua: isoDeParis(retenueJusqua), paiement: { mode: 'carte' } }
    : { ok: true, inscription: reference, montant_centimes: 0, paiement: { mode: 'aucun' } };
  const commandeId = newId();
  const clientNeuf = newId();
  const lie = commandeExiste(`'${commandeId}'`);

  const resultats = await db.batch([
    // 0. La décision : la commande, sous la borne ET la dernière place de l'évènement.
    decisionCommande(db, {
      id: commandeId, porte: 'publique', cle: r.cle, sorte: 'inscription', objetType: 'inscription', objetId: inscriptionId,
      empreinte, recu, borne: BORNE,
    }, maintenant, `EXISTS (SELECT 1 FROM evenements e WHERE e.id = '${e.id.replace(/'/g, '')}' AND ${ouvert(maintenant)}
      AND ${placesOccupees('e', String(Math.trunc(maintenant)))} < e.places_totales)`),
    // 1. La fiche, si aucune n'a cette clé — et seulement si la commande est passée.
    db.prepare(`
      INSERT INTO clients (id, prenom, nom, nom_recherche, cle_client, email, telephone, origine, created_at, updated_at)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'site', ?8, ?8
      WHERE ${lie} AND ?5 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.cle_client = ?5)`)
      .bind(clientNeuf, fiche.prenom, fiche.nom, fiche.nomRecherche, fiche.cleClient, fiche.email, r.identite.telephone ?? null, maintenant),
    // 2. L'inscription. La fiche n'est rattachée que si elle est seule de sa clé et n'a pas
    //    déjà une inscription vivante à ce stage : sinon, « à rapprocher » — la réponse est
    //    la même, la porte n'apprend rien sur personne (règle 4).
    db.prepare(`
      INSERT INTO inscriptions (
        id, evenement_id, client_id, statut, retenue_jusqua, mode_paiement, montant_centimes, reference,
        identite_recue, liens_version, provenance, origine, created_at, updated_at)
      SELECT ?1, ?2,
        (SELECT c.id FROM clients c WHERE c.cle_client = ?3
          AND (SELECT COUNT(*) FROM clients d WHERE d.cle_client = ?3) = 1
          AND NOT EXISTS (SELECT 1 FROM inscriptions v WHERE v.evenement_id = ?2 AND v.client_id = c.id
            AND v.statut IN ('retenue', 'payee', 'confirmee'))),
        ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, 'site', ?11, ?11
      WHERE ${lie}`)
      .bind(inscriptionId, e.id, fiche.cleClient, montant > 0 ? 'retenue' : 'confirmee', montant > 0 ? retenueJusqua : null,
        montant > 0 ? 'carte' : null, montant, reference, JSON.stringify(r.identite),
        r.provenance ? JSON.stringify(r.provenance) : null, maintenant),
    // 3. La tentative de paiement, liée à l'inscription.
    ...(paiement ? [db.prepare(`
      INSERT INTO paiements (id, seance_id, inscription_id, prestataire, reference, montant_centimes, devise, statut, test, created_at, updated_at)
      SELECT ?1, NULL, ?2, 'stripe', ?3, ?4, 'EUR', 'cree', ?5, ?6, ?6
      WHERE EXISTS (SELECT 1 FROM inscriptions WHERE id = ?2)`)
      .bind(newId(), inscriptionId, paiement.id, montant, cx!.test ? 1 : 0, maintenant)] : []),
  ]);

  if (resultats[0].meta.changes === 1) {
    return {
      reponse: paiement ? { ...recu, paiement: { mode: 'carte', secret_stripe: paiement.secretClient } } : recu,
      suite: async () => {
        const n = await db.prepare('SELECT client_id FROM inscriptions WHERE id = ?1').bind(inscriptionId).first<{ client_id: string | null }>();
        if (n && n.client_id === null) await ouvrirAlerte(db, { sorte: 'a_rapprocher', objetType: 'inscription', objetId: inscriptionId }, Date.now()).run();
      },
    };
  }

  // Rien d'écrit : le paiement créé ne servira pas — annulé, avant toute autre chose.
  const suiteRefus = async () => { if (cx && paiement) await annulerPaiementStripe(cx, paiement.id); };
  const [vue, apres] = await db.batch([
    lireCommande(db, 'publique', r.cle),
    db.prepare(`SELECT e.places_totales, ${placesOccupees('e', '?2')} AS occupees FROM evenements e WHERE e.id = ?1 AND ${ouvert(maintenant)}`)
      .bind(e.id, maintenant),
  ]);
  const commandeVue = (vue.results?.[0] as CommandeVue | undefined) ?? null;
  if (commandeVue) return { reponse: await rejouer(env, db, commandeVue, empreinte), suite: suiteRefus };
  const a = apres.results?.[0] as { places_totales: number; occupees: number } | undefined;
  if (!a) return { reponse: invalide(['evenement']), suite: suiteRefus };
  if (Number(a.occupees) >= Number(a.places_totales)) return { reponse: refuser('journee_complete'), suite: suiteRefus };
  await alerteBorne(db, BORNE, maintenant).run();
  return { reponse: refuser('trop_de_demandes'), suite: suiteRefus };
};

/**
 * Une clé déjà vue : son reçu. Celui d'un paiement par carte n'a pas gardé le
 * secret de Stripe (§14.6 : un reçu ne porte ni identité ni secret) — il se
 * relit chez Stripe, depuis la tentative de l'inscription.
 */
const rejouer = async (env: Env, db: D1Database, vue: CommandeVue, empreinte: string): Promise<Reponse> => {
  const reponse = reponseAuRejeu(vue, empreinte) as Reponse & Partial<Recu>;
  if (!reponse.ok || reponse.paiement?.mode !== 'carte') return reponse;
  const p = await db.prepare(`
    SELECT p.reference FROM paiements p JOIN inscriptions i ON i.id = p.inscription_id
    WHERE i.reference = ?1 AND p.prestataire = 'stripe' ORDER BY p.created_at DESC LIMIT 1`).bind(reponse.inscription).first<{ reference: string }>();
  if (!p) throw new Error('incident: inscription_sans_paiement');
  const pi = await lirePaiementStripe(await stripeDe(env), p.reference);
  return { ...reponse, paiement: { mode: 'carte', secret_stripe: pi.secretClient } } as Reponse;
};

// ─── Où en est le paiement ──────────────────────────────────────────────────

/**
 * `POST /v1/inscriptions/etat`. Une lecture — qui écrit pourtant quand Stripe
 * a vu passer le paiement avant que son annonce n'arrive : c'est le filet du
 * webhook. Une référence inconnue : `lien_invalide`, comme un lien faux.
 */
export const etatInscription = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(schemaEtat, envoi);
  if (!v.valide) return v.refus;
  const db = exigerLaBase(env);
  const l = await db.prepare(`
    SELECT i.statut, p.statut AS paiement, p.reference, p.montant_centimes, p.test
    FROM inscriptions i LEFT JOIN paiements p ON p.id = (
      SELECT q.id FROM paiements q WHERE q.inscription_id = i.id ORDER BY (q.statut = 'reussi') DESC, q.created_at DESC LIMIT 1)
    WHERE i.reference = ?1`).bind(v.donnees.inscription).first<{ statut: string; paiement: string | null; reference: string | null; test: number }>();
  if (!l) return refuser('lien_invalide');
  const vivante = l.statut === 'payee' || l.statut === 'confirmee';
  if (l.paiement === 'reussi') return { ok: true, paiement: vivante ? 'recu' : 'en_cours' };
  if (l.paiement === null) return { ok: true, paiement: vivante ? 'recu' : 'echoue' };
  if (l.paiement !== 'cree' || !l.reference) return { ok: true, paiement: 'echoue' };

  // Encore attendu : Stripe le sait peut-être déjà.
  const pi = await lirePaiementStripe(await stripeDe(env), l.reference);
  if (pi.statut === 'succeeded') {
    await confirmerPaiement(db, { prestataire: 'stripe', reference: pi.id, montantCentimes: pi.montantRecu, devise: pi.devise, test: pi.test }, maintenant);
    const apres = await db.prepare('SELECT statut FROM inscriptions WHERE reference = ?1').bind(v.donnees.inscription).first<{ statut: string }>();
    return { ok: true, paiement: apres && (apres.statut === 'payee' || apres.statut === 'confirmee') ? 'recu' : 'en_cours' };
  }
  if (pi.statut === 'canceled') {
    await marquerEchoue(db, 'stripe', pi.id, maintenant).run();
    return { ok: true, paiement: 'echoue' };
  }
  if (l.statut === 'expiree' || l.statut === 'annulee') return { ok: true, paiement: 'echoue' };
  return { ok: true, paiement: 'en_cours' };
};

// ─── L'annonce de Stripe ────────────────────────────────────────────────────

type Evenement = { type?: unknown; livemode?: unknown; data?: { object?: Record<string, unknown> } };

/**
 * `POST /service/v1/stripe`. La signature d'abord, sur les octets reçus, avec
 * sa fraîcheur ; puis le décodage. Une annonce d'un autre mode (réel en
 * recette, test en production) est reçue et ignorée. Une annonce déjà
 * traitée n'écrit rien : le passage à `reussi` n'a lieu qu'une fois.
 *
 * Stripe représente une annonce tant qu'il n'a pas reçu 2xx : une panne (5xx)
 * est donc la bonne réponse à une base indisponible.
 */
export const annonceStripe = async (env: Env, signature: string | null, corps: string, maintenant: number): Promise<Reponse | AutorisationRefusee> => {
  const secret = await resolveApiKey(env, 'stripe_webhook');
  if (!secret || typeof corps !== 'string' || !(await signatureStripeValide(secret, signature, corps, maintenant))) return REFUSEE;
  let evenement: Evenement;
  try { evenement = JSON.parse(corps) as Evenement; } catch { return invalide(); }
  const pi = evenement.data?.object;
  if (!pi || pi.object !== 'payment_intent' || typeof pi.id !== 'string') return OK;
  const test = evenement.livemode === false;
  if (test !== (env.ENVIRONNEMENT !== 'production')) return OK;
  const db = exigerLaBase(env);

  if (evenement.type === 'payment_intent.succeeded') {
    await confirmerPaiement(db, {
      prestataire: 'stripe', reference: pi.id, montantCentimes: Number(pi.amount_received ?? 0),
      devise: String(pi.currency ?? '').toUpperCase(), test,
    }, maintenant);
  } else if (evenement.type === 'payment_intent.canceled') {
    await marquerEchoue(db, 'stripe', pi.id, maintenant).run();
  }
  // `payment_intent.payment_failed` : la personne peut réessayer sur la même page.
  return OK;
};

// ─── Rendre les places ──────────────────────────────────────────────────────

/**
 * Le passage planifié : les retenues par carte échues — délai de grâce passé,
 * sans paiement réussi — deviennent `expiree`, et leur paiement est annulé
 * chez Stripe, qui refusera désormais de le confirmer. Une limite par passage.
 * Sans clé de Stripe, les places sont rendues quand même : l'annulation se
 * refera au passage suivant, la tentative restant `cree`.
 */
export const rendreLesPlaces = async (env: Env, maintenant: number, limite = 10): Promise<number> => {
  const db = baseClients(env);
  const { results } = await db.prepare(`
    SELECT i.id, (SELECT p.reference FROM paiements p WHERE p.inscription_id = i.id AND p.prestataire = 'stripe' AND p.statut = 'cree'
      ORDER BY p.created_at DESC LIMIT 1) AS reference
    FROM inscriptions i
    WHERE (i.statut = 'retenue' AND i.mode_paiement = 'carte' AND i.retenue_jusqua < ?1)
      OR (i.statut = 'expiree' AND EXISTS (SELECT 1 FROM paiements p WHERE p.inscription_id = i.id AND p.prestataire = 'stripe' AND p.statut = 'cree'))
    ORDER BY i.retenue_jusqua LIMIT ?2`).bind(maintenant - GRACE_RETENUE_MS, limite).all();
  let cx: ConnexionStripe | null = null;
  try { cx = await stripeDe(env); } catch { cx = null; }
  let rendues = 0;
  for (const i of results as { id: string; reference: string | null }[]) {
    const r = await db.prepare(`
      UPDATE inscriptions SET statut = 'expiree', updated_at = ?2
      WHERE id = ?1 AND statut = 'retenue' AND mode_paiement = 'carte' AND retenue_jusqua < ?3
        AND NOT EXISTS (SELECT 1 FROM paiements p WHERE p.inscription_id = inscriptions.id AND p.statut = 'reussi')`)
      .bind(i.id, maintenant, maintenant - GRACE_RETENUE_MS).run();
    rendues += r.meta.changes ?? 0;
    if (!cx || !i.reference) continue;
    if (await annulerPaiementStripe(cx, i.reference)) {
      await marquerEchoue(db, 'stripe', i.reference, maintenant).run();
      continue;
    }
    // Stripe refuse d'annuler : le paiement a abouti entre-temps, ou il est déjà annulé.
    // Abouti, il s'enregistre — sans reprendre la place (`paiement_tardif`).
    const pi = await lirePaiementStripe(cx, i.reference);
    if (pi.statut === 'succeeded') {
      await confirmerPaiement(db, { prestataire: 'stripe', reference: pi.id, montantCentimes: pi.montantRecu, devise: pi.devise, test: pi.test }, maintenant);
    } else if (pi.statut === 'canceled') {
      await marquerEchoue(db, 'stripe', pi.id, maintenant).run();
    }
  }
  return rendues;
};
