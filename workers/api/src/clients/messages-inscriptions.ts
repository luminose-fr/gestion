/**
 * Les messages d'une inscription à un stage ou à une journée (lot 07,
 * 01/12/2026) : la confirmation quand le paiement est reçu, le paiement en
 * attente pour un virement, l'annulation ; et les infos pratiques que Florent
 * écrit lui-même aux inscrits (« Écrire aux inscrits »).
 *
 * Même principe que pour une séance (§14.6) : on inscrit des ordres, sans
 * adresse ni texte ; le message se compose au départ, après avoir revérifié
 * qu'il a encore lieu d'être. Une clé par effet : une inscription ne reçoit
 * qu'une confirmation, qu'un « paiement en attente », qu'une annulation.
 */
import type { Env } from '../env';
import { dateLue } from '@luminose/pratique';
import { inscrireOrdre } from './ordres';
import { lienDePaiementInscription } from './paiements';
import { CLE_INFOS } from './messages';
import { questionnaireInscriptionSql } from './sensible';
import { euros, objetVirement } from './messages-seances';

export type ModeleInscription =
  | 'inscription_confirmation' | 'inscription_paiement_attente' | 'inscription_paiement_carte' | 'inscription_relance'
  | 'inscription_annulation' | typeof CLE_INFOS;

/**
 * La clé d'un ordre d'inscription. Les infos pratiques portent la version du
 * texte envoyé : chaque envoi est un nouvel effet.
 */
const cle = (modele: ModeleInscription, inscriptionId: string, version?: number) =>
  `${modele}:${inscriptionId}${version !== undefined ? `:${version}` : ''}`;

export const lireCleInscription = (cleUnicite: string): { modele: ModeleInscription; inscriptionId: string; version: number | null } | null => {
  const m = /^(inscription_confirmation|inscription_paiement_attente|inscription_paiement_carte|inscription_relance|inscription_annulation|evenement_infos):([^:]+)(?::(\d+))?$/.exec(cleUnicite);
  return m ? { modele: m[1] as ModeleInscription, inscriptionId: m[2], version: m[3] ? Number(m[3]) : null } : null;
};

/**
 * L'instruction qui inscrit un message d'inscription, sous une condition SQL
 * qui peut lire l'identifiant de l'inscription en `?5` — pour la poser dans le
 * lot même qui change l'inscription.
 */
export const inscrireMessageInscription = (
  db: D1Database, modele: ModeleInscription, inscriptionId: string, maintenant: number, condition = '1', version?: number,
) => inscrireOrdre(db, {
  sorte: 'message.email', modeleCle: modele, objetType: 'inscription', objetId: inscriptionId,
  prevuLe: maintenant, cleUnicite: cle(modele, inscriptionId, version),
}, maintenant, condition);

/** « du samedi 6 au dimanche 7 juin », « samedi 6 juin », à Paris. */
export const dates = (debut: number, fin: number | null) => {
  const f = (i: number, mois: boolean) => dateLue({
    timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', ...(mois ? { month: 'long' } : {}),
  }).format(i);
  const jour = (i: number) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(i);
  if (!fin || jour(debut) === jour(fin)) return f(debut, true);
  const memeMois = jour(debut).slice(0, 7) === jour(fin).slice(0, 7);
  return `du ${f(debut, !memeMois)} au ${f(fin, true)}`;
};

export type MessageDInscription =
  | { annuler: string }
  | { destinataire: { prenom: string; nom: string; email: string | null; telephone: string | null }; valeurs: Record<string, string>; texteInfos?: { objet: string | null; corps: string } };

const ENTRETIEN = 'un entretien préalable est nécessaire avant le stage, sauf si nous l’avons déjà fait. Je vous appelle pour cet entretien, d’environ 20 minutes, par téléphone ou en visio.';

/**
 * La phrase de l'entretien préalable (Florent, 26/12/2026). Le questionnaire de santé dit si
 * la personne a déjà fait du breathwork avec lui : « suivi », oui — rien à lui dire ;
 * « complet », non. Sans questionnaire (une inscription faite dans Gestion), la phrase
 * garde sa condition. Un stage qui ne le demande pas n'a pas de breathwork : rien.
 */
export const entretienPrealable = (requis: boolean, version: string | null): string => {
  if (!requis || version === 'suivi') return '';
  return version === 'complet'
    ? `Ce sera votre premier breathwork holotropique avec moi : ${ENTRETIEN}`
    : `Si vous n’avez jamais fait de breathwork holotropique avec moi, ${ENTRETIEN}`;
};

/**
 * L'ordre a-t-il encore lieu d'être, et que dit-il ? Un aller-retour (deux
 * instructions pour les infos pratiques, dont le texte est celui de la
 * version envoyée).
 */
export const messageDInscription = async (
  env: Pick<Env, 'PAGE_INSCRIPTION' | 'PORTES_SECRET'>, db: D1Database, cleUnicite: string, maintenant: number,
): Promise<MessageDInscription> => {
  const c = lireCleInscription(cleUnicite);
  if (!c) return { annuler: 'objet_absent' };
  const [lu, infos] = await db.batch([
    db.prepare(`
      SELECT i.id, i.statut, i.mode_paiement, i.identite_recue, i.liens_version, COALESCE(i.montant_centimes, e.prix_centimes, 0) AS montant,
        COALESCE((SELECT SUM(p.montant_centimes) FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi'), 0) AS paye,
        e.id AS evenement_id, e.nom AS evenement, e.debut, e.fin, e.ville, e.deleted_at, c.prenom, c.nom, c.email, c.telephone,
        e.questionnaire_requis, ${questionnaireInscriptionSql('i').version} AS questionnaire_version
      FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id LEFT JOIN clients c ON c.id = i.client_id
      WHERE i.id = ?1`).bind(c.inscriptionId),
    db.prepare(`
      SELECT m.objet, m.corps FROM messages_modeles m JOIN inscriptions i ON i.id = ?1
      WHERE m.cle = ?2 AND m.canal = 'email' AND m.cible = 'evenement:' || i.evenement_id AND m.version = ?3 AND m.deleted_at IS NULL`)
      .bind(c.inscriptionId, CLE_INFOS, c.version ?? -1),
  ]);
  const i = lu.results?.[0] as Record<string, string | number | null> | undefined;
  if (!i) return { annuler: 'objet_absent' };
  const paye = Number(i.paye) > 0;
  const vivante = ['retenue', 'payee', 'confirmee'].includes(String(i.statut));
  const aLieu = {
    // Rien à payer — stage gratuit, code promo à 100 % (02/12/2026) : confirmée sans paiement.
    inscription_confirmation: vivante && (paye || Number(i.montant) === 0),
    inscription_paiement_attente: i.statut === 'retenue' && i.mode_paiement === 'virement' && !paye,
    inscription_paiement_carte: i.statut === 'retenue' && i.mode_paiement === 'carte' && !paye,
    inscription_relance: i.statut === 'retenue' && !paye,
    inscription_annulation: i.statut === 'annulee',
    evenement_infos: vivante,
  }[c.modele];
  if (!aLieu) return { annuler: 'inscription_changee' };
  // L'évènement est passé (ou retiré) : une confirmation tardive n'apprend plus rien.
  if (c.modele !== 'inscription_annulation' && (Number(i.debut) <= maintenant || i.deleted_at !== null)) return { annuler: 'evenement_passe' };

  let recue: { prenom?: string; nom?: string; email?: string; telephone?: string } = {};
  try { recue = JSON.parse(String(i.identite_recue ?? '{}')); } catch { /* sans identité reçue */ }
  const prenom = (i.prenom ?? recue.prenom ?? '').toString().trim();
  const destinataire = {
    prenom, nom: (i.nom ?? recue.nom ?? '').toString(),
    email: (i.email ?? recue.email ?? '').toString().trim() || null,
    telephone: (i.telephone ?? recue.telephone ?? '').toString().trim() || null,
  };
  const montant = Number(i.montant);
  const reste = Math.max(0, montant - Number(i.paye));
  // Le lien de paiement (03/12/2026) : pour une inscription qui attend son paiement, dans un
  // environnement qui en fabrique. Sinon vide : sa ligne disparaît.
  const attend = c.modele !== 'inscription_annulation' && c.modele !== 'inscription_confirmation'
    && ['retenue', 'confirmee'].includes(String(i.statut)) && reste > 0;
  const lien = attend
    ? (await lienDePaiementInscription(env, String(i.id), Number(i.liens_version ?? 1), Number(i.debut), maintenant)) ?? '' : '';
  const texte = infos.results?.[0] as { objet: string | null; corps: string } | undefined;
  if (c.modele === CLE_INFOS && !texte) return { annuler: 'modele_absent' };
  return {
    destinataire,
    valeurs: {
      prenom,
      evenement: String(i.evenement ?? ''),
      dates: dates(Number(i.debut), i.fin === null ? null : Number(i.fin)),
      lieu: i.ville ? `à ${i.ville}` : '',
      montant: montant > 0 ? euros(montant) : '',
      reste_a_payer: reste > 0 ? euros(reste) : '',
      paiement_recu: Number(i.paye) > 0 ? 'J’ai bien reçu votre paiement.' : '',
      entretien_prealable: entretienPrealable(Number(i.questionnaire_requis) === 1, i.questionnaire_version === null ? null : String(i.questionnaire_version)),
      lien_paiement: lien,
      // Par carte, jamais l'IBAN (Florent, 22/12/2026) : vide, sa ligne disparaît. Il reste pour
      // un virement, et pour une inscription faite dans Gestion sans dire le règlement.
      ...(i.mode_paiement === 'carte' ? { coordonnees_bancaires: '' } : {}),
      objet_virement: objetVirement(prenom, destinataire.nom, Number(i.debut)),
    },
    ...(texte ? { texteInfos: texte } : {}),
  };
};

// ─── L'onglet Messages d'un stage ───────────────────────────────────────────

/** Les messages automatiques d'un stage, dans l'ordre de `MESSAGES`. */
const AUTOMATIQUES = [
  'inscription_confirmation', 'inscription_paiement_attente', 'inscription_paiement_carte', 'inscription_relance', 'inscription_annulation',
] as const;

/**
 * Ce que l'onglet Messages d'un stage montre (maquette StageMessages) : pour
 * chaque message automatique, d'où vient son texte et combien sont partis ; le
 * journal des envois, du plus récent au plus ancien, avec la personne ; et les
 * dernières infos pratiques, de ce stage ou, à défaut, du dernier stage du même
 * type — le brouillon d'« Écrire aux inscrits ». Une lecture groupée de quatre
 * instructions, bornée à 200 envois.
 */
export const messagesDeLEvenement = async (db: D1Database, evenementId: string) => {
  const [evenement, etats, journal, infos] = await db.batch([
    db.prepare('SELECT id, nom, type FROM evenements WHERE id = ?1').bind(evenementId),
    db.prepare(`
      SELECT e.cle, e.cible, e.etat,
        EXISTS (SELECT 1 FROM messages_modeles m WHERE m.cle = e.cle AND m.cible = e.cible AND m.deleted_at IS NULL) AS a_texte
      FROM messages_etats e
      WHERE e.cible = 'evenement:' || ?1 OR e.cible = 'commun' OR e.cible = (SELECT 'format:' || type FROM evenements WHERE id = ?1)`).bind(evenementId),
    db.prepare(`
      SELECT o.id, o.modele_cle, o.etat, o.motif, o.created_at, o.premiere_remise_le, o.termine_le,
        i.id AS inscription_id, c.id AS client_id,
        COALESCE(c.prenom, json_extract(i.identite_recue, '$.prenom')) AS prenom,
        COALESCE(c.nom, json_extract(i.identite_recue, '$.nom')) AS nom
      FROM ordres o JOIN inscriptions i ON i.id = o.objet_id LEFT JOIN clients c ON c.id = i.client_id
      WHERE o.objet_type = 'inscription' AND i.evenement_id = ?1
      ORDER BY COALESCE(o.premiere_remise_le, o.created_at) DESC, o.id LIMIT 200`).bind(evenementId),
    db.prepare(`
      SELECT m.objet, m.corps, m.version, m.cible, m.updated_at FROM messages_modeles m
      WHERE m.cle = ?2 AND m.deleted_at IS NULL AND (
        m.cible = 'evenement:' || ?1
        OR m.cible IN (SELECT 'evenement:' || x.id FROM evenements x WHERE x.type = (SELECT type FROM evenements WHERE id = ?1))
      )
      ORDER BY (m.cible = 'evenement:' || ?1) DESC, m.updated_at DESC, m.version DESC LIMIT 1`).bind(evenementId, CLE_INFOS),
  ]);
  const e = evenement.results?.[0] as { id: string; nom: string; type: string | null } | undefined;
  if (!e) return null;
  const lignes = etats.results as { cle: string; cible: string; etat: string; a_texte: number }[];
  const envois = journal.results as Record<string, string | number | null>[];
  const source = (cle: string) => {
    const propre = lignes.find((l) => l.cle === cle && l.cible === `evenement:${e.id}`);
    const format = lignes.find((l) => l.cle === cle && l.cible === `format:${e.type}`);
    const commun = lignes.find((l) => l.cle === cle && l.cible === 'commun');
    if (propre?.etat === 'off' || (propre?.etat !== 'adapte' && (format?.etat === 'off' || commun?.etat === 'off'))) return 'off';
    if (propre?.etat === 'adapte' && Number(propre.a_texte) === 1) return 'evenement';
    if (format?.etat === 'adapte' && Number(format.a_texte) === 1) return 'format';
    return 'commun';
  };
  const derniere = infos.results?.[0] as { objet: string | null; corps: string; version: number; cible: string } | undefined;
  const versionPropre = await db.prepare(`SELECT COALESCE(MAX(version), 0) AS v FROM messages_modeles WHERE cle = ?1 AND cible = ?2`)
    .bind(CLE_INFOS, `evenement:${e.id}`).first<{ v: number }>();
  return {
    automatiques: AUTOMATIQUES.map((cle) => ({
      cle, source: source(cle),
      envois: envois.filter((o) => o.modele_cle === cle && (o.etat === 'fait' || o.etat === 'en_cours')).length,
    })),
    envois: envois.filter((o) => o.etat !== 'annule').map((o) => ({
      id: String(o.id), cle: String(o.modele_cle), etat: String(o.etat), motif: o.motif === null ? null : String(o.motif),
      quand: Number(o.premiere_remise_le ?? o.created_at),
      personne: { inscriptionId: String(o.inscription_id), clientId: o.client_id === null ? null : String(o.client_id), prenom: String(o.prenom ?? ''), nom: String(o.nom ?? '') },
    })),
    infos: {
      objet: derniere?.objet ?? '', corps: derniere?.corps ?? '',
      // D'un autre stage : un point de départ, pas une version de celui-ci.
      depuisUnAutre: derniere ? derniere.cible !== `evenement:${e.id}` : false,
      version: Number(versionPropre?.v ?? 0),
    },
  };
};

/**
 * « Écrire aux inscrits » : les infos pratiques, relues par Florent, rangées
 * comme une version du texte de l'évènement, puis un ordre par inscrit vivant
 * — retenu, payé ou confirmé —, qui porte cette version. Deux allers-retours :
 * l'écriture, sous la condition de la version lue, puis les ordres.
 */
export const ecrireAuxInscrits = async (
  db: D1Database, evenementId: string, objet: string, corps: string, versionLue: number, maintenant: number,
): Promise<{ version: number; inscrits: number } | null> => {
  const version = versionLue + 1;
  const ecrite = await db.prepare(`
    INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
    SELECT ?1, ?2, 'email', ?3, ?4, ?5, ?6, ?7, ?7
    WHERE COALESCE((SELECT MAX(version) FROM messages_modeles WHERE cle = ?2 AND canal = 'email' AND cible = ?3), 0) = ?8`)
    .bind(crypto.randomUUID(), CLE_INFOS, `evenement:${evenementId}`, version, objet, corps, maintenant, versionLue).run();
  if (ecrite.meta.changes !== 1) return null;
  const r = await db.prepare(`
    INSERT INTO ordres (id, sorte, modele_cle, objet_type, objet_id, prevu_le, etat, cle_unicite, tentatives, created_at, updated_at)
    SELECT lower(hex(randomblob(16))), 'message.email', ?2, 'inscription', i.id, ?3, 'prevu', ?2 || ':' || i.id || ':' || CAST(?4 AS INTEGER), 0, ?3, ?3
    FROM inscriptions i WHERE i.evenement_id = ?1 AND i.statut IN ('retenue', 'payee', 'confirmee')
    ON CONFLICT DO NOTHING`).bind(evenementId, CLE_INFOS, maintenant, version).run();
  return { version, inscrits: r.meta.changes ?? 0 };
};
