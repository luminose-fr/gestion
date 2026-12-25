/**
 * Le passage planifié des portes (SPEC §14.6, §14.7) : relever les ordres,
 * reprendre les fiches à compléter, purger les reçus, réécrire dans l'agenda
 * les séances dont l'écriture a échoué, suivre les inscriptions non payées
 * (e-mails, rappel, « À contacter »), relire les paiements en attente (§14.6.6) — chacun dans une limite,
 * le reste au passage suivant.
 *
 * Sans `CLIENTS`, il ne fait rien et ne
 * lève rien. Une étape qui échoue n'empêche pas les suivantes ; elle se
 * journalise par un code fixe, jamais par son exception (règle 7).
 */
import type { Env } from '../env';
import { baseClients, clientsReliee } from './base';
import { releverLesOrdres, type Bilan } from './ordres';
import { releverLesNotifications, inscrireLesAlertesQuestionnaire } from './notifications';
import { releverLesConversions } from './conversions';
import { releverLesContacts } from './contacts';
import { ecrireLesStages } from './site';
import { relancerLesCommandes } from './oracle';
import { purgerLesCommandes } from './commandes';
import { questionnairesAReprendre } from './sensible';
import { completerLaFiche } from './portes/publique';
import { reprendreLesAgendas, releverLesEffacementsAgenda, retirerLesEffaces } from './agenda-seances';
import { relancerLesVerifications, facturerLesSeancesPassees, facturerApresPaiement } from './stancer';
import { suivreLesInscriptions } from './portes/inscription';

/** Combien de fiches un passage reprend au plus : un lot chacune. */
const FICHES_PAR_PASSAGE = 5;

export type BilanPassage = { ordres: Bilan | null; fiches: number; purgees: number; agendas: number; places?: number; paiements?: number } | null;

/**
 * Vrai si le passage a changé ce que la console montre : une fiche complétée,
 * un agenda repris, un message remis, en échec ou annulé. Une purge de vieilles
 * commandes ne se voit nulle part. Sans cela, l'app Mac relirait toute la
 * pratique toutes les cinq minutes pour rien (SPEC §17.5).
 */
export const passageAChange = (bilan: BilanPassage): boolean =>
  !!bilan && (bilan.fiches > 0 || bilan.agendas > 0 || (bilan.places ?? 0) > 0 || (bilan.paiements ?? 0) > 0
    || (bilan.ordres !== null && (bilan.ordres.remis > 0 || bilan.ordres.enEchec > 0 || bilan.ordres.annules > 0)));

export const passer = async (env: Env, maintenant: number): Promise<BilanPassage> => {
  if (!clientsReliee(env)) return null;
  const db = baseClients(env);
  const bilan = { ordres: null as Bilan | null, fiches: 0, purgees: 0, agendas: 0, places: 0, paiements: 0 };

  try {
    bilan.ordres = await releverLesOrdres(env, maintenant);
  } catch {
    console.error('incident: passage_ordres');
  }
  try {
    // Lot 5 : la veille, le questionnaire de santé qui manque — inscrit avant d'être relevé.
    await inscrireLesAlertesQuestionnaire(db, maintenant);
  } catch {
    console.error('incident: passage_questionnaires_manquants');
  }
  try {
    await releverLesNotifications(env, maintenant);
  } catch {
    console.error('incident: passage_notifications');
  }
  try {
    await releverLesConversions(env, maintenant);
  } catch {
    console.error('incident: passage_conversions');
  }
  // L'Oracle (lot 7) : les commandes dont le paiement n'a pas été relu au retour de la page.
  // Avant les contacts : l'acheteur trouvé ici part vers Brevo dans le même passage.
  try {
    await relancerLesCommandes(env, maintenant);
  } catch {
    console.error('incident: passage_oracle');
  }
  try {
    await releverLesContacts(env, maintenant);
  } catch {
    console.error('incident: passage_contacts');
  }
  try {
    await ecrireLesStages(env, maintenant);
  } catch {
    console.error('incident: passage_site');
  }
  try {
    for (const id of await questionnairesAReprendre(db, FICHES_PAR_PASSAGE)) {
      await completerLaFiche(db, id, maintenant);
      bilan.fiches += 1;
    }
  } catch {
    console.error('incident: passage_fiches');
  }
  try {
    bilan.purgees = await purgerLesCommandes(db, maintenant);
  } catch {
    console.error('incident: passage_purge');
  }
  try {
    bilan.agendas = await reprendreLesAgendas(env);
  } catch {
    console.error('incident: passage_agendas');
  }
  try {
    await retirerLesEffaces(env);
  } catch {
    console.error('incident: passage_agendas_effaces');
  }
  try {
    bilan.agendas += await releverLesEffacementsAgenda(env, maintenant);
  } catch {
    console.error('incident: passage_agendas_seances_effacees');
  }
  // Le paiement en ligne (§14.6.6) : les inscriptions non payées sont suivies (une place ne
  // s'échoit plus, 03/12/2026) ; les paiements Stancer restés en attente sont relus.
  try {
    bilan.places = await suivreLesInscriptions(env, maintenant);
  } catch {
    console.error('incident: passage_places');
  }
  try {
    const r = await relancerLesVerifications(env, maintenant);
    // Une séance payée trouvée par le filet : sa facture, comme au retour de la page.
    for (const seanceId of r.payees) await facturerApresPaiement(env, db, seanceId);
    bilan.paiements = r.payees.length + await facturerLesSeancesPassees(env, maintenant);
  } catch {
    console.error('incident: passage_paiements');
  }
  return bilan;
};
