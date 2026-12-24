/**
 * Les ordres : ce que gestion doit faire dehors (SPEC §14.2, règle 9 ; §14.6,
 * §14.6.9).
 *
 * Gestion décide et remet (v3.19). Un ordre porte une sorte, l'objet concerné,
 * une échéance, un état et une clé d'unicité — **ni adresse, ni numéro, ni
 * texte** : le message se compose au départ, depuis le modèle et la fiche du
 * moment, et ne se range nulle part.
 */
import { messageEmail, messageSms, type MessageEmail, type MessageSms, type SorteOrdre } from '@luminose/contrat';
import { composerCourriel, composerSms, coordonneesBancaires, familleDuMessage, lireMiseEnPage, telephoneInternational, type MiseEnPage } from '@luminose/pratique';
import type { Env } from '../env';
import { newId } from '../db';
import { baseClients } from './base';
import { ouvrirAlerte, alerteBorne } from './alertes';
import { lireIdentite, destinataireDepuis, CIBLE_DU_QUESTIONNAIRE } from './sensible';
import { messageDeSeance, type Canal } from './messages-seances';
import { messageDeCommande } from './oracle';
import { messageDInscription } from './messages-inscriptions';
import { messageDeCreneau, MESSAGE_CRENEAU } from './liberation';
import { CLE_INFOS, CLE_MISE_EN_PAGE, MESSAGE_DU_VIREMENT, MOTIF_SANS_COORDONNEES, lireTexteInstruction, resoudreTexte } from './messages';
import { inscrireAlerteEchec } from './notifications';
import { ouvrirGmail, type AttenteGmail } from './gmail';
import { type Issue } from './remise';
import { cleBrevo, envoyerSms } from './brevo';

export type NouvelOrdre = {
  sorte: SorteOrdre;
  /** Pour un message : la clé du modèle. */
  modeleCle: string | null;
  objetType: string;
  objetId: string;
  prevuLe: number;
  /** Une clé par effet : `accuse:<questionnaire>`… Un doublon s'efface devant elle. */
  cleUnicite: string;
};

/**
 * L'instruction qui inscrit un ordre, sous une condition qui peut lire
 * l'identifiant de l'objet en `?5` : l'ordre n'existe que si le lot a écrit son
 * objet. Un ordre de même clé déjà inscrit ne bouge pas.
 */
export const inscrireOrdre = (db: D1Database, o: NouvelOrdre, maintenant: number, condition = '1') =>
  db.prepare(`
    INSERT INTO ordres (id, sorte, modele_cle, objet_type, objet_id, prevu_le, etat, cle_unicite, tentatives, created_at, updated_at)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, 'prevu', ?7, 0, ?8, ?8 WHERE (${condition})
    ON CONFLICT DO NOTHING`).bind(newId(), o.sorte, o.modeleCle, o.objetType, o.objetId, o.prevuLe, o.cleUnicite, maintenant);

// ─── Remettre les ordres (v3.19 : gestion remet lui-même, §14.6.9) ──────────

const MINUTE = 60_000;
const JOUR = 24 * 3_600_000;

/** Une adresse, et une seule : ni liste, ni nom, ni espace. */
const ADRESSE_UNIQUE = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/;

/** Pourquoi un canal ne remet rien. Ce n'est jamais une panne : Réglages le dit. */
export type RaisonAttente =
  | 'detournement_absent'
  | AttenteGmail
  /** Les SMS : sans clé Brevo, ou sans nom d'expéditeur dans la mise en page. */
  | 'brevo_cle_absente' | 'sms_expediteur_absent'
  /** Le service a refusé l'accès pendant ce passage (401, 403, connexion expirée). */
  | 'acces_refuse';

/** Ce qui change d'un canal à l'autre : la sorte, la borne du jour. */
const CANAUX = {
  email: { sorte: 'message.email', borne: 'emails_max_jour' },
  sms: { sorte: 'message.sms', borne: 'sms_max_jour' },
} as const satisfies Record<Canal, { sorte: SorteOrdre; borne: string }>;

/**
 * À qui un canal peut écrire : `null`, au vrai destinataire (la production, et
 * elle seule) ; une adresse ou un numéro, au détournement ; ou la raison pour
 * laquelle rien ne part. C'est `ENVIRONNEMENT === 'production'`, et lui seul,
 * qui autorise un vrai destinataire : absent ou autre, on détourne — et sans
 * adresse (ou numéro) de détournement valide et unique, rien ne part.
 */
export const destinationDesRemises = (env: Env, canal: Canal = 'email'): { detournement: string | null } | 'detournement_absent' => {
  if (env.ENVIRONNEMENT === 'production') return { detournement: null };
  if (canal === 'sms') {
    const numero = env.DETOURNEMENT_SMS?.trim() ?? '';
    // Exactement un numéro déjà international : le détournement ne se devine pas.
    return /^\+[1-9]\d{7,14}$/.test(numero) ? { detournement: numero } : 'detournement_absent';
  }
  const detournement = env.DETOURNEMENT_EMAIL?.trim() ?? '';
  return ADRESSE_UNIQUE.test(detournement) ? { detournement } : 'detournement_absent';
};

/** Ce qui remet un message composé, et l'issue de la remise. */
type Remetteur = { detournement: string | null; remettre: (m: MessageEmail | MessageSms, page: MiseEnPage) => Promise<Issue> };

/** Le canal des e-mails : Gmail, au nom du compte connecté (§14.6.9). */
const canalEmail = async (env: Env): Promise<Remetteur | RaisonAttente> => {
  const destination = destinationDesRemises(env, 'email');
  if (typeof destination === 'string') return destination;
  const gmail = await ouvrirGmail(env);
  if (typeof gmail === 'string') return gmail;
  return {
    ...destination,
    remettre: (m, page) => {
      const e = m as MessageEmail;
      return gmail.envoyer({
        a: e.destinataire, objet: e.objet, html: e.html, texte: e.texte,
        expediteurNom: page.expediteurNom, repondreA: page.repondreA,
      });
    },
  };
};

/**
 * Le canal des SMS : Brevo, en direct (§14.6.9). Il lui faut la clé, et un nom
 * d'expéditeur dans la mise en page — vide, le canal attend, comme sans clé :
 * Brevo refuserait chaque SMS, et l'on ne fabrique pas un nom à la place de
 * Florent. Une requête pour la mise en page, une par passage.
 */
const canalSms = async (env: Env): Promise<Remetteur | RaisonAttente> => {
  const destination = destinationDesRemises(env, 'sms');
  if (typeof destination === 'string') return destination;
  const cle = await cleBrevo(env);
  if (!cle) return 'brevo_cle_absente';
  const db = baseClients(env);
  const lue = await db.prepare(`
    SELECT corps FROM messages_modeles
    WHERE cle = ?1 AND canal = 'email' AND cible = 'commun' AND deleted_at IS NULL ORDER BY version DESC LIMIT 1`)
    .bind(CLE_MISE_EN_PAGE).first<{ corps: string }>();
  const expediteur = lireMiseEnPage(lue?.corps).smsExpediteur;
  if (!expediteur) return 'sms_expediteur_absent';
  return {
    ...destination,
    remettre: (m) => envoyerSms(cle, { expediteur, telephone: (m as MessageSms).destinataire.telephone, texte: (m as MessageSms).texte, ordre: m.ordre }),
  };
};

/**
 * Pourquoi chaque canal ne remettrait rien maintenant, ou `null` s'il remettrait
 * (vue Flux, 15/12/2026). Les mêmes fonctions que la remise : l'écran dit ce
 * que le passage ferait, pas une copie de sa règle. Aucun appel au dehors.
 */
export const raisonsDesCanaux = async (env: Env): Promise<Record<Canal, RaisonAttente | null>> => {
  const [email, sms] = await Promise.all([canalEmail(env), canalSms(env)]);
  return { email: typeof email === 'string' ? email : null, sms: typeof sms === 'string' ? sms : null };
};

/**
 * Vrai quand la mise en page en service n'a pas de coordonnées bancaires : ni
 * IBAN, ni l'ancienne ligne unique. Le gabarit relit la même chose en
 * TypeScript (`lireMiseEnPage`) ; ce fragment ne sert qu'à trier la file.
 */
const SANS_COORDONNEES = `NOT EXISTS (
  SELECT 1 FROM (
    SELECT corps FROM messages_modeles
    WHERE cle = '${CLE_MISE_EN_PAGE}' AND canal = 'email' AND cible = 'commun' AND deleted_at IS NULL ORDER BY version DESC LIMIT 1
  ) p WHERE json_valid(p.corps)
    AND COALESCE(NULLIF(trim(json_extract(p.corps, '$.iban')), ''), NULLIF(trim(json_extract(p.corps, '$.coordonneesBancaires')), '')) IS NOT NULL)`;

/** Au-delà, une confirmation par SMS n'a plus de sens : la personne a déjà eu l'e-mail. */
const PEREMPTION_CONFIRMATION_SMS_MS = JOUR;

/**
 * Les rappels d'un rendez-vous proche : « c'est demain », « votre questionnaire
 * avant le… ». Retenus plus d'un jour — les envois fermés jusqu'au « go », un canal
 * resté en attente —, ils ne partent plus : ils s'annulent, motif `perime`
 * (13/12/2026, la règle de la confirmation par SMS étendue). À l'ouverture des
 * envois, la file ne se déverse pas en rafale. Le rappel de paiement et la relance
 * d'inscription n'en sont pas : en retard, ils gardent leur sens tant que la
 * séance ou le stage est devant, et leurs propres gardes (déjà réglée) les closent.
 */
export const RAPPELS = ['seance_rappel', 'questionnaire_rappel'] as const;
const PEREMPTION_RAPPEL_MS = JOUR;

/**
 * Le réglage qui retient tous les messages aux clients (lot 2 du 13/12/2026) :
 * 1, ils partent ; 0 ou absent, ils restent `prevu`. Les alertes de Florent ne
 * le lisent pas.
 */
export const ENVOIS_OUVERTS = 'envois_ouverts';

/**
 * Un message composé AU DÉPART, depuis le modèle et les données du moment :
 * le gabarit commun (`@luminose/pratique`, `composerCourriel`), le même que
 * celui de l'aperçu dans Réglages › Pratique › Messages.
 */
export const composer = composerCourriel;

type Candidat = {
  id: string; modele_cle: string | null; objet_type: string; objet_id: string; cle_unicite: string;
  etat: 'prevu' | 'en_cours'; tentatives: number; prevu_le: number; premiere_remise_le: number | null;
};

export type Bilan = {
  examines: number;
  /** Remis et acceptés par le service. */
  remis: number;
  enEchec: number;
  annules: number;
  /** Pourquoi rien n'a été examiné, le cas échéant (le canal des e-mails, sinon celui des SMS). */
  attente?: RaisonAttente;
  /** Les canaux en attente pendant ce passage, et pourquoi. */
  canaux?: Partial<Record<Canal, RaisonAttente>>;
  /** Les envois aux clients sont fermés (`envois_ouverts`) : rien de `prevu` n'a été lu. */
  envoisRetenus?: boolean;
};

/** Clôt un ordre que l'on n'appellera plus, s'il est encore dans l'état observé. */
const clore = (db: D1Database, o: Candidat, etat: 'annule' | 'echec', motif: string, maintenant: number) => [
  db.prepare(`
    UPDATE ordres SET etat = ?2, motif = ?3, termine_le = ?4, updated_at = ?4
    WHERE id = ?1 AND etat = ?5 AND tentatives = ?6`).bind(o.id, etat, motif, maintenant, o.etat, o.tentatives),
  ...(etat === 'echec'
    ? [ouvrirAlerte(db, { sorte: 'message_echec', objetType: 'ordre', objetId: o.id }, maintenant,
        "EXISTS (SELECT 1 FROM ordres WHERE id = ?4 AND etat = 'echec')"),
      // Florent en est prévenu (§14.6.4), s'il l'a voulu : la remise lira son réglage.
      inscrireAlerteEchec(db, o.id, maintenant)]
    : []),
];

/**
 * Remettre les messages dus (SPEC §14.6, §14.6.3, §14.6.9) — e-mails et SMS
 * ensemble : les `prevu` échus — dans la limite : un passage traite un nombre
 * borné d'ordres, tous canaux confondus, et laisse le reste au suivant (§14.7).
 * Requêtes : une lecture, puis au plus cinq allers-retours par ordre — 51 pour
 * la limite de dix, D1 et service compris. Un canal sans configuration n'est
 * pas lu : ses ordres attendent, `prevu`.
 *
 * Un ordre resté `en_cours` au-delà de `ordre_relance_min` — le Worker
 * interrompu entre l'appel et l'écriture de sa réponse — passe en échec
 * (`issue_inconnue`) sans être renvoyé : un message en double vaut moins
 * qu'un message signalé.
 *
 * **Le service n'est appelé qu'après avoir pris l'ordre** par une mise à jour
 * conditionnelle, qui porte l'état et le nombre de tentatives observés à la
 * lecture : deux passages simultanés n'appellent qu'une fois. Pour une première
 * remise, la borne du canal (`emails_max_jour`, `sms_max_jour`) fait partie de
 * la condition — le compte des premières remises des dernières 24 heures, dans
 * la même instruction : ses relances ne comptent pas, et sa dernière place ne
 * se prend pas à deux.
 *
 * Ni le destinataire, ni le texte, ni la réponse du service ne sont
 * journalisés ou rangés : l'identifiant rendu, et un motif court.
 */
export const releverLesOrdres = async (env: Env, maintenant: number, limite = 10): Promise<Bilan> => {
  const bilan: Bilan = { examines: 0, remis: 0, enEchec: 0, annules: 0 };
  const canaux: Record<Canal, Remetteur | RaisonAttente> = { email: await canalEmail(env), sms: await canalSms(env) };
  const attente = (c: Canal) => (typeof canaux[c] === 'string' ? canaux[c] as RaisonAttente : undefined);
  bilan.canaux = Object.fromEntries((['email', 'sms'] as const).filter(attente).map((c) => [c, attente(c)]));
  const db = baseClients(env);
  // Les envois retenus jusqu'au « go » : aucun canal n'est actif. Un ordre resté
  // `en_cours` d'avant la fermeture se clôt quand même (il est peut-être parti).
  const ouverts = Number((await db.prepare('SELECT valeur FROM reglages WHERE cle = ?1').bind(ENVOIS_OUVERTS).first<{ valeur: number }>())?.valeur ?? 0) === 1;
  if (!ouverts) bilan.envoisRetenus = true;
  const actifs = ouverts ? (['email', 'sms'] as const).filter((c) => !attente(c)) : [];
  if (!actifs.length && ouverts) return { ...bilan, attente: attente('email') };
  const resolus = new Set<Canal>();

  // Le message du virement, sans coordonnées bancaires, attend (garde-fou du 06/12/2026) :
  // marqué pour « À traiter », et tenu hors de la lecture, pour qu'une file de ces messages
  // en attente ne prenne pas la place des autres.
  const [, reglages, dus] = await db.batch([
    db.prepare(`
      UPDATE ordres SET motif = ?3, updated_at = ?1
      WHERE ${SANS_COORDONNEES} AND sorte = 'message.email' AND modele_cle = ?2 AND etat = 'prevu' AND prevu_le <= ?1 AND motif IS NOT ?3`)
      .bind(maintenant, MESSAGE_DU_VIREMENT, MOTIF_SANS_COORDONNEES),
    db.prepare("SELECT cle, valeur FROM reglages WHERE cle IN ('ordre_tentatives_max')"),
    db.prepare(`
      SELECT id, sorte, modele_cle, objet_type, objet_id, cle_unicite, etat, tentatives, prevu_le, premiere_remise_le FROM ordres
      WHERE (sorte IN (SELECT value FROM json_each(?3)) AND etat = 'prevu' AND prevu_le <= ?1 AND NOT (modele_cle IS ?4 AND ${SANS_COORDONNEES}))
        OR (sorte IN ('message.email', 'message.sms') AND etat = 'en_cours'
          AND confie_le <= ?1 - COALESCE((SELECT valeur FROM reglages WHERE cle = 'ordre_relance_min'), 15) * ${MINUTE})
      ORDER BY prevu_le, id LIMIT ?2`).bind(maintenant, limite, JSON.stringify(actifs.map((c) => CANAUX[c].sorte)), MESSAGE_DU_VIREMENT),
  ]);
  const tentativesMax = Number((reglages.results as { valeur: number }[])[0]?.valeur ?? 5);

  for (const o of dus.results as (Candidat & { sorte: SorteOrdre })[]) {
    bilan.examines += 1;
    const canal: Canal = o.sorte === 'message.sms' ? 'sms' : 'email';
    // Pris, appelé, et jamais écrit : on ne sait pas s'il est parti. Signalé, pas renvoyé.
    if (o.etat === 'en_cours') {
      await db.batch(clore(db, o, 'echec', 'issue_inconnue', maintenant));
      bilan.enEchec += 1;
      continue;
    }
    // Un canal passé en attente pendant ce passage (accès refusé) : ses ordres attendent.
    if (attente(canal)) continue;
    // Un rappel retenu plus d'un jour ne part plus : il s'annule, avec son motif.
    if (o.etat === 'prevu' && (RAPPELS as readonly string[]).includes(o.modele_cle ?? '') && maintenant - Number(o.prevu_le) > PEREMPTION_RAPPEL_MS) {
      await db.batch(clore(db, o, 'annule', 'perime', maintenant));
      bilan.annules += 1;
      continue;
    }
    const remetteur = canaux[canal] as Remetteur;
    // Une confirmation par SMS restée en attente (Brevo relié plus tard) ne part plus.
    if (canal === 'sms' && o.etat === 'prevu' && (o.modele_cle === 'seance_confirmation' || o.modele_cle === 'seance_deplacement' || o.modele_cle === 'seance_avancee')
      && maintenant - Number(o.prevu_le) > PEREMPTION_CONFIRMATION_SMS_MS) {
      await db.batch(clore(db, o, 'annule', 'perime', maintenant));
      bilan.annules += 1;
      continue;
    }

    // Revérifier que l'ordre a encore lieu d'être, et composer le message. Le texte est
    // celui de la cible la plus précise qui en a un (lot 07) : le type de la séance,
    // l'évènement ou son type pour une inscription, sinon le texte commun.
    const [texteLu, identiteLue, miseEnPageLue] = await db.batch([
      lireTexteInstruction(db, o.modele_cle ?? '', canal, o.objet_type, o.objet_id, CIBLE_DU_QUESTIONNAIRE),
      lireIdentite(db, o.objet_type === 'questionnaire' ? o.objet_id : ''),
      db.prepare(`
        SELECT corps FROM messages_modeles
        WHERE cle = ?1 AND canal = 'email' AND cible = 'commun' AND deleted_at IS NULL ORDER BY version DESC LIMIT 1`).bind(CLE_MISE_EN_PAGE),
    ]);
    // Une séance (confirmation, rappels, déplacement, annulation) ou une inscription : relue
    // au départ — toujours dans l'état attendu — et ses valeurs composées depuis la fiche.
    let valeurs: Record<string, string> = {};
    let vu: { destinataire: { prenom: string; nom: string; email: string | null; telephone?: string | null } | null } | null;
    let retenu = resoudreTexte(texteLu.results as { cible: string; etat: string | null; objet: string | null; corps: string | null }[]);
    if (o.objet_type === 'seance' || o.objet_type === 'inscription' || o.objet_type === 'commande_oracle') {
      const m = o.objet_type === 'commande_oracle' ? await messageDeCommande(db, o.objet_id)
        : o.objet_type === 'inscription' ? await messageDInscription(env, db, o.cle_unicite, maintenant)
        // Un créneau libéré (§14.6.8) : l'ordre désigne la séance qu'il propose d'avancer.
        : o.modele_cle === MESSAGE_CRENEAU ? await messageDeCreneau(env, db, o.cle_unicite, maintenant)
          : await messageDeSeance(env, db, o.cle_unicite, maintenant);
      if ('annuler' in m) {
        await db.batch(clore(db, o, 'annule', m.annuler, maintenant));
        bilan.annules += 1;
        continue;
      }
      vu = { destinataire: m.destinataire };
      valeurs = m.valeurs;
      // Les infos pratiques d'un stage : le texte de la version envoyée, pas un modèle.
      const infos = (m as { texteInfos?: { objet: string | null; corps: string } }).texteInfos;
      if (o.modele_cle === CLE_INFOS && infos) retenu = { off: false, objet: infos.objet, corps: infos.corps, cible: 'evenement' };
    } else {
      vu = destinataireDepuis(identiteLue.results?.[0] as { identite?: unknown } | undefined);
    }
    // Coupé pour ce type, ce stage ou ce type de stage : rien ne part, sans alerte.
    if (retenu?.off) {
      await db.batch(clore(db, o, o.etat === 'prevu' ? 'annule' : 'echec', 'message_coupe', maintenant));
      if (o.etat === 'prevu') bilan.annules += 1; else bilan.enEchec += 1;
      continue;
    }
    const modele = retenu && !retenu.off ? retenu : undefined;
    const miseEnPage = lireMiseEnPage((miseEnPageLue.results?.[0] as { corps?: string } | undefined)?.corps);
    const telephone = canal === 'sms' ? telephoneInternational(vu?.destinataire?.telephone) : null;
    // Sans texte, un SMS n'a pas été voulu : il s'annule. Un e-mail, lui, attend son texte.
    const sansModeleSms = canal === 'sms' && !modele?.corps.trim();
    if (!vu || !vu.destinataire || (canal === 'email' ? !vu.destinataire.email : !telephone) || sansModeleSms) {
      // L'objet a disparu (effacé), ou il n'y a personne à qui écrire. Un ordre
      // déjà remis ne se reprend pas : il reste tracé, en échec.
      const motif = !vu ? 'objet_absent' : sansModeleSms ? 'modele_absent' : 'sans_destinataire';
      await db.batch(clore(db, o, o.etat === 'prevu' ? 'annule' : 'echec', motif, maintenant));
      if (o.etat === 'prevu') bilan.annules += 1; else bilan.enEchec += 1;
      continue;
    }
    // Garde-fou du 06/12/2026 : « Votre place est gardée, le temps de votre virement »
    // sans coordonnées bancaires laisserait la personne sans moyen de payer. Il ne part
    // pas ; il attend, et « À traiter » dit pourquoi (motif lu par `lireAujourdhui`).
    // Saisies dans Réglages, il part au passage suivant.
    if (canal === 'email' && o.modele_cle === MESSAGE_DU_VIREMENT && !miseEnPage.iban) {
      await db.prepare(`UPDATE ordres SET motif = ?2, updated_at = ?3 WHERE id = ?1 AND etat = 'prevu' AND motif IS NOT ?2`)
        .bind(o.id, MOTIF_SANS_COORDONNEES, maintenant).run();
      continue;
    }
    const nom = `${vu.destinataire.prenom} ${vu.destinataire.nom}`.trim();
    const tout = { coordonnees_bancaires: coordonneesBancaires(miseEnPage), mon_telephone: miseEnPage.telephone, prenom: vu.destinataire.prenom, ...valeurs };
    let message: MessageEmail | MessageSms | null = null;
    if (canal === 'sms') {
      const texte = composerSms(modele!.corps, tout, miseEnPage.finSms);
      const sms: MessageSms = {
        ordre: o.id, type: 'message.sms',
        destinataire: { nom, telephone: remetteur.detournement ?? telephone! },
        texte: remetteur.detournement ? `[Recette] ${texte}` : texte,
      };
      message = messageSms.safeParse(sms).success ? sms : null;
    } else {
      const compose = modele ? composer(modele, tout, miseEnPage, familleDuMessage(o.modele_cle)) : null;
      const email: MessageEmail | null = compose && compose.objet ? {
        ordre: o.id,
        type: 'message.email',
        destinataire: { nom, email: remetteur.detournement ?? vu.destinataire.email! },
        objet: remetteur.detournement ? `[Recette] ${compose.objet}` : compose.objet,
        html: compose.html,
        texte: compose.texte,
        pieces: [],
      } : null;
      message = email && messageEmail.safeParse(email).success ? email : null;
    }
    if (!message) {
      // Sans modèle utilisable, l'ordre attend : le texte viendra.
      await ouvrirAlerte(db, { sorte: 'modele_absent', objetType: 'modele', objetId: o.modele_cle ?? '' }, maintenant).run();
      continue;
    }

    // Prendre l'ordre avant d'appeler.
    const prise = await db.prepare(`
      UPDATE ordres SET
        etat = 'en_cours', tentatives = tentatives + 1, confie_le = ?2,
        premiere_remise_le = COALESCE(premiere_remise_le, ?2), updated_at = ?2
      WHERE id = ?1 AND etat = ?3 AND tentatives = ?4
        AND (premiere_remise_le IS NOT NULL OR (
          SELECT COUNT(*) FROM ordres WHERE sorte = ?5 AND premiere_remise_le > ?2 - ${JOUR}
        ) < COALESCE((SELECT valeur FROM reglages WHERE cle = ?6), 0))`)
      .bind(o.id, maintenant, o.etat, o.tentatives, CANAUX[canal].sorte, CANAUX[canal].borne).run();
    if (prise.meta.changes !== 1) {
      // Pris par un autre passage — ou la borne : l'ordre n'a pas bougé.
      const encore = await db.prepare('SELECT 1 AS la FROM ordres WHERE id = ?1 AND etat = ?2 AND tentatives = ?3')
        .bind(o.id, o.etat, o.tentatives).first();
      if (encore) await alerteBorne(db, CANAUX[canal].borne, maintenant).run();
      continue;
    }

    const issue = await remetteur.remettre(message, miseEnPage);
    const pris: Candidat = { ...o, etat: 'en_cours', tentatives: o.tentatives + 1 };
    const suite = await ecrireLIssue(db, pris, issue, canal, tentativesMax, maintenant, !resolus.has(canal));
    if (suite === 'fait') { bilan.remis += 1; resolus.add(canal); }
    else if (suite === 'echec') bilan.enEchec += 1;
    else if (suite === 'acces') {
      canaux[canal] = 'acces_refuse';
      bilan.canaux = { ...bilan.canaux, [canal]: 'acces_refuse' };
    }
  }
  return bilan;
};

/**
 * Écrire l'issue d'une remise (§14.6.9), sous l'état pris : `en_cours`, à
 * cette tentative. Rend ce que le passage doit en compter.
 *
 *   - `fait` : l'identifiant rendu par le service, rien d'autre ; la première
 *     réussite du canal dans le passage résout son alerte d'attente ;
 *   - `passagere` : de nouveau `prevu`, pour le passage suivant — au-delà de
 *     `ordre_tentatives_max`, l'échec ;
 *   - `acces` : de nouveau `prevu`, sa tentative rendue (et sa première remise,
 *     qui comptait dans la borne du jour) ; le canal est en attente, et
 *     l'alerte `canal_en_attente` le dit ;
 *   - `refus`, `inconnue` : l'échec, et ses alertes. Jamais renvoyé.
 */
export const ecrireLIssue = async (
  db: D1Database, pris: Candidat, issue: Issue, canal: string, tentativesMax: number, maintenant: number, resoudre = true,
): Promise<'fait' | 'echec' | 'prevu' | 'acces'> => {
  if (issue.issue === 'fait') {
    await db.batch([
      db.prepare(`
        UPDATE ordres SET etat = 'fait', termine_le = ?2, resultat = ?3, motif = NULL, updated_at = ?2
        WHERE id = ?1 AND etat = 'en_cours' AND tentatives = ?4`)
        .bind(pris.id, maintenant, issue.identifiant ? JSON.stringify({ identifiant_externe: issue.identifiant.slice(0, 200) }) : null, pris.tentatives),
      ...(resoudre ? [db.prepare(`
        UPDATE alertes SET resolue_le = ?2, updated_at = ?2
        WHERE sorte = 'canal_en_attente' AND objet_type = 'canal' AND objet_id = ?1 AND resolue_le IS NULL`).bind(canal, maintenant)] : []),
    ]);
    return 'fait';
  }
  if (issue.issue === 'acces') {
    await db.batch([
      db.prepare(`
        UPDATE ordres SET etat = 'prevu', tentatives = tentatives - 1, premiere_remise_le = ?3, motif = ?4, updated_at = ?2
        WHERE id = ?1 AND etat = 'en_cours' AND tentatives = ?5`)
        .bind(pris.id, maintenant, pris.premiere_remise_le ?? null, issue.motif, pris.tentatives),
      ouvrirAlerte(db, { sorte: 'canal_en_attente', objetType: 'canal', objetId: canal }, maintenant),
    ]);
    return 'acces';
  }
  if (issue.issue === 'passagere' && pris.tentatives < tentativesMax) {
    await db.prepare(`
      UPDATE ordres SET etat = 'prevu', motif = ?3, updated_at = ?2
      WHERE id = ?1 AND etat = 'en_cours' AND tentatives = ?4`).bind(pris.id, maintenant, issue.motif, pris.tentatives).run();
    return 'prevu';
  }
  await db.batch(clore(db, pris, 'echec', issue.issue === 'passagere' ? 'trop_de_tentatives' : issue.motif, maintenant));
  return 'echec';
};
