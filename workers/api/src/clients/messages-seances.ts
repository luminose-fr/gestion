/**
 * Les messages d'une séance (SPEC §14.6, §14.6.3, §14.12) : la confirmation et
 * le rappel, par e-mail et par SMS ; l'annulation, par e-mail.
 *
 * **Inscrire** : des ordres, ni adresse ni texte (§14.6). La clé d'unicité porte
 * la séance et sa **révision** : un déplacement fait de nouveaux messages, et
 * ceux de l'ancienne date tombent d'eux-mêmes à la remise, la révision ayant
 * changé. Rejouée, l'inscription ne double rien (`ON CONFLICT DO NOTHING`).
 *
 * **Composer, au départ** (`messageDeSeance`) : juste avant la remise à Gmail ou à Brevo,
 * gestion relit la séance — toujours prévue (ou annulée, pour l'annulation), à
 * la même révision, avec quelqu'un à qui écrire — et compose les valeurs du
 * modèle depuis la séance et la fiche du moment.
 *
 * La confirmation part une fois l'agenda écrit, quand il est relié (contrat
 * §3.1, point 3) : c'est l'appelant qui choisit le moment. Une séance reprise de
 * Notion n'en reçoit aucun.
 */
import { CHEMINS_DU_SITE, pageDuSite } from '../reglages';
import { lienDePaiement, seancePayable } from './paiements';
import type { Env } from '../env';
import { instantDuRappel, REGLAGES_DES_RAPPELS } from '@luminose/pratique';
import { inscrireOrdre } from './ordres';
import { secretDesPortes, signerJeton } from './jetons';

const HEURE = 3_600_000;
/**
 * Par carte, depuis le site (16/12/2026) : l'e-mail de confirmation attend que le
 * paiement ait pu aboutir, et dit alors s'il est reçu ou redonne le lien. Payé plus tôt,
 * il part au passage suivant (`confirmerPaiement`). Le SMS, lui, part tout de suite.
 */
export const ATTENTE_CONFIRMATION_CARTE_MS = 15 * 60_000;

export type ModeleSeance = 'seance_confirmation' | 'seance_rappel' | 'seance_annulation' | 'seance_paiement_rappel' | 'seance_deplacement' | 'seance_avancee'
  | 'questionnaire_rappel';
export type Canal = 'email' | 'sms';

/** Un SMS porte le préfixe `sms:` : la clé d'unicité vaut pour toutes les sortes. */
export const cle = (modele: ModeleSeance, seanceId: string, revision: number, canal: Canal = 'email') =>
  `${canal === 'sms' ? 'sms:' : ''}${modele}:${seanceId}:${revision}`;

/** Lire la clé d'un ordre de séance : le canal, le modèle, la séance, la révision. `null` : ce n'en est pas un. */
export const lireCle = (cleUnicite: string): { canal: Canal; modele: ModeleSeance; seanceId: string; revision: number } | null => {
  const m = /^(sms:)?(seance_confirmation|seance_rappel|seance_annulation|seance_paiement_rappel|seance_deplacement|seance_avancee|questionnaire_rappel):(.+):(\d+)$/.exec(cleUnicite);
  return m ? { canal: m[1] ? 'sms' : 'email', modele: m[2] as ModeleSeance, seanceId: m[3], revision: Number(m[4]) } : null;
};

/**
 * Inscrire les messages qui reviennent à la séance dans son état présent. Un
 * aller-retour de lecture, un d'écriture.
 *
 * - **Prévue** : la confirmation — ou, après un déplacement, le message de
 *   déplacement si « Prévenir la personne » était cochée, rien sinon —, puis
 *   les rappels et le rappel de paiement, s'il reste le temps de les faire
 *   partir. Un déplacement avance la révision : les rappels de l'ancienne date
 *   tombent d'eux-mêmes à la remise, ceux de la nouvelle s'inscrivent ici.
 * - **Annulée** : l'annulation, sauf si la case était décochée.
 *
 * Les rappels partent **à heure fixe** (décision de Florent, 30/11/2026) : J-n
 * à `rappel_heure`, heure de Paris (`instantDuRappel`). Le délai réglé en
 * heures se lit en jours entiers. Le rappel de paiement (lot 07) suit la même
 * règle, à `rappel_paiement_avant_h` ; il ne s'inscrit que pour une séance
 * payante, et c'est au départ qu'on vérifie qu'elle n'est toujours pas réglée.
 *
 * Un SMS s'inscrit sans regarder s'il y a un numéro ni un texte : c'est au
 * départ qu'on le sait, et qu'il s'annule sinon (§14.6).
 */
export const inscrireMessagesSeance = async (db: D1Database, seanceId: string, maintenant: number): Promise<number> => {
  const [lu, reglage, mouvement, annulee] = await db.batch([
    db.prepare(`SELECT s.id, s.statut, s.revision, s.debut, s.origine, s.montant_centimes, s.etat_paiement, s.questionnaire_id,
      s.mode_paiement, s.created_at, t.questionnaire_requis FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id WHERE s.id = ?1`).bind(seanceId),
    lireReglagesDesRappels(db),
    db.prepare('SELECT nature, par, revision, prevenir FROM seances_mouvements WHERE seance_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1').bind(seanceId),
    // L'annulation de la révision d'avant est-elle partie ? Rétablie, la séance ne se
    // reconfirme que si la personne a appris l'annulation (16/12/2026).
    db.prepare(`SELECT EXISTS (SELECT 1 FROM ordres o WHERE o.objet_type = 'seance' AND o.objet_id = s.id AND o.etat = 'fait'
      AND o.cle_unicite IN ('seance_annulation:' || s.id || ':' || (s.revision - 1), 'sms:seance_annulation:' || s.id || ':' || (s.revision - 1))) AS prevenue
      FROM seances s WHERE s.id = ?1`).bind(seanceId),
  ]);
  const annulationPartie = Number((annulee.results?.[0] as { prevenue?: number } | undefined)?.prevenue ?? 0) === 1;
  const s = lu.results?.[0] as (SeanceDesRappels & { statut: string; origine: string; created_at: number }) | undefined;
  if (!s || s.origine === 'import') return 0;
  const r = reglagesDesRappels(reglage.results as { cle: string; valeur: number }[]);
  const m = mouvement.results?.[0] as { nature: string; par: string; revision: number; prevenir: number } | undefined;
  const objet = { objetType: 'seance', objetId: s.id };
  const revision = Number(s.revision);
  const instructions: D1PreparedStatement[] = [];
  const inscrire = (canal: Canal, modele: ModeleSeance, prevuLe: number) => instructions.push(inscrireOrdre(db, {
    sorte: canal === 'sms' ? 'message.sms' : 'message.email', modeleCle: modele, ...objet, prevuLe,
    cleUnicite: cle(modele, s.id, revision, canal),
  }, maintenant));

  if (s.statut === 'prevue') {
    const deplacee = m?.nature === 'deplacee' && Number(m.revision) === revision;
    // Rétablie sans que la personne ait su l'annulation : rien n'a changé pour elle, pas de confirmation.
    const retablieSansBruit = m?.nature === 'retablie' && Number(m.revision) === revision && !annulationPartie;
    // Réservée à l'instant sur le site, à payer par carte : l'e-mail attend l'issue du paiement.
    const carteEnCours = s.origine === 'site' && s.mode_paiement === 'carte' && s.etat_paiement === 'a_payer'
      && maintenant - Number(s.created_at) < ATTENTE_CONFIRMATION_CARTE_MS;
    for (const canal of ['email', 'sms'] as const) {
      if (retablieSansBruit) continue;
      if (!deplacee) {
        inscrire(canal, 'seance_confirmation', canal === 'email' && carteEnCours ? Number(s.created_at) + ATTENTE_CONFIRMATION_CARTE_MS : maintenant);
      }
      // Avancé par la personne elle-même, sur un créneau libéré (§14.6.8) : « Votre rendez-vous
      // est bien déplacé », et non « Comme convenu ». Toujours : c'est elle qui l'a demandé.
      else if (m!.par === 'personne') inscrire(canal, 'seance_avancee', maintenant);
      else if (Number(m!.prevenir) === 1) inscrire(canal, 'seance_deplacement', maintenant);
    }
    for (const x of rappelsDeLaSeance(s, r, maintenant)) if (x.prevuLe !== null) inscrire(x.canal, x.modele, x.prevuLe);
    // Le virement choisi : à J-2, Florent vérifie qu'il est arrivé (16/12/2026). La clé porte la
    // révision ; au départ, l'alerte s'annule si la séance est réglée, déplacée ou annulée.
    const virement = alerteDuVirement(s, r, maintenant);
    if (virement !== null) {
      instructions.push(inscrireOrdre(db, {
        sorte: 'notification.florent', modeleCle: null, ...objet, prevuLe: virement, cleUnicite: cleAlerteVirement(s.id, revision),
      }, maintenant));
    }
  } else if (s.statut === 'annulee' && Number(s.debut) > maintenant && !(m?.nature === 'annulee' && Number(m.prevenir) === 0)) {
    for (const canal of ['email', 'sms'] as const) inscrire(canal, 'seance_annulation', maintenant);
  }
  if (!instructions.length) return 0;
  const res = await db.batch(instructions);
  return res.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
};

// ─── Les rappels : une règle, deux usages ───────────────────────────────────

// Les réglages dont dépend l'instant d'un rappel (`@luminose/pratique`, vue Flux du 15/12/2026 : les changer les recalcule).
export type ReglagesDesRappels = Record<(typeof REGLAGES_DES_RAPPELS)[number], number>;

export const lireReglagesDesRappels = (db: D1Database) =>
  db.prepare(`SELECT cle, valeur FROM reglages WHERE cle IN (${REGLAGES_DES_RAPPELS.map((k) => `'${k}'`).join(', ')})`);

/** Les valeurs lues, et celles d'avant leur création pour un réglage absent. */
export const reglagesDesRappels = (lignes: { cle: string; valeur: number }[]): ReglagesDesRappels => {
  const lu = Object.fromEntries(lignes.map((x) => [x.cle, Number(x.valeur)]));
  return {
    rappel_email_avant_h: lu.rappel_email_avant_h ?? 72, rappel_sms_avant_h: lu.rappel_sms_avant_h ?? 48, rappel_heure: lu.rappel_heure ?? 8,
    rappel_paiement_avant_h: lu.rappel_paiement_avant_h ?? 168, rappel_questionnaire_avant_h: lu.rappel_questionnaire_avant_h ?? 72,
    rappel_virement_avant_h: lu.rappel_virement_avant_h ?? 96,
  };
};

export type SeanceDesRappels = {
  id: string; revision: number; debut: number; montant_centimes: number; etat_paiement: string;
  questionnaire_id: string | null; questionnaire_requis: number | null;
  /** Le règlement choisi : un virement se rappelle à `rappel_virement_avant_h` (J-4), et non à J-7. */
  mode_paiement?: string | null;
};

/** La clé de l'alerte « virement à vérifier » : la séance, à sa révision. */
export const cleAlerteVirement = (seanceId: string, revision: number) => `virement_attendu:${seanceId}:${revision}`;

/**
 * L'instant de l'alerte « virement à vérifier » : J-2 à l'heure des rappels — au plus
 * tôt une heure après maintenant, pour un rendez-vous pris tard. `null` : pas de virement
 * attendu, ou plus le temps de rien vérifier.
 */
export const alerteDuVirement = (s: SeanceDesRappels, r: ReglagesDesRappels, maintenant: number): number | null => {
  if (s.mode_paiement !== 'virement' || s.etat_paiement !== 'a_payer' || Number(s.montant_centimes) <= 0) return null;
  const instant = Math.max(instantDuRappel(Number(s.debut), 2, r.rappel_heure), maintenant + HEURE);
  return instant < Number(s.debut) ? instant : null;
};

export type RappelDeSeance = {
  canal: Canal; modele: ModeleSeance; cle: string;
  /** L'instant réglé, même passé ; `null` : ce rappel n'a pas lieu d'être pour cette séance (délai coupé, condition). */
  instant: number | null;
  /** L'instant où il s'inscrit : `null` s'il tomberait trop tard pour rappeler quoi que ce soit. */
  prevuLe: number | null;
};

/**
 * Les quatre rappels possibles d'une séance prévue, à sa révision : l'e-mail
 * et le SMS de rappel, le rappel de paiement, celui du questionnaire. La même
 * règle sert à l'inscription et au recalcul (`rappels.ts`) : il n'y en a qu'une.
 *
 * Les rappels partent **à heure fixe** (décision de Florent, 30/11/2026) : J-n
 * à `rappel_heure`, heure de Paris (`instantDuRappel`) ; le délai réglé en
 * heures se lit en jours entiers. Le rappel de paiement (lot 07) ne s'inscrit
 * que pour une séance payante — c'est au départ qu'on vérifie qu'elle n'est
 * toujours pas réglée ; celui du questionnaire (lot 5 du 13/12/2026), que pour
 * un type qui le demande, s'il n'est pas arrivé. Un rappel qui partirait moins
 * d'une heure après maintenant ne rappelle rien.
 */
export const rappelsDeLaSeance = (s: SeanceDesRappels, r: ReglagesDesRappels, maintenant: number): RappelDeSeance[] => {
  const debut = Number(s.debut);
  const aHeureFixe = (avantH: number) => instantDuRappel(debut, Math.max(1, Math.round(avantH / 24)), r.rappel_heure);
  const utile = (instant: number) => instant > maintenant + HEURE && instant < debut;
  const rappel = (canal: Canal, modele: ModeleSeance, avantH: number, condition: boolean): RappelDeSeance => {
    const instant = avantH > 0 && condition ? aHeureFixe(avantH) : null;
    return { canal, modele, cle: cle(modele, s.id, Number(s.revision), canal), instant, prevuLe: instant !== null && utile(instant) ? instant : null };
  };
  return [
    rappel('email', 'seance_rappel', r.rappel_email_avant_h, true),
    rappel('sms', 'seance_rappel', r.rappel_sms_avant_h, true),
    rappel('email', 'seance_paiement_rappel', s.mode_paiement === 'virement' ? r.rappel_virement_avant_h : r.rappel_paiement_avant_h,
      Number(s.montant_centimes) > 0 && !REGLEE.includes(s.etat_paiement)),
    rappel('email', 'questionnaire_rappel', r.rappel_questionnaire_avant_h, Number(s.questionnaire_requis) === 1 && !s.questionnaire_id),
  ];
};

/** Une séance dans l'un de ces états n'attend pas de paiement : pas de rappel. */
const REGLEE = ['payee', 'attente_especes', 'offerte', 'annulee'];

// ─── Composer, au départ ────────────────────────────────────────────────────

const ADRESSE = 'au 2 avenue de Verdun, Le Moulin de Barrelles, 31290 Villefranche-de-Lauragais';
const ENREGISTREMENT = 'Pour ma prise de notes, notre entretien pourra être enregistré ; l’enregistrement est effacé une fois mes notes prises.';

/**
 * Un téléphone tel que la personne l'a donné, lisible : un numéro français se lit par
 * paires (« 06 12 34 56 78 », « +33 6 12 34 56 78 »), sans toucher à ses chiffres ;
 * tout autre, tel quel. Le but est qu'elle reconnaisse le sien, ou y voie son erreur.
 */
export const telephoneLisible = (telephone: string) => {
  const brut = telephone.replace(/\s+/g, ' ').trim();
  const compact = brut.replace(/[\s.-]/g, '');
  const national = /^0([1-9])(\d{8})$/.exec(compact);
  const international = /^\+33([1-9])(\d{8})$/.exec(compact);
  const paires = (huit: string) => huit.match(/\d{2}/g)!.join(' ');
  if (national) return `0${national[1]} ${paires(national[2])}`;
  if (international) return `+33 ${international[1]} ${paires(international[2])}`;
  return brut;
};

/**
 * Le lieu d'un rendez-vous, dans une phrase : « au 2 avenue de Verdun… », « en visio : … ».
 * Par téléphone, le numéro donné est écrit en toutes lettres (Florent, 17/12/2026) : la
 * personne le voit, et peut le corriger si elle s'est trompée.
 */
export const lieuDuRendezVous = (mode: unknown, visioUrl: unknown, telephone?: string | null) => mode === 'visio'
  ? (visioUrl ? `en visio : ${visioUrl}` : 'en visio (le lien vous sera envoyé)')
  : mode === 'appel'
    ? (telephone?.trim() ? `par téléphone : je vous appelle au ${telephoneLisible(telephone)}` : 'par téléphone : je vous appelle au numéro que vous m’avez donné')
    : ADRESSE;

const REGLEMENT_SUR_PLACE = 'Pour une séance sur place, vous pouvez aussi régler en espèces le jour même, en me prévenant.';

export type ModeDeReglement = 'carte' | 'virement' | 'especes';

/**
 * Ce que dit un message du règlement d'une séance (Florent, 16/12/2026) : la phrase
 * `{{reglement}}`, et ce qu'il donne pour payer — le lien de paiement, les coordonnées
 * bancaires, la phrase des espèces. **Le choix de la personne décide** : par carte, le
 * lien ; par virement, les coordonnées (et le lien en recours dans le rappel) ; en
 * espèces, ni l'un ni l'autre. Sans choix (les séances d'avant, un rendez-vous posé sans
 * le dire), tout ce qui était donné avant. Réglée ou sans montant : rien à payer.
 */
export const reglementDeLaSeance = (x: {
  modele: ModeleSeance; modePaiement: ModeDeReglement | null; origine: string; etatPaiement: string;
  paye: boolean; montant: string; surPlace: boolean;
}): { phrase: string; lien: boolean; virement: boolean; surPlace: boolean } => {
  const rien = { phrase: '', lien: false, virement: false, surPlace: false };
  if (!x.montant || x.etatPaiement === 'offerte' || x.etatPaiement === 'annulee') return rien;
  if (x.paye) return { ...rien, phrase: x.modele === 'seance_confirmation' ? `Votre règlement de ${x.montant} est bien reçu, merci.` : '' };
  const rappel = x.modele === 'seance_paiement_rappel';
  switch (x.modePaiement) {
    case 'carte':
      return {
        ...rien, lien: true, virement: rappel,
        phrase: x.origine === 'site'
          ? `Votre paiement par carte de ${x.montant} n’a pas abouti : votre rendez-vous est bien gardé, et vous pouvez le régler ici, au moins 3 jours avant la séance.`
          : `Le règlement de ${x.montant} se fait par carte, en ligne, au moins 3 jours avant la séance :`,
      };
    case 'virement':
      return { ...rien, lien: rappel, virement: true, phrase: `Le règlement de ${x.montant} se fait par virement, dès que possible :` };
    case 'especes':
      return { ...rien, phrase: `Le règlement de ${x.montant} se fait en espèces, le jour de la séance.` };
    default:
      return {
        phrase: `Le règlement de ${x.montant} est à faire au moins 3 jours avant la séance.`,
        lien: true, virement: true, surPlace: x.surPlace,
      };
  }
};

/** « 80 € », « 62,50 € ». */
export const euros = (centimes: number) =>
  `${(centimes / 100).toLocaleString('fr-FR', { minimumFractionDigits: centimes % 100 ? 2 : 0, maximumFractionDigits: 2 })} €`;

/** « lundi 4 janvier », à Paris. */
export const jour = (instant: number) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' }).format(instant);

/** « lundi 4 janvier à 9 h 30 », à Paris. */
export const quand = (instant: number) => {
  const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' }).format(instant);
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(instant).map((x) => [x.type, x.value]));
  return `${jour} à ${Number(p.hour)} h ${p.minute}`;
};

/** « 14 décembre », à Paris : la date de l'objet d'un virement. */
export const jourEtMois = (instant: number) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' }).format(instant);

/** « mar. 15 déc. à 14 h 00 », à Paris : l'objet d'une alerte, qui se lit dans une liste. */
export const quandCourt = (instant: number) => {
  const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short' }).format(instant);
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(instant).map((x) => [x.type, x.value]));
  return `${jour} à ${Number(p.hour)} h ${p.minute}`;
};

/** Ce que la personne écrit en objet de son virement : son nom, et la date. */
export const objetVirement = (prenom: string, nom: string, instant: number) =>
  `${`${prenom} ${nom}`.replace(/\s+/g, ' ').trim()}, ${jourEtMois(instant)}`;

export type MessageDeSeance =
  | { annuler: string }
  | { destinataire: { prenom: string; nom: string; email: string | null; telephone: string | null }; valeurs: Record<string, string> };

/**
 * L'ordre a-t-il encore lieu d'être, et que dit-il ? Un aller-retour, plus la
 * signature d'un lien de questionnaire quand il en faut un.
 */
export const messageDeSeance = async (env: Env, db: D1Database, cleUnicite: string, maintenant: number): Promise<MessageDeSeance> => {
  const c = lireCle(cleUnicite);
  if (!c) return { annuler: 'objet_absent' };
  const s = await db.prepare(`
    SELECT s.id, s.statut, s.revision, s.debut, s.mode, s.visio_url, s.identite_recue, s.questionnaire_id, s.liens_version,
      s.montant_centimes, s.etat_paiement, s.mode_paiement, s.origine,
      EXISTS (SELECT 1 FROM paiements p WHERE p.seance_id = s.id AND p.statut = 'reussi') AS paiement_reussi,
      t.libelle AS type, t.nature, t.questionnaire_requis, c.prenom, c.nom, c.email, c.telephone
    FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id
    WHERE s.id = ?1`).bind(c.seanceId).first<Record<string, string | number | null>>();
  if (!s) return { annuler: 'objet_absent' };
  const attendu = c.modele === 'seance_annulation' ? 'annulee' : 'prevue';
  if (s.statut !== attendu || Number(s.revision) !== c.revision) return { annuler: 'seance_changee' };
  // Une confirmation ou un rappel d'une séance déjà commencée n'apprend plus rien : le jour
  // où le canal se branche, il ne doit pas déverser l'arriéré.
  if (c.modele !== 'seance_annulation' && Number(s.debut) <= maintenant) return { annuler: 'seance_passee' };
  // Le rappel de paiement : la condition se réévalue au moment d'envoyer (lot 07, §6).
  if (c.modele === 'seance_paiement_rappel'
    && (REGLEE.includes(String(s.etat_paiement)) || Number(s.paiement_reussi) === 1 || Number(s.montant_centimes) <= 0)) return { annuler: 'deja_reglee' };

  // Le rappel du questionnaire : seulement s'il manque encore, et une seule fois pour la séance,
  // même déplacée (un rappel d'une révision précédente déjà parti compte).
  if (c.modele === 'questionnaire_rappel') {
    if (Number(s.questionnaire_requis) !== 1 || s.questionnaire_id) return { annuler: 'questionnaire_recu' };
    const deja = await db.prepare(`SELECT 1 AS la FROM ordres WHERE objet_type = 'seance' AND objet_id = ?1
      AND modele_cle = 'questionnaire_rappel' AND etat = 'fait' LIMIT 1`).bind(c.seanceId).first();
    if (deja) return { annuler: 'deja_rappele' };
  }

  let recue: { prenom?: string; nom?: string; email?: string; telephone?: string } = {};
  try { recue = JSON.parse(String(s.identite_recue ?? '{}')); } catch { /* sans identité reçue */ }
  const email = (s.email ?? recue.email ?? '').toString().trim() || null;
  const prenom = (s.prenom ?? recue.prenom ?? '').toString().trim();
  const telephone = (s.telephone ?? recue.telephone ?? '').toString().trim() || null;
  if (!prenom) return { destinataire: { prenom: '', nom: '', email: null, telephone: null }, valeurs: {} };

  const debut = Number(s.debut);
  const lieu = lieuDuRendezVous(s.mode, s.visio_url, telephone);
  const montant = Number(s.montant_centimes) > 0 ? euros(Number(s.montant_centimes)) : '';
  const paye = s.etat_paiement === 'payee' || Number(s.paiement_reussi) === 1;
  const reglement = reglementDeLaSeance({
    modele: c.modele, modePaiement: (s.mode_paiement as ModeDeReglement | null) ?? null, origine: String(s.origine ?? ''),
    etatPaiement: String(s.etat_paiement), paye, montant, surPlace: s.mode === 'sur_place' || s.mode === null,
  });

  let questionnaire = '';
  const origine = env.ORIGINE_SITE?.trim();
  if (c.canal === 'email' && c.modele !== 'seance_annulation' && Number(s.questionnaire_requis) === 1 && !s.questionnaire_id && secretDesPortes(env) && origine) {
    const jeton = await signerJeton(env, { usage: 'questionnaire', objet: String(s.id), echeance: debut, version: Number(s.liens_version) });
    const adresse = `${pageDuSite(origine, CHEMINS_DU_SITE.questionnaire)}#r=${jeton}`;
    // Le rappel dit déjà pourquoi : le bouton seul, sans la phrase d'avant.
    questionnaire = c.modele === 'questionnaire_rappel' ? adresse
      : `Avant la séance, merci de remplir le questionnaire de santé (moins de 5 minutes) : ${adresse}`;
  }
  // Sans lien à donner (pas d'adresse du site, pas de secret), le rappel n'a rien à offrir.
  if (c.modele === 'questionnaire_rappel' && !questionnaire) return { annuler: 'sans_lien' };
  return {
    destinataire: { prenom, nom: (s.nom ?? recue.nom ?? '').toString(), email, telephone },
    valeurs: {
      prenom,
      seance: String(s.type ?? 'Séance'),
      jour: jour(debut),
      quand: quand(debut),
      lieu,
      visio: s.mode === 'visio' && s.visio_url ? String(s.visio_url) : '',
      montant,
      // Le lien de paiement (§14.6.6) : seulement par e-mail, pour une séance qui attend un
      // paiement et dans un environnement qui en fabrique. Sinon vide : sa ligne disparaît.
      lien_paiement: c.canal === 'email' && c.modele !== 'seance_annulation' && seancePayable(s) && !paye && reglement.lien
        ? (await lienDePaiement(env, String(s.id), Number(s.liens_version), maintenant)) ?? '' : '',
      // Le règlement choisi décide de ce que l'e-mail donne (16/12/2026) ; vide, la ligne disparaît.
      reglement: reglement.phrase,
      ...(reglement.virement ? {} : { coordonnees_bancaires: '' }),
      reglement_sur_place: reglement.surPlace ? REGLEMENT_SUR_PLACE : '',
      questionnaire,
      enregistrement: c.modele === 'seance_confirmation' && s.nature === 'rencontre' ? ENREGISTREMENT : '',
      // Hors des textes : l'encadré du virement le reprend (06/12/2026).
      objet_virement: objetVirement(prenom, (s.nom ?? recue.nom ?? '').toString(), debut),
    },
  };
};
