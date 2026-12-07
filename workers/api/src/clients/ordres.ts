/**
 * Les ordres : ce que gestion demande à Make (SPEC §14.2, règle 9 ; §14.6).
 *
 * Gestion décide, Make exécute. Un ordre porte une sorte, l'objet concerné,
 * une échéance, un état et une clé d'unicité — **ni adresse, ni numéro, ni
 * texte** : le message se compose au départ, depuis le modèle et la fiche du
 * moment, et ne se range nulle part.
 */
import { messageEmail, messageSms, type MessageEmail, type MessageSms, type SorteOrdre } from '@luminose/contrat';
import { composerCourriel, composerSms, coordonneesBancaires, familleDuMessage, lireMiseEnPage, telephoneInternational } from '@luminose/pratique';
import type { Env } from '../env';
import { newId } from '../db';
import { baseClients } from './base';
import { ouvrirAlerte, alerteBorne } from './alertes';
import { lireIdentite, destinataireDepuis, CIBLE_DU_QUESTIONNAIRE } from './sensible';
import { messageDeSeance, type Canal } from './messages-seances';
import { messageDInscription } from './messages-inscriptions';
import { messageDeCreneau, MESSAGE_CRENEAU } from './liberation';
import { CLE_INFOS, CLE_MISE_EN_PAGE, MESSAGE_DU_VIREMENT, MOTIF_SANS_COORDONNEES, lireTexteInstruction, resoudreTexte } from './messages';
import { inscrireAlerteEchec } from './notifications';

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

// ─── Remettre les ordres à Make ─────────────────────────────────────────────

/**
 * L'en-tête qui porte le secret de gestion vers Make. Le nom est à confirmer
 * en S2b contre le scénario de recette : c'est celui qu'attend un webhook Make
 * protégé par une clé d'API.
 */
export const EN_TETE_SECRET_MAKE = 'x-make-apikey';

/** Le délai donné à Make pour accuser réception d'une remise. Sa réponse n'est pas une confirmation. */
const DELAI_REMISE_MS = 10_000;
const MINUTE = 60_000;
const JOUR = 24 * 3_600_000;

/** Une adresse, et une seule : ni liste, ni nom, ni espace. */
const ADRESSE_UNIQUE = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/;

/** Ce qu'il faut avant toute remise. Absent, rien n'est appelé et rien ne casse. */
type Configuration = { webhook: string; secret: string; detournement: string | null };

export type RaisonAttente = 'webhook_absent' | 'secret_absent' | 'detournement_absent';

/** Ce qui change d'un canal à l'autre : le webhook, le détournement, la borne. */
const CANAUX = {
  email: { sorte: 'message.email', borne: 'emails_max_jour' },
  sms: { sorte: 'message.sms', borne: 'sms_max_jour' },
} as const satisfies Record<Canal, { sorte: SorteOrdre; borne: string }>;

/**
 * La configuration des remises d'un canal, ou la raison pour laquelle on ne
 * remet rien. C'est `ENVIRONNEMENT === 'production'`, et lui seul, qui
 * autorise un vrai destinataire : absent ou autre, on détourne — et sans
 * adresse (ou numéro) de détournement valide et unique, rien ne part.
 */
export const configurationDesRemises = (env: Env, canal: Canal = 'email'): Configuration | RaisonAttente => {
  const webhook = (canal === 'sms' ? env.MAKE_WEBHOOK_MESSAGE_SMS : env.MAKE_WEBHOOK_MESSAGE_EMAIL)?.trim();
  const secret = env.MAKE_SECRET?.trim();
  if (!webhook || !/^https:\/\//.test(webhook)) return 'webhook_absent';
  if (!secret) return 'secret_absent';
  if (env.ENVIRONNEMENT === 'production') return { webhook, secret, detournement: null };
  if (canal === 'sms') {
    const numero = env.DETOURNEMENT_SMS?.trim() ?? '';
    // Exactement un numéro déjà international : le détournement ne se devine pas.
    return /^\+[1-9]\d{7,14}$/.test(numero) ? { webhook, secret, detournement: numero } : 'detournement_absent';
  }
  const detournement = env.DETOURNEMENT_EMAIL?.trim() ?? '';
  return ADRESSE_UNIQUE.test(detournement) ? { webhook, secret, detournement } : 'detournement_absent';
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
 * Un message composé AU DÉPART, depuis le modèle et les données du moment :
 * le gabarit commun (`@luminose/pratique`, `composerCourriel`), le même que
 * celui de l'aperçu dans Réglages › Pratique › Messages.
 */
export const composer = composerCourriel;

type Candidat = { id: string; modele_cle: string | null; objet_type: string; objet_id: string; cle_unicite: string; etat: 'prevu' | 'confie_a_make'; tentatives: number; prevu_le: number };

export type Bilan = {
  examines: number;
  remis: number;
  enEchec: number;
  annules: number;
  /** Pourquoi rien n'a été examiné, le cas échéant. */
  attente?: RaisonAttente;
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
 * Remettre à Make les messages dus (SPEC §14.6, §14.6.3) — e-mails et SMS
 * ensemble : les `prevu` échus, et les `confie_a_make` non confirmés depuis
 * `ordre_relance_min` — dans la limite : un passage traite un nombre borné
 * d'ordres, tous canaux confondus, et laisse le reste au suivant (§14.7).
 * Requêtes : une lecture, puis au plus quatre allers-retours par ordre — 41
 * pour la limite de dix. Un canal sans configuration n'est pas lu : ses
 * ordres attendent, `prevu`.
 *
 * **Make n'est appelé qu'après avoir pris l'ordre** par une mise à jour
 * conditionnelle, qui porte l'état et le nombre de tentatives observés à la
 * lecture : deux passages simultanés n'appellent qu'une fois. Pour une première
 * remise, la borne du canal (`emails_max_jour`, `sms_max_jour`) fait partie de
 * la condition — le compte des premières remises des dernières 24 heures, dans
 * la même instruction : ses relances ne comptent pas, et sa dernière place ne
 * se prend pas à deux.
 *
 * Ni l'adresse du webhook, ni le destinataire, ni le texte ne sont journalisés
 * ou rangés.
 */
export const releverLesOrdres = async (env: Env, maintenant: number, limite = 10): Promise<Bilan> => {
  const bilan: Bilan = { examines: 0, remis: 0, enEchec: 0, annules: 0 };
  const configurations = { email: configurationDesRemises(env, 'email'), sms: configurationDesRemises(env, 'sms') };
  const actifs = (['email', 'sms'] as const).filter((c) => typeof configurations[c] !== 'string');
  if (!actifs.length) return { ...bilan, attente: configurations.email as RaisonAttente };
  const db = baseClients(env);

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
      SELECT id, sorte, modele_cle, objet_type, objet_id, cle_unicite, etat, tentatives, prevu_le FROM ordres
      WHERE sorte IN (SELECT value FROM json_each(?3)) AND (
        (etat = 'prevu' AND prevu_le <= ?1 AND NOT (modele_cle IS ?4 AND ${SANS_COORDONNEES}))
        OR (etat = 'confie_a_make' AND confie_le <= ?1 - COALESCE((SELECT valeur FROM reglages WHERE cle = 'ordre_relance_min'), 15) * ${MINUTE})
      )
      ORDER BY prevu_le, id LIMIT ?2`).bind(maintenant, limite, JSON.stringify(actifs.map((c) => CANAUX[c].sorte)), MESSAGE_DU_VIREMENT),
  ]);
  const tentativesMax = Number((reglages.results as { valeur: number }[])[0]?.valeur ?? 5);

  for (const o of dus.results as (Candidat & { sorte: SorteOrdre })[]) {
    bilan.examines += 1;
    const canal: Canal = o.sorte === 'message.sms' ? 'sms' : 'email';
    const configuration = configurations[canal] as Configuration;

    // Représenté trop de fois sans confirmation : un échec, que Florent regarde.
    if (o.etat === 'confie_a_make' && o.tentatives >= tentativesMax) {
      await db.batch(clore(db, o, 'echec', 'sans_confirmation', maintenant));
      bilan.enEchec += 1;
      continue;
    }
    // Une confirmation par SMS restée en attente (webhook posé plus tard) ne part plus.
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
    if (o.objet_type === 'seance' || o.objet_type === 'inscription') {
      const m = o.objet_type === 'inscription' ? await messageDInscription(env, db, o.cle_unicite, maintenant)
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
        destinataire: { nom, telephone: configuration.detournement ?? telephone! },
        texte: configuration.detournement ? `[Recette] ${texte}` : texte,
      };
      message = messageSms.safeParse(sms).success ? sms : null;
    } else {
      const compose = modele ? composer(modele, tout, miseEnPage, familleDuMessage(o.modele_cle)) : null;
      const email: MessageEmail | null = compose && compose.objet ? {
        ordre: o.id,
        type: 'message.email',
        destinataire: { nom, email: configuration.detournement ?? vu.destinataire.email! },
        objet: configuration.detournement ? `[Recette] ${compose.objet}` : compose.objet,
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
        etat = 'confie_a_make', tentatives = tentatives + 1, confie_le = ?2,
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

    try {
      await fetch(configuration.webhook, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [EN_TETE_SECRET_MAKE]: configuration.secret },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(DELAI_REMISE_MS),
      });
    } catch {
      // L'ordre est pris : il sera représenté après le délai. Un code, rien d'autre.
      console.warn('incident: remise_make_echouee');
    }
    bilan.remis += 1;
  }
  return bilan;
};
