/**
 * S'inscrire à un stage et le payer (contrat §3.3 ; SPEC §14.6.6). Depuis le
 * 02/12/2026 (v3.11), le paiement passe par Stancer, comme celui d'une
 * séance : un seul prestataire (demande de Florent).
 *
 * **Une inscription vaut sans paiement** (Florent, 03/12/2026) : la place est
 * gardée, par carte comme par virement, et ne s'échoit plus. Gestion relance
 * la personne, puis signale à Florent qui contacter.
 *
 *   - `inscrire` — `POST /v1/inscriptions` : la place gardée (la dernière
 *     place se décide dans un lot, §14.4) ; par carte, le paiement créé chez
 *     Stancer, du prix de l'évènement — FIXÉ PAR GESTION —, et son adresse
 *     rendue ; par virement, le RIB part par e-mail, avec un lien pour payer
 *     par carte ;
 *   - `etatInscription` — `POST /v1/inscriptions/etat` : la page de retour
 *     demande où en est le paiement ; s'il est encore attendu, gestion relit
 *     Stancer ;
 *   - `payerInscription` — `POST /v1/inscriptions/paiement` : payer par le
 *     lien des e-mails, sans redonner ses coordonnées ;
 *   - `suivreLesInscriptions` — passage planifié : l'e-mail d'un paiement par
 *     carte non abouti, le rappel, puis « À contacter ».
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
  inscription as schemaInscription, etatInscription as schemaEtat, verificationCodePromo, paiementInscription as schemaPaiement,
  type Reponse,
} from '@luminose/contrat';
import type { Env } from '../../env';
import { signalerFicheJumelle } from '../jumelles';
import { newId } from '../../db';
import { baseClients, clientsReliee } from '../base';
import { secretDesPortes, verifierJeton } from '../jetons';
import { decisionCommande, empreinteDe, lireCommande, reponseAuRejeu, commandeExiste, type CommandeVue } from '../commandes';
import { placesOccupees } from '../decisions';
import { adresseConnue, adresseDuQuestionnaire, completerAdresse, completerCivilite, completerTelephone, identite as identiteDeFiche } from '../fiches';
import { inscrireContactBrevo, remettreLesContactsAussitot } from '../contacts';
import { ouvrirAlerte, alerteBorne } from '../alertes';
import { GRACE_RETENUE_MS } from '../paiements';
import { preparerPaiement, verifierPaiement, RELECTURE_ECHOUE_H } from '../stancer';
import { StancerRefuse } from '../../stancer-api';
import { libelleDePaiement } from '../../stancer-libelle';
import { conditionCode, lireCodeApplicable, montantApresCode, laisseAPayer, normaliserCode, CODE_VALIDE, type CodeLu } from '../codes-promo';
import {
  rattachementALInscription, questionnaireDeLInscription, lotCompletionFiche, rattachementDuQuestionnaireJoint, sansQuestionnaireDeCetEnvoi,
} from '../sensible';
import { placesBloquees, libererBlocage } from '../blocages';
import { recuDuQuestionnaire, lotDuQuestionnaire, lireAccordConnu, envoiNeuf } from './publique';
import { inscrireAlerteInscription, notifierInscription } from '../notifications';
import { ATTENTE_CONFIRMATION_CARTE_MS } from '../messages-seances';
import { inscrireMessageInscription, dates } from '../messages-inscriptions';
import { isoDeParis } from '@luminose/pratique';

const HEURE = 3_600_000;
const JOUR = 24 * HEURE;
const BORNE = 'commandes_inscription_max_jour';
/** Au plus tant d'inscriptions non payées venues du site sur un même stage (0016). */
const BORNE_RETENUES = 'retenues_site_max_evenement';
/** Au-delà, on cesse de créer des paiements pour une même inscription : Florent regarde. */
const CREATIONS_MAX = 5;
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
  paiement: { mode: 'carte' } | { mode: 'virement' } | { mode: 'aucun' };
};

/**
 * Les inscriptions non payées venues du site, sur l'évènement `e`, sous leur
 * borne (une expression SQL) : une place se garde sans payer, un plaisantin ne
 * doit pas pouvoir remplir un stage.
 */
const sousLaBorneDesRetenues = (e: string) => `(
  (SELECT COUNT(*) FROM inscriptions x WHERE x.evenement_id = ${e} AND x.statut = 'retenue' AND x.origine = 'site')
    < COALESCE((SELECT valeur FROM reglages WHERE cle = '${BORNE_RETENUES}'), 8))`;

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
 *    Par virement, l'e-mail « Paiement en attente » (RIB et lien pour payer par
 *    carte) est inscrit dans le même lot. Sous la borne des inscriptions non
 *    payées venues du site, elle aussi dans la décision.
 * 4. Par carte : le paiement chez Stancer, du prix de l'évènement ; sa tentative rangée.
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

  // La place gardée par cette personne (blocages.ts) ne compte pas contre elle ; celles des autres, si.
  const sauf = r.blocage ?? null;
  const saufSql = `'${(sauf ?? '').replace(/[^A-Za-z0-9_-]/g, '')}'`;
  const [reglage, evenements, commande, retenue, codes, accord] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`
      SELECT e.id, e.nom, e.debut, e.fin, e.prix_centimes, e.places_totales, e.questionnaire_requis,
        ${placesOccupees('e', '?2')} + ${placesBloquees('e', '?2', saufSql)} AS occupees
      FROM evenements e WHERE e.id = ?1 AND ${ouvert(maintenant)}`).bind(r.evenement, maintenant),
    lireCommande(db, 'publique', r.cle),
    db.prepare("SELECT valeur FROM reglages WHERE cle = 'retenue_carte_h'"),
    code ? lireCodeApplicable(db, code, r.evenement, maintenant) : db.prepare('SELECT NULL AS code WHERE 0'),
    r.questionnaire ? lireAccordConnu(db, r.questionnaire.accord.version) : db.prepare('SELECT 1 AS connu'),
  ]);
  if (Number((reglage.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) !== 1) return { reponse: refuser('ferme'), suite: rien };
  const deja = (commande.results?.[0] as CommandeVue | undefined) ?? null;
  if (deja) return { reponse: await rejouer(db, deja, empreinte), suite: rien };
  const e = evenements.results?.[0] as { id: string; nom: string; debut: number; fin: number | null; prix_centimes: number | null; places_totales: number; occupees: number; questionnaire_requis: number } | undefined;
  if (!e) return { reponse: invalide(['evenement']), suite: rien };
  // Le questionnaire de santé, quand le stage le demande : joint à l'inscription, ou
  // rien ne naît (Florent, 15/12/2026). L'envoi d'une étape d'avant ne suffit plus.
  if (Number(e.questionnaire_requis) === 1 && !r.questionnaire) return { reponse: invalide(['questionnaire']), suite: rien };
  if (r.questionnaire && !accord.results?.length) return { reponse: invalide(['questionnaire.accord.version']), suite: rien };
  if (Number(e.occupees) >= Number(e.places_totales)) return { reponse: refuser('journee_complete'), suite: rien };
  // L'adresse de facturation (Florent, 21/12/2026) : toute inscription la porte, quel que soit
  // le règlement, sauf si gestion la connaît déjà (le calcul de `POST /v1/adresse/connue`).
  const adresseRecue = r.adresse ?? adresseDuQuestionnaire(r.questionnaire?.coordonnees);
  if (!adresseRecue && !(await adresseConnue(db, r.identite))) return { reponse: invalide(['adresse']), suite: rien };

  const codeLu = (codes.results?.[0] as CodeLu | undefined) ?? null;
  // Pas de code à 100 % : un code qui ne laisserait rien à payer ne vaut pas.
  if (code !== null && (!codeLu || !laisseAPayer(Number(e.prix_centimes ?? 0), codeLu))) return { reponse: refuser('code_invalide'), suite: rien };
  const montant = codeLu ? montantApresCode(Number(e.prix_centimes ?? 0), codeLu).montant : Math.max(0, Number(e.prix_centimes ?? 0));
  const inscriptionId = newId();
  const reference = tirerReference();
  const fiche = identiteDeFiche(r.identite.prenom, r.identite.nom, r.identite.email);
  // `retenue_jusqua` ne rend plus la place (03/12/2026) : par carte, c'est l'instant où un
  // paiement non abouti reçoit son e-mail ; par virement, celui de l'inscription.
  const retenueH = Number((retenue.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 1);
  const virement = r.paiement === 'virement';
  const retenueJusqua = virement ? maintenant : maintenant + Math.max(0.25, retenueH) * HEURE;
  // Avant toute écriture : une page de retour absente est une panne, et rien n'est gardé.
  const retour = montant > 0 && !virement ? retourDe(env, reference) : null;

  const recu: Recu = montant === 0
    ? { ok: true, inscription: reference, montant_centimes: 0, paiement: { mode: 'aucun' } }
    : { ok: true, inscription: reference, montant_centimes: montant, paiement: { mode: virement ? 'virement' : 'carte' } };
  const commandeId = newId();
  const clientNeuf = newId();
  const lie = commandeExiste(`'${commandeId}'`);
  // Le questionnaire joint : il naît avec l'inscription — sa commande exige la sienne.
  const questionnaire = r.questionnaire
    ? recuDuQuestionnaire(r.questionnaire, {
      empreinte: await empreinteDe(env, r.questionnaire), seanceCandidate: null, liensVersion: null,
      evenementCandidat: e.id, identite: r.questionnaire.identite ?? r.identite,
    }, maintenant)
    : null;

  const resultats = await db.batch([
    // 0. La décision : la commande, sous la borne ET la dernière place de l'évènement.
    decisionCommande(db, {
      id: commandeId, porte: 'publique', cle: r.cle, sorte: 'inscription', objetType: 'inscription', objetId: inscriptionId,
      empreinte, recu, borne: BORNE,
    }, maintenant, `EXISTS (SELECT 1 FROM evenements e WHERE e.id = '${e.id.replace(/'/g, '')}' AND ${ouvert(maintenant)}
      AND ${placesOccupees('e', String(Math.trunc(maintenant)))} + ${placesBloquees('e', String(Math.trunc(maintenant)), saufSql)} < e.places_totales
      ${montant > 0 ? `AND ${sousLaBorneDesRetenues('e.id')}` : ''})${code ? ` AND ${conditionCode(code, e.id, maintenant)}` : ''}
      ${r.questionnaire ? `AND ${envoiNeuf(r.questionnaire.cle)}` : ''}`),
    // 1. La fiche, si aucune n'a cette clé — et seulement si la commande est passée.
    db.prepare(`
      INSERT INTO clients (id, civilite, prenom, nom, nom_recherche, cle_client, email, telephone, origine, created_at, updated_at)
      SELECT ?1, ?9, ?2, ?3, ?4, ?5, ?6, ?7, 'site', ?8, ?8
      WHERE ${lie} AND ?5 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.cle_client = ?5)`)
      .bind(clientNeuf, fiche.prenom, fiche.nom, fiche.nomRecherche, fiche.cleClient, fiche.email, r.identite.telephone ?? null, maintenant,
        r.identite.civilite ?? null),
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
        montant > 0 ? (virement ? 'virement' : 'carte') : null, montant, reference, JSON.stringify(r.identite),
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
    // 5. Par virement : le RIB, et un lien pour payer par carte.
    ...(montant > 0 && virement
      ? [inscrireMessageInscription(db, 'inscription_paiement_attente', inscriptionId, maintenant,
        `${lie} AND EXISTS (SELECT 1 FROM inscriptions WHERE id = ?5 AND statut = 'retenue')`)]
      : []),
    // 6. La civilité et le téléphone complètent la fiche qui n'en a pas, si elle est seule de sa clé.
    completerCivilite(db, fiche.cleClient, r.identite.civilite ?? null, lie, maintenant),
    completerTelephone(db, fiche.cleClient, r.identite.telephone ?? null, lie, maintenant),
    // 6 bis. L'adresse reçue complète la fiche qui n'en a pas (21/12/2026).
    completerAdresse(db, fiche.cleClient, adresseRecue, lie, maintenant),
    // 7. La personne dans la liste de la lettre d'information, une fois par fiche (10/12/2026).
    inscrireContactBrevo(db, 'inscriptions', inscriptionId, maintenant),
    // 8. La place gardée ne garde plus rien : l'inscription l'occupe.
    libererBlocage(db, sauf, lie),
    // 9. L’alerte de Florent, une seule (16/12/2026) : par carte, elle attend l'issue du paiement.
    inscrireAlerteInscription(db, inscriptionId, maintenant,
      montant > 0 && !virement ? maintenant + ATTENTE_CONFIRMATION_CARTE_MS : maintenant, lie),
    // 10. Le questionnaire joint, avec son accusé, puis son rattachement.
    ...(questionnaire && r.questionnaire
      ? [
        ...lotDuQuestionnaire(db, questionnaire, r.questionnaire.cle, questionnaire.envoiEmpreinte, maintenant,
          `${sansQuestionnaireDeCetEnvoi('?3')} AND ${lie}`, true),
        ...rattachementDuQuestionnaireJoint(db, { questionnaireId: questionnaire.id, inscriptionId }, maintenant),
      ]
      : []),
  ]);

  if (resultats[0].meta.changes !== 1) {
    // Rien d'écrit : une clé vue entre-temps, la dernière place prise, la dernière utilisation du code, ou une borne.
    const [vue, apres, codeApres] = await db.batch([
      lireCommande(db, 'publique', r.cle),
      db.prepare(`SELECT e.places_totales, ${placesOccupees('e', '?2')} + ${placesBloquees('e', '?2', saufSql)} AS occupees, ${sousLaBorneDesRetenues('e.id')} AS sous_la_borne
        FROM evenements e WHERE e.id = ?1 AND ${ouvert(maintenant)}`)
        .bind(e.id, maintenant),
      code ? lireCodeApplicable(db, code, e.id, maintenant) : db.prepare('SELECT NULL AS code WHERE 0'),
    ]);
    const commandeVue = (vue.results?.[0] as CommandeVue | undefined) ?? null;
    if (commandeVue) return { reponse: await rejouer(db, commandeVue, empreinte), suite: rien };
    const a = apres.results?.[0] as { places_totales: number; occupees: number; sous_la_borne: number } | undefined;
    if (!a) return { reponse: invalide(['evenement']), suite: rien };
    if (Number(a.occupees) >= Number(a.places_totales)) return { reponse: refuser('journee_complete'), suite: rien };
    if (code && !codeApres.results?.[0]) return { reponse: refuser('code_invalide'), suite: rien };
    if (montant > 0 && Number(a.sous_la_borne) !== 1) {
      await alerteBorne(db, BORNE_RETENUES, maintenant).run();
      return { reponse: refuser('trop_de_demandes'), suite: rien };
    }
    await alerteBorne(db, BORNE, maintenant).run();
    return { reponse: refuser('trop_de_demandes'), suite: rien };
  }

  const suite = async () => {
    const n = await db.prepare('SELECT client_id FROM inscriptions WHERE id = ?1').bind(inscriptionId).first<{ client_id: string | null }>();
    if (n && n.client_id === null) await ouvrirAlerte(db, { sorte: 'a_rapprocher', objetType: 'inscription', objetId: inscriptionId }, Date.now()).run();
    await signalerFicheJumelle(db, clientNeuf, Date.now());
    // Le questionnaire rattaché complète la fiche (champs vides) ; sinon, le passage planifié le reprendra.
    if (r.questionnaire_envoi || r.questionnaire) {
      const q = await questionnaireDeLInscription(db, inscriptionId);
      if (q) await db.batch(lotCompletionFiche(db, q.id, Date.now()));
    }
    await remettreLesContactsAussitot(env);
  };
  if (montant === 0 || virement) {
    return {
      reponse: recu,
      suite: async () => {
        try { await notifierInscription(env, inscriptionId, Date.now()); } catch { console.error('incident: notification_inscription'); }
        await suite();
      },
    };
  }

  // La place est gardée : le paiement, maintenant. Une panne ici laisse l'inscription
  // retenue, sans paiement : elle reçoit l'e-mail d'un paiement non abouti, avec son lien.
  const fichee = await db.prepare(`SELECT c.id, c.stancer_customer_id FROM inscriptions i LEFT JOIN clients c ON c.id = i.client_id WHERE i.id = ?1`)
    .bind(inscriptionId).first<{ id: string | null; stancer_customer_id: string | null }>();
  const nom = net(`${r.identite.prenom} ${r.identite.nom}`);
  let p: { url: string };
  try {
    p = await preparerPaiement(env, db, {
      seanceId: null, inscriptionId, clientId: fichee?.id ?? null, stancerClientId: fichee?.stancer_customer_id ?? null,
      nom, email: r.identite.email, montantCentimes: montant,
      description: libelleDePaiement({ sorte: 'inscription', stage: e.nom, debut: Number(e.debut), fin: e.fin === null ? null : Number(e.fin), nom }),
      commande: reference.replace(/[^A-Za-z0-9]/g, ''), retour: retour!, essai: 0,
    }, maintenant);
  } catch (err) {
    // Stancer refuse une donnée (13/12/2026) : la place reste gardée, Florent est alerté
    // et contacte la personne ; la page le dit au lieu d'un 503 muet.
    if (err instanceof StancerRefuse) return { reponse: refuser('ferme'), suite };
    throw err;
  }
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
    SELECT i.statut, p.id AS paiement_id, p.statut AS paiement, p.reference, p.created_at
    FROM inscriptions i LEFT JOIN paiements p ON p.id = (
      SELECT q.id FROM paiements q WHERE q.inscription_id = i.id ORDER BY (q.statut = 'reussi') DESC, q.created_at DESC LIMIT 1)
    WHERE i.reference = ?1`).bind(v.donnees.inscription)
    .first<{ statut: string; paiement_id: string | null; paiement: string | null; reference: string | null; created_at: number | null }>();
  if (!l) return refuser('lien_invalide');
  const vivante = (statut: string) => statut === 'payee' || statut === 'confirmee';
  if (l.paiement === 'reussi') return { ok: true, paiement: vivante(l.statut) ? 'recu' : 'en_cours' };
  if (l.paiement === null) return { ok: true, paiement: vivante(l.statut) ? 'recu' : 'echoue' };
  // Une carte refusée peut être suivie d'une autre, sur la même page Stancer : une tentative
  // manquée récente se relit encore (revue du 19/12/2026).
  const relire = l.paiement === 'echoue' && Number(l.created_at) > maintenant - RELECTURE_ECHOUE_H * HEURE;
  if ((l.paiement !== 'cree' && !relire) || !l.reference || !l.paiement_id) return { ok: true, paiement: 'echoue' };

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

// ─── Payer par le lien ──────────────────────────────────────────────────────

type Payee = {
  id: string; reference: string; statut: string; liens_version: number; client_id: string | null; identite_recue: string | null;
  montant: number; paye: number; evenement: string; debut: number; fin: number | null; deleted_at: number | null;
  prenom: string | null; nom: string | null; email: string | null; stancer_customer_id: string | null;
};
type TentativeVue = { id: string; statut: string; montant_centimes: number; url_paiement: string | null; n: number };

/**
 * `POST /v1/inscriptions/paiement` (03/12/2026) : payer une inscription par
 * carte sans redonner ses coordonnées — par le jeton du lien des e-mails, ou
 * par la référence que la page tient juste après un paiement manqué. Aucune
 * coordonnée ne se modifie ici.
 *
 * Deux allers-retours au plus avant Stancer : une lecture groupée
 * (l'interrupteur, le délai, l'inscription, sa dernière tentative), puis, pour
 * une inscription expirée ou annulée, la place reprise — s'il en reste, en
 * une instruction qui décide la dernière place.
 */
export const payerInscription = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(schemaPaiement, envoi);
  if (!v.valide) return v.refus;
  const db = exigerLaBase(env);
  const jeton = 'jeton' in v.donnees ? await verifierJeton(env, v.donnees.jeton, 'paiement_inscription', maintenant) : null;
  if ('jeton' in v.donnees && !jeton) return refuser('lien_invalide');
  const ou = jeton ? 'i.id = ?1' : 'i.reference = ?1';
  const cle = jeton ? jeton.objet : (v.donnees as { inscription: string }).inscription;

  const [reglage, delai, lues, tentatives] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare("SELECT valeur FROM reglages WHERE cle = 'retenue_carte_h'"),
    db.prepare(`
      SELECT i.id, i.reference, i.statut, i.liens_version, i.client_id, i.identite_recue,
        COALESCE(i.montant_centimes, e.prix_centimes, 0) AS montant,
        COALESCE((SELECT SUM(p.montant_centimes) FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi'), 0) AS paye,
        e.nom AS evenement, e.debut, e.fin, e.deleted_at, c.prenom, c.nom, c.email, c.stancer_customer_id
      FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id LEFT JOIN clients c ON c.id = i.client_id
      WHERE ${ou}`).bind(cle),
    db.prepare(`
      SELECT p.id, p.statut, p.montant_centimes, p.url_paiement,
        (SELECT COUNT(*) FROM paiements q WHERE q.inscription_id = p.inscription_id AND q.prestataire = 'stancer') AS n
      FROM paiements p JOIN inscriptions i ON i.id = p.inscription_id
      WHERE ${ou} AND p.prestataire = 'stancer'
      ORDER BY (p.statut = 'reussi') DESC, p.created_at DESC LIMIT 1`).bind(cle),
  ]);
  if (Number((reglage.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) !== 1) return refuser('ferme');
  const i = lues.results?.[0] as Payee | undefined;
  // Un jeton d'une ancienne version des liens, un stage passé ou retiré : le même refus qu'un lien faux.
  if (!i || (jeton && Number(i.liens_version) !== jeton.version)) return refuser('lien_invalide');
  if (i.deleted_at !== null || Number(i.debut) <= maintenant || i.statut === 'deconseillee') return refuser('lien_invalide');
  const montant = Math.max(0, Number(i.montant));
  const libelle = `${i.evenement} — ${dates(Number(i.debut), i.fin === null ? null : Number(i.fin))}`.slice(0, 200);
  const base = { ok: true as const, inscription: i.reference, libelle, montant_centimes: montant };
  if (Number(i.paye) > 0 || i.statut === 'payee' || montant === 0) return { ...base, paiement: 'recu' };

  if (i.statut === 'expiree' || i.statut === 'annulee') {
    // La place reprise, s'il en reste — et si la fiche n'a pas déjà une autre inscription vivante à ce stage.
    const retenueH = Number((delai.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 1);
    const r = await db.prepare(`
      UPDATE inscriptions SET statut = 'retenue', mode_paiement = 'carte', retenue_jusqua = ?3, updated_at = ?2
      WHERE id = ?1 AND statut IN ('expiree', 'annulee')
        AND EXISTS (SELECT 1 FROM evenements e WHERE e.id = inscriptions.evenement_id AND e.deleted_at IS NULL
          AND e.places_totales IS NOT NULL AND ${placesOccupees('e', '?2')} < e.places_totales)
        AND (client_id IS NULL OR NOT EXISTS (SELECT 1 FROM inscriptions v WHERE v.evenement_id = inscriptions.evenement_id
          AND v.client_id = inscriptions.client_id AND v.id <> inscriptions.id AND v.statut IN ('retenue', 'payee', 'confirmee')))`)
      .bind(i.id, maintenant, maintenant + Math.max(0.25, retenueH) * HEURE).run();
    if (r.meta.changes !== 1) return refuser('journee_complete');
  }

  const t = (tentatives.results?.[0] as TentativeVue | undefined) ?? null;
  // Une tentative prête, de ce montant : la page y envoie la personne.
  if (t?.statut === 'cree' && t.url_paiement && Number(t.montant_centimes) === montant) {
    return { ...base, paiement: 'pret', url_paiement: t.url_paiement };
  }
  const essais = Number(t?.n ?? 0);
  let recue: { prenom?: string; nom?: string; email?: string } = {};
  try { recue = JSON.parse(String(i.identite_recue ?? '{}')); } catch { /* sans identité reçue */ }
  const nom = net(`${i.prenom ?? recue.prenom ?? ''} ${i.nom ?? recue.nom ?? ''}`);
  const email = String(i.email ?? recue.email ?? '').trim();
  // Trop d'essais, ou personne à qui rattacher le paiement : la page dit d'appeler Florent.
  if (essais >= CREATIONS_MAX || !nom || !email) return refuser('ferme');
  let p: { url: string };
  try {
    p = await preparerPaiement(env, db, {
      seanceId: null, inscriptionId: i.id, clientId: i.client_id, stancerClientId: i.stancer_customer_id,
      nom, email, montantCentimes: montant,
      description: libelleDePaiement({ sorte: 'inscription', stage: i.evenement, debut: Number(i.debut), fin: i.fin === null ? null : Number(i.fin), nom }),
      commande: i.reference.replace(/[^A-Za-z0-9]/g, ''), retour: retourDe(env, i.reference), essai: essais,
    }, maintenant);
  } catch (err) {
    if (err instanceof StancerRefuse) return refuser('ferme');
    throw err;
  }
  return { ...base, paiement: 'pret', url_paiement: p.url };
};

// ─── Suivre les inscriptions non payées ─────────────────────────────────────

/** L'heure de Paris, de 0 à 23 : un nombre pour un calcul, pas une heure à lire. */
const heureDeParis = (instant: number) => Number(isoDeParis(instant).slice(11, 13));

/** Un réglage lu dans l'instruction : sa valeur, ou celle par défaut. */
const reglageSql = (cle: string, defaut: number) => `COALESCE((SELECT valeur FROM reglages WHERE cle = '${cle}'), ${defaut})`;

/**
 * L'instant d'une étape, en SQL, sur l'inscription `i` et son évènement `e` :
 * le plus tôt de « tant d'heures après l'inscription » et « tant d'heures
 * avant le stage » — jamais moins d'un jour après l'inscription. Un délai à 0
 * ne compte pas ; les deux à 0, l'étape n'a pas lieu (`NULL`).
 */
const instantDe = (apresInscription: string, avantStage: string) => `(CASE
    WHEN ${apresInscription} <= 0 AND ${avantStage} <= 0 THEN NULL
    ELSE MAX(i.created_at + ${JOUR}, MIN(
      CASE WHEN ${apresInscription} > 0 THEN i.created_at + ${apresInscription} * ${HEURE} ELSE 9e15 END,
      CASE WHEN ${avantStage} > 0 THEN e.debut - ${avantStage} * ${HEURE} ELSE 9e15 END))
  END)`;

/** Une inscription retenue, sans paiement réussi, d'un stage à venir. */
const sansPaiement = (maintenant: string) => `
  i.statut = 'retenue' AND e.deleted_at IS NULL AND e.debut > ${maintenant}
  AND NOT EXISTS (SELECT 1 FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi')`;

/**
 * Le passage planifié (03/12/2026). Une inscription ne perd plus sa place ;
 * à la place, trois étapes, chacune une instruction bornée à dix :
 *
 * 1. **Le paiement par carte non abouti** : `retenue_carte_h` après
 *    l'inscription (délai de grâce compris), l'e-mail qui porte le lien de
 *    paiement et le RIB — une fois.
 * 2. **Le rappel** (`inscription_relance`) : au plus tôt de J+3 et J-7 du
 *    stage (réglables), une fois. Seulement entre l'heure des rappels et
 *    21 h, à Paris : un e-mail ne part pas dans la nuit.
 * 3. **« À contacter »** : au plus tôt de J+7 et J-5 (réglables), une alerte
 *    — qui ne se rouvre pas une fois que Florent l'a résolue.
 *
 * La tentative Stancer d'une inscription reste relue par le filet : un
 * paiement abouti tard passe l'inscription à « payée », et ce qui attendait
 * s'annule au départ (le message revérifie qu'il a lieu d'être).
 */
export const suivreLesInscriptions = async (env: Env, maintenant: number, limite = 10): Promise<number> => {
  const db = baseClients(env);
  const ordre = (modele: string, condition: string) => db.prepare(`
    INSERT INTO ordres (id, sorte, modele_cle, objet_type, objet_id, prevu_le, etat, cle_unicite, tentatives, created_at, updated_at)
    SELECT lower(hex(randomblob(16))), 'message.email', '${modele}', 'inscription', i.id, ?1, 'prevu', '${modele}:' || i.id, 0, ?1, ?1
    FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id
    WHERE ${sansPaiement('?1')} AND ${condition}
      AND NOT EXISTS (SELECT 1 FROM ordres o WHERE o.cle_unicite = '${modele}:' || i.id)
    ORDER BY i.created_at LIMIT ${Math.trunc(limite)}
    ON CONFLICT DO NOTHING`).bind(maintenant);

  const heure = heureDeParis(maintenant);
  const premiere = await db.prepare(`SELECT ${reglageSql('rappel_heure', 8)} AS h`).first<{ h: number }>();
  const deJour = heure >= Number(premiere?.h ?? 8) && heure < 21;
  const relance = instantDe(reglageSql('relance_inscription_h', 72), reglageSql('relance_avant_stage_h', 168));
  const contact = instantDe(reglageSql('a_contacter_inscription_h', 168), reglageSql('a_contacter_avant_stage_h', 120));

  const resultats = await db.batch([
    ordre('inscription_paiement_carte', `i.mode_paiement = 'carte' AND i.retenue_jusqua < ?1 - ${GRACE_RETENUE_MS}`),
    ...(deJour ? [ordre('inscription_relance', `${relance} IS NOT NULL AND ${relance} <= ?1`)] : []),
    db.prepare(`
      INSERT INTO alertes (id, sorte, objet_type, objet_id, resolue_le, created_at, updated_at)
      SELECT lower(hex(randomblob(16))), 'a_contacter', 'inscription', i.id, NULL, ?1, ?1
      FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id
      WHERE ${sansPaiement('?1')} AND ${contact} IS NOT NULL AND ${contact} <= ?1
        AND NOT EXISTS (SELECT 1 FROM alertes a WHERE a.sorte = 'a_contacter' AND a.objet_type = 'inscription' AND a.objet_id = i.id)
      ORDER BY i.created_at LIMIT ${Math.trunc(limite)}
      ON CONFLICT DO NOTHING`).bind(maintenant),
    // Payée, désinscrite ou stage passé : « À contacter » n'a plus lieu d'être.
    db.prepare(`
      UPDATE alertes SET resolue_le = ?1, updated_at = ?1
      WHERE sorte = 'a_contacter' AND objet_type = 'inscription' AND resolue_le IS NULL
        AND NOT EXISTS (SELECT 1 FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id
          WHERE i.id = alertes.objet_id AND ${sansPaiement('?1')})`).bind(maintenant),
  ]);
  return resultats.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
};
