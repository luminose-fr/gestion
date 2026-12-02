/**
 * S'inscrire à un stage et le payer par carte (contrat §3.3 ; SPEC §14.6.6).
 * Depuis le 02/12/2026 (v3.11), le paiement passe par Stancer, comme celui
 * d'une séance : un seul prestataire (demande de Florent).
 *
 *   - `inscrire` — `POST /v1/inscriptions` : la place gardée (la dernière
 *     place se décide dans un lot, §14.4), puis le paiement créé chez Stancer,
 *     du prix de l'évènement — FIXÉ PAR GESTION —, et son adresse rendue ;
 *   - `etatInscription` — `POST /v1/inscriptions/etat` : la page de retour
 *     demande où en est le paiement ; s'il est encore attendu, gestion relit
 *     Stancer ;
 *   - `rendreLesPlaces` — passage planifié : une retenue par carte échue est
 *     rendue. Stancer ne documente pas l'annulation d'un paiement : un
 *     paiement abouti plus tard est enregistré et signalé (`paiement_tardif`),
 *     sans reprendre la place (§14.4).
 *
 * **L'ordre des opérations** : la décision d'abord, le paiement ensuite —
 * Stancer ne sait pas annuler un paiement créé, et une place refusée ne doit
 * laisser aucun paiement derrière elle. Si Stancer ne répond pas, la place
 * gardée se rend d'elle-même à son échéance.
 *
 * Comme les autres portes, rien ici ne sait d'où vient l'envoi : une fonction
 * reçoit ce qui est arrivé et rend une réponse du contrat ; une panne lève.
 */
import {
  invalide, refuser, valider, champPiegeRempli,
  inscription as schemaInscription, etatInscription as schemaEtat, verificationCodePromo, type Reponse,
} from '@luminose/contrat';
import { isoDeParis } from '@luminose/pratique';
import type { Env } from '../../env';
import { newId } from '../../db';
import { baseClients, clientsReliee } from '../base';
import { secretDesPortes } from '../jetons';
import { decisionCommande, empreinteDe, lireCommande, reponseAuRejeu, commandeExiste, type CommandeVue } from '../commandes';
import { placesOccupees } from '../decisions';
import { identite as identiteDeFiche } from '../fiches';
import { ouvrirAlerte, alerteBorne } from '../alertes';
import { GRACE_RETENUE_MS } from '../paiements';
import { preparerPaiement, verifierPaiement } from '../stancer';
import { conditionCode, lireCodeApplicable, montantApresCode, laisseAPayer, normaliserCode, CODE_VALIDE, type CodeLu } from '../codes-promo';
import { rattachementALInscription, questionnaireDeLInscription, lotCompletionFiche } from '../sensible';
import { inscrireMessageInscription } from '../messages-inscriptions';

const HEURE = 3_600_000;
const BORNE = 'commandes_inscription_max_jour';
const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";

const exigerLaBase = (env: Env) => {
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  return baseClients(env);
};

/** Une référence d'inscription : 24 caractères tirés au hasard, sans signification. */
const tirerReference = () => {
  const octets = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...octets)).replace(/\+/g, '-').replace(/\//g, '_');
};

/** Ni guillemet double ni barre oblique inverse dans ce qui part chez Stancer. */
const net = (t: string) => t.replace(/["\\]/g, '').replace(/\s+/g, ' ').trim();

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

/** L'adresse où Stancer ramène la personne : la page d'inscription, la référence après le « # ». */
const retourDe = (env: Env, reference: string): string => {
  const page = env.PAGE_INSCRIPTION?.trim();
  if (!page || !/^https:\/\//.test(page)) throw new Error('incident: page_inscription_absente');
  const u = new URL(page.replace(/#.*$/, ''));
  u.searchParams.set('retour', 'stancer');
  u.hash = `inscription=${reference}`;
  return u.toString();
};

// ─── S'inscrire ─────────────────────────────────────────────────────────────

/**
 * `POST /v1/inscriptions`.
 *
 * 1. Le contrat, le champ piège, la base, le secret.
 * 2. UNE lecture groupée : l'interrupteur, l'évènement, la commande de cette
 *    clé, le délai de retenue, le code promo. Une clé déjà vue rend son reçu,
 *    et l'adresse de son paiement. Un code qui ne vaut pas : `code_invalide`.
 * 3. UN lot, qui décide : la commande — sous la borne du jour, la dernière
 *    place ET la dernière utilisation du code, dans la transaction —, la fiche
 *    si aucune n'a cette clé, l'inscription retenue, le questionnaire de
 *    l'étape d'avant qui la rejoint. Un stage gratuit confirme l'inscription,
 *    et sa confirmation part. Un code qui laisserait moins de 1 € à payer ne
 *    s'applique pas (Florent, 02/12/2026 : pas de code à 100 %).
 * 4. Le paiement chez Stancer, du prix de l'évènement ; sa tentative rangée.
 * 5. Après la réponse : une inscription sans fiche (deux fiches de cette clé,
 *    ou une inscription vivante déjà là) reste « à rapprocher », avec son alerte.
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

  const code = r.code_promo ? normaliserCode(r.code_promo) : null;
  if (code !== null && !CODE_VALIDE.test(code)) return { reponse: refuser('code_invalide'), suite: rien };

  const [reglage, evenements, commande, retenue, codes] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`
      SELECT e.id, e.nom, e.debut, e.prix_centimes, e.places_totales, ${placesOccupees('e', '?2')} AS occupees
      FROM evenements e WHERE e.id = ?1 AND ${ouvert(maintenant)}`).bind(r.evenement, maintenant),
    lireCommande(db, 'publique', r.cle),
    db.prepare("SELECT valeur FROM reglages WHERE cle = 'retenue_carte_h'"),
    code ? lireCodeApplicable(db, code, r.evenement, maintenant) : db.prepare('SELECT NULL AS code WHERE 0'),
  ]);
  if (Number((reglage.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) !== 1) return { reponse: refuser('ferme'), suite: rien };
  const deja = (commande.results?.[0] as CommandeVue | undefined) ?? null;
  if (deja) return { reponse: await rejouer(db, deja, empreinte), suite: rien };
  const e = evenements.results?.[0] as { id: string; nom: string; debut: number; prix_centimes: number | null; places_totales: number; occupees: number } | undefined;
  if (!e) return { reponse: invalide(['evenement']), suite: rien };
  if (Number(e.occupees) >= Number(e.places_totales)) return { reponse: refuser('journee_complete'), suite: rien };

  const codeLu = (codes.results?.[0] as CodeLu | undefined) ?? null;
  // Pas de code à 100 % : un code qui ne laisserait rien à payer ne vaut pas.
  if (code !== null && (!codeLu || !laisseAPayer(Number(e.prix_centimes ?? 0), codeLu))) return { reponse: refuser('code_invalide'), suite: rien };
  const montant = codeLu ? montantApresCode(Number(e.prix_centimes ?? 0), codeLu).montant : Math.max(0, Number(e.prix_centimes ?? 0));
  const inscriptionId = newId();
  const reference = tirerReference();
  const fiche = identiteDeFiche(r.identite.prenom, r.identite.nom, r.identite.email);
  const retenueH = Number((retenue.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 1);
  const retenueJusqua = maintenant + Math.max(0.25, retenueH) * HEURE;
  // Avant toute écriture : une page de retour absente est une panne, et rien n'est gardé.
  const retour = montant > 0 ? retourDe(env, reference) : null;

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
      AND ${placesOccupees('e', String(Math.trunc(maintenant)))} < e.places_totales)${code ? ` AND ${conditionCode(code, e.id, maintenant)}` : ''}`),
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
        id, evenement_id, client_id, statut, retenue_jusqua, mode_paiement, montant_centimes, code_promo, reference,
        identite_recue, liens_version, provenance, origine, created_at, updated_at)
      SELECT ?1, ?2,
        (SELECT c.id FROM clients c WHERE c.cle_client = ?3
          AND (SELECT COUNT(*) FROM clients d WHERE d.cle_client = ?3) = 1
          AND NOT EXISTS (SELECT 1 FROM inscriptions v WHERE v.evenement_id = ?2 AND v.client_id = c.id
            AND v.statut IN ('retenue', 'payee', 'confirmee'))),
        ?4, ?5, ?6, ?7, ?12, ?8, ?9, 1, ?10, 'site', ?11, ?11
      WHERE ${lie}`)
      .bind(inscriptionId, e.id, fiche.cleClient, montant > 0 ? 'retenue' : 'confirmee', montant > 0 ? retenueJusqua : null,
        montant > 0 ? 'carte' : null, montant, reference, JSON.stringify(r.identite),
        r.provenance ? JSON.stringify(r.provenance) : null, maintenant, codeLu?.code ?? null),
    // 3. Le questionnaire de l'étape d'avant, par la clé de son envoi.
    ...(r.questionnaire_envoi
      ? rattachementALInscription(db, { inscriptionId, cleEnvoi: r.questionnaire_envoi, evenementId: e.id }, maintenant, lie)
      : []),
    // 4. Rien à payer : l'inscription est confirmée, la personne le reçoit par e-mail.
    ...(montant === 0
      ? [inscrireMessageInscription(db, 'inscription_confirmation', inscriptionId, maintenant,
        `${lie} AND EXISTS (SELECT 1 FROM inscriptions WHERE id = ?5 AND statut = 'confirmee')`)]
      : []),
  ]);

  if (resultats[0].meta.changes !== 1) {
    // Rien d'écrit : une clé vue entre-temps, la dernière place prise, la dernière utilisation du code, ou la borne.
    const [vue, apres, codeApres] = await db.batch([
      lireCommande(db, 'publique', r.cle),
      db.prepare(`SELECT e.places_totales, ${placesOccupees('e', '?2')} AS occupees FROM evenements e WHERE e.id = ?1 AND ${ouvert(maintenant)}`)
        .bind(e.id, maintenant),
      code ? lireCodeApplicable(db, code, e.id, maintenant) : db.prepare('SELECT NULL AS code WHERE 0'),
    ]);
    const commandeVue = (vue.results?.[0] as CommandeVue | undefined) ?? null;
    if (commandeVue) return { reponse: await rejouer(db, commandeVue, empreinte), suite: rien };
    const a = apres.results?.[0] as { places_totales: number; occupees: number } | undefined;
    if (!a) return { reponse: invalide(['evenement']), suite: rien };
    if (Number(a.occupees) >= Number(a.places_totales)) return { reponse: refuser('journee_complete'), suite: rien };
    if (code && !codeApres.results?.[0]) return { reponse: refuser('code_invalide'), suite: rien };
    await alerteBorne(db, BORNE, maintenant).run();
    return { reponse: refuser('trop_de_demandes'), suite: rien };
  }

  const suite = async () => {
    const n = await db.prepare('SELECT client_id FROM inscriptions WHERE id = ?1').bind(inscriptionId).first<{ client_id: string | null }>();
    if (n && n.client_id === null) await ouvrirAlerte(db, { sorte: 'a_rapprocher', objetType: 'inscription', objetId: inscriptionId }, Date.now()).run();
    // Le questionnaire rattaché complète la fiche (champs vides) ; sinon, le passage planifié le reprendra.
    if (r.questionnaire_envoi) {
      const q = await questionnaireDeLInscription(db, inscriptionId);
      if (q) await db.batch(lotCompletionFiche(db, q.id, Date.now()));
    }
  };
  if (montant === 0) return { reponse: recu, suite };

  // La place est gardée : le paiement, maintenant. Une panne ici laisse la retenue se rendre seule.
  const fichee = await db.prepare(`SELECT c.id, c.stancer_customer_id FROM inscriptions i LEFT JOIN clients c ON c.id = i.client_id WHERE i.id = ?1`)
    .bind(inscriptionId).first<{ id: string | null; stancer_customer_id: string | null }>();
  const nom = net(`${r.identite.prenom} ${r.identite.nom}`);
  const p = await preparerPaiement(env, db, {
    seanceId: null, inscriptionId, clientId: fichee?.id ?? null, stancerClientId: fichee?.stancer_customer_id ?? null,
    nom, email: r.identite.email, montantCentimes: montant, description: net(`Inscription : ${e.nom} — ${nom}`),
    commande: reference.replace(/[^A-Za-z0-9]/g, ''), retour: retour!, essai: 0,
  }, maintenant);
  return { reponse: { ...recu, paiement: { mode: 'carte', url_paiement: p.url } }, suite };
};

/**
 * Une clé déjà vue : son reçu, et l'adresse de son paiement — relue dans la
 * tentative de l'inscription (rien de secret : elle ne paie que cette
 * inscription, de ce montant).
 */
const rejouer = async (db: D1Database, vue: CommandeVue, empreinte: string): Promise<Reponse> => {
  const reponse = reponseAuRejeu(vue, empreinte) as Reponse & Partial<Recu>;
  if (!reponse.ok || reponse.paiement?.mode !== 'carte') return reponse;
  const p = await db.prepare(`
    SELECT p.url_paiement FROM paiements p JOIN inscriptions i ON i.id = p.inscription_id
    WHERE i.reference = ?1 AND p.prestataire = 'stancer' ORDER BY p.created_at DESC LIMIT 1`).bind(reponse.inscription).first<{ url_paiement: string | null }>();
  // Le paiement n'a pas pu être créé la première fois : une panne, comme alors.
  if (!p?.url_paiement) throw new Error('incident: inscription_sans_paiement');
  return { ...reponse, paiement: { mode: 'carte', url_paiement: p.url_paiement } } as Reponse;
};

// ─── Le code promo ──────────────────────────────────────────────────────────

/**
 * `POST /v1/inscriptions/code-promo` : ce que le code ferait pour ce stage, à
 * cet instant. Rien n'est écrit ni gardé : l'inscription refera le calcul, et
 * c'est elle qui décide. Deux lectures, en un aller-retour. Un stage fermé à
 * l'inscription en ligne : `code_invalide`, comme un code faux — la porte ne
 * dit rien de plus.
 */
export const verifierCodePromo = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  if (champPiegeRempli(envoi)) return invalide();
  const v = valider(verificationCodePromo, envoi);
  if (!v.valide) return v.refus;
  const code = normaliserCode(v.donnees.code);
  if (!CODE_VALIDE.test(code)) return refuser('code_invalide');
  const db = exigerLaBase(env);
  const [evenements, codes] = await db.batch([
    db.prepare(`SELECT e.prix_centimes FROM evenements e WHERE e.id = ?1 AND ${ouvert(maintenant)}`).bind(v.donnees.evenement),
    lireCodeApplicable(db, code, v.donnees.evenement, maintenant),
  ]);
  const e = evenements.results?.[0] as { prix_centimes: number | null } | undefined;
  const k = codes.results?.[0] as CodeLu | undefined;
  if (!e || !k || !laisseAPayer(Number(e.prix_centimes ?? 0), k)) return refuser('code_invalide');
  const { montant, reduction } = montantApresCode(Number(e.prix_centimes ?? 0), k);
  return { ok: true, code, montant_centimes: montant, reduction_centimes: reduction };
};

// ─── Où en est le paiement ──────────────────────────────────────────────────

/**
 * `POST /v1/inscriptions/etat`. Une lecture — qui écrit pourtant quand le
 * paiement a abouti chez Stancer : gestion le relit, et le confirme. Une
 * référence inconnue : `lien_invalide`, comme un lien faux.
 */
export const etatInscription = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(schemaEtat, envoi);
  if (!v.valide) return v.refus;
  const db = exigerLaBase(env);
  const l = await db.prepare(`
    SELECT i.statut, p.id AS paiement_id, p.statut AS paiement, p.reference
    FROM inscriptions i LEFT JOIN paiements p ON p.id = (
      SELECT q.id FROM paiements q WHERE q.inscription_id = i.id ORDER BY (q.statut = 'reussi') DESC, q.created_at DESC LIMIT 1)
    WHERE i.reference = ?1`).bind(v.donnees.inscription)
    .first<{ statut: string; paiement_id: string | null; paiement: string | null; reference: string | null }>();
  if (!l) return refuser('lien_invalide');
  const vivante = (statut: string) => statut === 'payee' || statut === 'confirmee';
  if (l.paiement === 'reussi') return { ok: true, paiement: vivante(l.statut) ? 'recu' : 'en_cours' };
  if (l.paiement === null) return { ok: true, paiement: vivante(l.statut) ? 'recu' : 'echoue' };
  if (l.paiement !== 'cree' || !l.reference || !l.paiement_id) return { ok: true, paiement: 'echoue' };

  // Encore attendu : Stancer le sait peut-être déjà.
  const r = await verifierPaiement(env, db, { id: l.paiement_id, reference: l.reference, seance_id: null }, maintenant);
  if (r.etat === 'echoue') return { ok: true, paiement: 'echoue' };
  if (r.etat === 'reussi') {
    const apres = await db.prepare('SELECT statut FROM inscriptions WHERE reference = ?1').bind(v.donnees.inscription).first<{ statut: string }>();
    // Payé après que la place a été rendue : enregistré et signalé — Florent écrit à la personne.
    return { ok: true, paiement: apres && vivante(apres.statut) ? 'recu' : 'en_cours' };
  }
  if (l.statut === 'expiree' || l.statut === 'annulee') return { ok: true, paiement: 'echoue' };
  return { ok: true, paiement: 'en_cours' };
};

// ─── Rendre les places ──────────────────────────────────────────────────────

/**
 * Le passage planifié : les retenues par carte échues — délai de grâce passé,
 * sans paiement réussi — deviennent `expiree`. Leur tentative reste `cree` :
 * le passage continue de la relire chez Stancer, et un paiement abouti après
 * coup s'enregistre, sans la place (`paiement_tardif`). Dix par passage.
 */
export const rendreLesPlaces = async (env: Env, maintenant: number, limite = 10): Promise<number> => {
  const db = baseClients(env);
  const r = await db.prepare(`
    UPDATE inscriptions SET statut = 'expiree', updated_at = ?1
    WHERE id IN (
      SELECT i.id FROM inscriptions i
      WHERE i.statut = 'retenue' AND i.mode_paiement = 'carte' AND i.retenue_jusqua < ?2
        AND NOT EXISTS (SELECT 1 FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi')
      ORDER BY i.retenue_jusqua LIMIT ?3)`).bind(maintenant, maintenant - GRACE_RETENUE_MS, limite).run();
  return r.meta.changes ?? 0;
};
