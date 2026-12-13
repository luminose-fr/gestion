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
import { instantDuRappel } from '@luminose/pratique';
import { inscrireOrdre } from './ordres';
import { secretDesPortes, signerJeton } from './jetons';

const HEURE = 3_600_000;

export type ModeleSeance = 'seance_confirmation' | 'seance_rappel' | 'seance_annulation' | 'seance_paiement_rappel' | 'seance_deplacement' | 'seance_avancee'
  | 'questionnaire_rappel';
export type Canal = 'email' | 'sms';

/** Un SMS porte le préfixe `sms:` : la clé d'unicité vaut pour toutes les sortes. */
const cle = (modele: ModeleSeance, seanceId: string, revision: number, canal: Canal = 'email') =>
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
  const [lu, reglage, mouvement] = await db.batch([
    db.prepare(`SELECT s.id, s.statut, s.revision, s.debut, s.origine, s.montant_centimes, s.etat_paiement, s.questionnaire_id,
      t.questionnaire_requis FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id WHERE s.id = ?1`).bind(seanceId),
    db.prepare("SELECT cle, valeur FROM reglages WHERE cle IN ('rappel_email_avant_h', 'rappel_sms_avant_h', 'rappel_heure', 'rappel_paiement_avant_h', 'rappel_questionnaire_avant_h')"),
    db.prepare('SELECT nature, par, revision, prevenir FROM seances_mouvements WHERE seance_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1').bind(seanceId),
  ]);
  const s = lu.results?.[0] as {
    id: string; statut: string; revision: number; debut: number; origine: string; montant_centimes: number; etat_paiement: string;
    questionnaire_id: string | null; questionnaire_requis: number | null;
  } | undefined;
  if (!s || s.origine === 'import') return 0;
  const r = Object.fromEntries((reglage.results as { cle: string; valeur: number }[]).map((x) => [x.cle, Number(x.valeur)]));
  const m = mouvement.results?.[0] as { nature: string; par: string; revision: number; prevenir: number } | undefined;
  const objet = { objetType: 'seance', objetId: s.id };
  const revision = Number(s.revision);
  const instructions: D1PreparedStatement[] = [];
  const inscrire = (canal: Canal, modele: ModeleSeance, prevuLe: number) => instructions.push(inscrireOrdre(db, {
    sorte: canal === 'sms' ? 'message.sms' : 'message.email', modeleCle: modele, ...objet, prevuLe,
    cleUnicite: cle(modele, s.id, revision, canal),
  }, maintenant));
  const aHeureFixe = (avantH: number) => instantDuRappel(Number(s.debut), Math.max(1, Math.round(avantH / 24)), r.rappel_heure ?? 8);
  // Un rappel qui partirait moins d'une heure après la confirmation ne rappelle rien.
  const utile = (instant: number) => instant > maintenant + HEURE && instant < Number(s.debut);

  if (s.statut === 'prevue') {
    const deplacee = m?.nature === 'deplacee' && Number(m.revision) === revision;
    for (const canal of ['email', 'sms'] as const) {
      if (!deplacee) inscrire(canal, 'seance_confirmation', maintenant);
      // Avancé par la personne elle-même, sur un créneau libéré (§14.6.8) : « Votre rendez-vous
      // est bien déplacé », et non « Comme convenu ». Toujours : c'est elle qui l'a demandé.
      else if (m!.par === 'personne') inscrire(canal, 'seance_avancee', maintenant);
      else if (Number(m!.prevenir) === 1) inscrire(canal, 'seance_deplacement', maintenant);
      const avantH = r[`rappel_${canal}_avant_h`] ?? (canal === 'email' ? 72 : 48);
      if (avantH > 0 && utile(aHeureFixe(avantH))) inscrire(canal, 'seance_rappel', aHeureFixe(avantH));
    }
    const paiementH = r.rappel_paiement_avant_h ?? 168;
    if (paiementH > 0 && Number(s.montant_centimes) > 0 && !REGLEE.includes(s.etat_paiement) && utile(aHeureFixe(paiementH))) {
      inscrire('email', 'seance_paiement_rappel', aHeureFixe(paiementH));
    }
    // Le rappel du questionnaire de santé (lot 5 du 13/12/2026) : J-3 par défaut, pour un type
    // qui le demande ; au départ, il s'annule si le questionnaire est arrivé entre-temps.
    const questionnaireH = r.rappel_questionnaire_avant_h ?? 72;
    if (questionnaireH > 0 && Number(s.questionnaire_requis) === 1 && !s.questionnaire_id && utile(aHeureFixe(questionnaireH))) {
      inscrire('email', 'questionnaire_rappel', aHeureFixe(questionnaireH));
    }
  } else if (s.statut === 'annulee' && Number(s.debut) > maintenant && !(m?.nature === 'annulee' && Number(m.prevenir) === 0)) {
    for (const canal of ['email', 'sms'] as const) inscrire(canal, 'seance_annulation', maintenant);
  }
  if (!instructions.length) return 0;
  const res = await db.batch(instructions);
  return res.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
};

/** Une séance dans l'un de ces états n'attend pas de paiement : pas de rappel. */
const REGLEE = ['payee', 'attente_especes', 'offerte', 'annulee'];

// ─── Composer, au départ ────────────────────────────────────────────────────

const ADRESSE = 'au 2 avenue de Verdun, Le Moulin de Barrelles, 31290 Villefranche-de-Lauragais';
const ENREGISTREMENT = 'Pour ma prise de notes, notre entretien pourra être enregistré ; l’enregistrement est effacé une fois mes notes prises.';

/** Le lieu d'un rendez-vous, dans une phrase : « au 2 avenue de Verdun… », « en visio : … ». */
export const lieuDuRendezVous = (mode: unknown, visioUrl: unknown) => mode === 'visio'
  ? (visioUrl ? `en visio : ${visioUrl}` : 'en visio (le lien vous sera envoyé)')
  : mode === 'appel' ? 'par téléphone : je vous appelle au numéro que vous m’avez donné' : ADRESSE;

const REGLEMENT_SUR_PLACE = 'Pour une séance sur place, vous pouvez aussi régler en espèces le jour même, en me prévenant.';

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
  return `${jour} à ${Number(p.hour)} h${p.minute === '00' ? '' : ` ${p.minute}`}`;
};

/** « 14 décembre », à Paris : la date de l'objet d'un virement. */
export const jourEtMois = (instant: number) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' }).format(instant);

/** « mar. 15 déc. à 14 h », à Paris : l'objet d'une alerte, qui se lit dans une liste. */
export const quandCourt = (instant: number) => {
  const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short' }).format(instant);
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(instant).map((x) => [x.type, x.value]));
  return `${jour} à ${Number(p.hour)} h${p.minute === '00' ? '' : ` ${p.minute}`}`;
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
      s.montant_centimes, s.etat_paiement,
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
  const lieu = lieuDuRendezVous(s.mode, s.visio_url);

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
      montant: Number(s.montant_centimes) > 0 ? euros(Number(s.montant_centimes)) : '',
      // Le lien de paiement (§14.6.6) : seulement par e-mail, pour une séance qui attend un
      // paiement et dans un environnement qui en fabrique. Sinon vide : sa ligne disparaît.
      lien_paiement: c.canal === 'email' && c.modele !== 'seance_annulation' && seancePayable(s) && Number(s.paiement_reussi) !== 1
        ? (await lienDePaiement(env, String(s.id), Number(s.liens_version), maintenant)) ?? '' : '',
      reglement_sur_place: s.mode === 'sur_place' || s.mode === null ? REGLEMENT_SUR_PLACE : '',
      questionnaire,
      enregistrement: c.modele === 'seance_confirmation' && s.nature === 'rencontre' ? ENREGISTREMENT : '',
      // Hors des textes : l'encadré du virement le reprend (06/12/2026).
      objet_virement: objetVirement(prenom, (s.nom ?? recue.nom ?? '').toString(), debut),
    },
  };
};
