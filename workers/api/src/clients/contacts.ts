/**
 * Chaque nouvelle personne inscrite à la lettre d'information (retours de
 * Florent, 10/12/2026) : ce que faisaient les anciens scénarios de Calendly et
 * de l'inscription à une journée — l'adresse dans la liste de la lettre, avec
 * le prénom, le nom, le portable, et `ABONNE_VIA_CLIENT`. L'Oracle s'y ajoute.
 *
 * Un ordre `contact.brevo` par fiche (`contact:brevo:client:<fiche>`), inscrit
 * quand une réservation, une inscription ou un achat payé porte une fiche :
 * une personne n'est confiée à Brevo qu'une fois. Remis par le passage, trois
 * au plus. La liste est celle de la lettre (`newsletter_liste_brevo`) ; sans
 * clé ou sans liste, les ordres attendent.
 *
 * Hors production, l'adresse envoyée est celle du détournement, sans prénom,
 * nom ni portable : la liste de recette ne reçoit rien de nominatif.
 */
import { telephoneInternational } from '@luminose/pratique';
import type { Env } from '../env';
import { newId } from '../db';
import { baseClients } from './base';
import { cleBrevo, inscrireContact } from './brevo';
import { destinationDesRemises } from './ordres';
import { inscrireAlerteEchec } from './notifications';
import type { Issue } from './remise';

const MINUTE = 60_000;

/**
 * L'ordre de la fiche que porte cette séance, cette inscription ou cet achat,
 * s'il y en a une et qu'elle n'a pas déjà le sien. Une instruction, à mettre
 * dans le lot qui décide (après l'écriture de la ligne).
 */
export const inscrireContactBrevo = (
  db: D1Database, source: 'seances' | 'inscriptions' | 'achats', id: string, maintenant: number,
) =>
  db.prepare(`
    INSERT INTO ordres (id, sorte, modele_cle, objet_type, objet_id, prevu_le, etat, cle_unicite, tentatives, created_at, updated_at)
    SELECT ?1, 'contact.brevo', NULL, 'client', t.client_id, ?3, 'prevu', 'contact:brevo:client:' || t.client_id, 0, ?3, ?3
    FROM ${source} t WHERE t.id = ?2 AND t.client_id IS NOT NULL
    ON CONFLICT DO NOTHING`).bind(newId(), id, maintenant);

type Candidat = {
  id: string; etat: 'prevu' | 'en_cours'; tentatives: number;
  email: string | null; prenom: string | null; nom: string | null; telephone: string | null;
};

export type BilanContacts = { remis: number; enEchec: number; attente?: 'sans_cle' | 'sans_liste' | 'acces' | 'detournement_absent' };

/**
 * Remettre les contacts dus. Requêtes : la lecture (ordres, fiches, réglages),
 * puis par ordre la prise et l'issue. Appels : un par ordre, deux si Brevo
 * refuse le portable (déjà porté par un autre contact) — l'adresse part alors
 * sans lui.
 */
export const releverLesContacts = async (env: Env, maintenant: number, limite = 3): Promise<BilanContacts> => {
  const bilan: BilanContacts = { remis: 0, enEchec: 0 };
  const db = baseClients(env);
  const cle = await cleBrevo(env);
  if (!cle) return { ...bilan, attente: 'sans_cle' };
  const destination = destinationDesRemises(env, 'email');
  if (destination === 'detournement_absent') return { ...bilan, attente: 'detournement_absent' };

  const [reglages, dus] = await db.batch([
    db.prepare("SELECT cle, valeur FROM reglages WHERE cle IN ('newsletter_liste_brevo', 'ordre_tentatives_max')"),
    db.prepare(`
      SELECT o.id, o.etat, o.tentatives, c.email, c.prenom, c.nom, c.telephone
      FROM ordres o LEFT JOIN clients c ON c.id = o.objet_id
      WHERE o.sorte = 'contact.brevo' AND (
        (o.etat = 'prevu' AND o.prevu_le <= ?1)
        OR (o.etat = 'en_cours' AND o.confie_le <= ?1 - 15 * ${MINUTE}))
      ORDER BY o.prevu_le, o.id LIMIT ?2`).bind(maintenant, limite),
  ]);
  const r = Object.fromEntries((reglages.results as { cle: string; valeur: number }[]).map((x) => [x.cle, Number(x.valeur)]));
  const liste = r.newsletter_liste_brevo ?? 0;
  if (!(liste > 0)) return { ...bilan, attente: 'sans_liste' };
  const tentativesMax = r.ordre_tentatives_max ?? 5;

  for (const o of (dus.results ?? []) as Candidat[]) {
    const prise = await db.prepare(`
      UPDATE ordres SET etat = 'en_cours', tentatives = tentatives + 1, confie_le = ?2,
        premiere_remise_le = COALESCE(premiere_remise_le, ?2), updated_at = ?2
      WHERE id = ?1 AND etat = ?3 AND tentatives = ?4`).bind(o.id, maintenant, o.etat, o.tentatives).run();
    if (prise.meta.changes !== 1) continue;
    const ecrire = (etat: string, motif: string | null, tentatives = o.tentatives + 1) => db.prepare(`
      UPDATE ordres SET etat = ?2, motif = ?3, tentatives = ?5,
        termine_le = CASE WHEN ?2 = 'prevu' THEN NULL ELSE ?4 END, updated_at = ?4
      WHERE id = ?1 AND etat = 'en_cours'`).bind(o.id, etat, motif, maintenant, tentatives);

    const email = o.email?.trim().toLowerCase();
    // Une fiche sans adresse (ou effacée) : rien à confier, ce n'est pas un échec.
    if (!email) { await ecrire('annule', 'sans_destinataire').run(); continue; }

    let issue: Issue;
    if (destination.detournement) {
      issue = await inscrireContact(cle, { email: destination.detournement, liste, attributs: { ABONNE_VIA_CLIENT: true } });
    } else {
      const attributs: Record<string, string | boolean> = { PRENOM: o.prenom ?? '', NOM: o.nom ?? '', ABONNE_VIA_CLIENT: true };
      const sms = telephoneInternational(o.telephone);
      issue = await inscrireContact(cle, { email, liste, attributs: sms ? { ...attributs, SMS: sms } : attributs });
      if (sms && issue.issue === 'refus') issue = await inscrireContact(cle, { email, liste, attributs });
    }

    if (issue.issue === 'fait') {
      await ecrire('fait', destination.detournement ? 'hors_production' : null).run();
      bilan.remis += 1;
    } else if (issue.issue === 'acces') {
      await ecrire('prevu', issue.motif, o.tentatives).run();
      bilan.attente = 'acces';
      break;
    } else if ((issue.issue === 'passagere' || issue.issue === 'inconnue') && o.tentatives + 1 < tentativesMax) {
      // Une issue inconnue se reprend : Brevo met à jour un contact déjà connu, le rejeu ne double rien.
      await ecrire('prevu', issue.motif).run();
    } else {
      await db.batch([
        ecrire('echec', issue.issue === 'refus' ? issue.motif : 'trop_de_tentatives'),
        inscrireAlerteEchec(db, o.id, maintenant),
      ]);
      bilan.enEchec += 1;
    }
  }
  return bilan;
};
