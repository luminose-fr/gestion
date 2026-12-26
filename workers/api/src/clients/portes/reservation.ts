/**
 * Réserver depuis le site (contrat §3.1 ; SPEC §14.4, §14.7.1, §14.12).
 *
 * Deux entrées : lire les créneaux libres d'un type, et réserver. Comme le
 * questionnaire, **rien ici ne sait d'où vient l'envoi** : une fonction reçoit
 * ce qui est arrivé (`unknown`) et rend une réponse du contrat ; une panne lève.
 *
 * **L'agenda Google** (agenda.ts), quand Florent l'a relié : ses plages
 * occupées s'ajoutent aux séances prévues, à la lecture comme à la
 * réservation — où il est relu juste avant d'écrire ; illisible, c'est une
 * panne, et rien n'est réservé (contrat §3.1, point 1). La séance s'y écrit
 * après la réponse, avec son lien Meet en visio ; une écriture manquée se
 * reprend au passage planifié (`agenda_etat = 'echec'`). Non relié, gestion
 * fait sans lui, et la séance garde `a_ecrire`. La confirmation et les rappels
 * partent une fois la séance écrite dans l'agenda (contrat §3.1, point 3), ou
 * tout de suite s'il n'est pas relié (messages-seances.ts).
 *
 * **La même fonction sert à afficher et à réserver** (§14.7.1) :
 * `creneauxLibres` et `verifierCreneau`, de `packages/pratique`, sur les mêmes
 * lectures ; un quart d'heure de tolérance à la réservation.
 */
import {
  invalide, refuser, valider, champPiegeRempli, lectureCreneaux, reservation as schemaReservation,
  JOURS_MAX_PAR_LECTURE, type Reponse,
} from '@luminose/contrat';
import {
  creneauxLibres, verifierCreneau, instantDeParis, instantDepuisIso, isoDeParis, jourDeParis, jourSuivant,
  type Horaires, type Occupation, type TypeDeSeance,
} from '@luminose/pratique';
import type { Env } from '../../env';
import { newId } from '../../db';
import { baseClients, clientsReliee } from '../base';
import { secretDesPortes, signerJeton } from '../jetons';
import { decisionCommande, empreinteDe, lireCommande, reponseAuRejeu, commandeExiste, type CommandeVue } from '../commandes';
import { lotCreation } from '../decisions';
import { adresseConnue, adresseDuQuestionnaire, completerAdresse, completerCivilite, completerTelephone, identite as identiteDeFiche } from '../fiches';
import { inscrireContactBrevo, remettreLesContactsAussitot } from '../contacts';
import { signalerFicheJumelle } from '../jumelles';
import { ouvrirAlerte, alerteBorne } from '../alertes';
import { ouvrirAgenda } from '../agenda';
import { synchroniserAgenda } from '../agenda-seances';
import { inscrireMessagesSeance } from '../messages-seances';
import { inscrireImportConversion } from '../conversions';
import { notifierReservation } from '../notifications';
import { lireCreneauxBloques, sansCreneauBloque, libererBlocage } from '../blocages';
import { recuDuQuestionnaire, lotDuQuestionnaire, lireAccordConnu, completerLaFiche, envoiNeuf } from './publique';
import { sansQuestionnaireDeCetEnvoi, insertionReponsesReservation } from '../sensible';
import { lienDePaiement } from '../paiements';
import { surListeNoireSql } from '../liste-noire';

const MINUTE = 60_000;
const JOUR = 24 * 3_600_000;
/** §14.7.1, point 4 : un quart d'heure de tolérance sur le début de la fenêtre, à la réservation. */
const TOLERANCE_MIN = 15;
const BORNE = 'commandes_reservation_max_jour';

/** L'interrupteur : un réglage absent ferme la porte. */
const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";
const estOuverte = (r: D1Result) => Number((r.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) === 1;

type LigneType = {
  id: string; duree_min: number; marge_apres_min: number; pas_min: number; fenetre_debut_h: number; fenetre_fin_h: number;
  montant_centimes: number; etat_paiement_defaut: string; lieu: string; nature: string; questionnaire_requis: number;
  liste_attente_proposee: number;
};

/**
 * Ce qu'il faut pour calculer : l'interrupteur, le type (actif, réservable en
 * ligne), la semaine type, les dates d'exception, les séances prévues de la
 * période et les créneaux que d'autres gardent (blocages.ts) — sauf celui de
 * `sauf`, le jeton de qui réserve. UN aller-retour, six instructions, quel que
 * soit le type demandé.
 */
export const lirePourCalculer = async (
  db: D1Database, cleType: string, du: string, au: string, maintenant: number, sauf: string | null, enPlus: D1PreparedStatement[] = [],
) => {
  const debut = instantDeParis(du, '00:00') - JOUR;
  const fin = instantDeParis(jourSuivant(au), '00:00') + JOUR;
  const resultats = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`
      SELECT id, duree_min, marge_apres_min, pas_min, fenetre_debut_h, fenetre_fin_h, montant_centimes, etat_paiement_defaut, lieu, nature,
        questionnaire_requis, liste_attente_proposee
      FROM types_seance WHERE cle = ?1 AND deleted_at IS NULL AND actif = 1 AND reservable_en_ligne = 1`).bind(cleType),
    db.prepare('SELECT jour, debut, fin FROM horaires WHERE deleted_at IS NULL'),
    db.prepare('SELECT date, debut, fin FROM horaires_dates WHERE deleted_at IS NULL AND date >= ?1 AND date <= ?2').bind(du, au),
    db.prepare(`SELECT debut, occupe_jusqua FROM seances WHERE statut = 'prevue' AND debut < ?2 AND occupe_jusqua > ?1`).bind(debut, fin),
    lireCreneauxBloques(db, debut, fin, maintenant, sauf),
    ...enPlus,
  ]);
  const [reglage, types, semaine, dates, seances, bloques] = resultats;
  const t = (types.results?.[0] as LigneType | undefined) ?? null;
  const horaires: Horaires = { semaine: {}, dates: {} };
  for (const h of semaine.results as { jour: number; debut: string; fin: string }[]) {
    (horaires.semaine[h.jour] ??= []).push({ debut: h.debut, fin: h.fin });
  }
  // Une date d'exception fermée est une ligne sans heures : présente, et vide.
  for (const d of dates.results as { date: string; debut: string | null; fin: string | null }[]) {
    const plages = (horaires.dates[d.date] ??= []);
    if (d.debut && d.fin) plages.push({ debut: d.debut, fin: d.fin });
  }
  const occupations: Occupation[] = ([...seances.results, ...bloques.results] as { debut: number; occupe_jusqua: number }[])
    .map((s) => ({ debut: Number(s.debut), fin: Number(s.occupe_jusqua) }));
  const type: TypeDeSeance | null = t && {
    dureeMin: Number(t.duree_min), margeApresMin: Number(t.marge_apres_min), pasMin: Number(t.pas_min),
    fenetreDebutH: Number(t.fenetre_debut_h), fenetreFinH: Number(t.fenetre_fin_h),
  };
  return { ouverte: estOuverte(reglage), ligne: t, type, horaires, occupations, enPlus: resultats.slice(6) };
};

/**
 * Une fiche de cette clé sur la liste noire (liste-noire.ts) : une absence
 * restée à payer, ou le geste de Florent. Sans clé (pas d'e-mail), rien ne se
 * lit : la règle ne vaut que pour une personne que la base reconnaît. Une
 * instruction, jointe à la lecture groupée.
 */
const absenceNonReglee = (db: D1Database, cleClient: string | null) => db.prepare(`
  SELECT 1 FROM clients c WHERE ?1 IS NOT NULL AND c.cle_client = ?1 AND ${surListeNoireSql('c')}
  LIMIT 1`).bind(cleClient);

const exigerLaBase = (env: Env) => {
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  return baseClients(env);
};

// ─── Lire les créneaux ──────────────────────────────────────────────────────

/**
 * `GET /v1/reservation/creneaux` : les débuts libres d'un type, du jour `du` au
 * jour `au`, 62 jours au plus. Un type inconnu, inactif ou non réservable en
 * ligne rend une liste vide — la même réponse qu'un mois plein : la porte ne
 * dit pas pourquoi (aucun motif d'indisponibilité, contrat §3.1).
 */
export const creneaux = async (env: Env, lecture: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(lectureCreneaux, lecture);
  if (!v.valide) return v.refus;
  const { type: cleType, du, au, blocage } = v.donnees;
  const jours = Math.round((instantDeParis(au, '12:00') - instantDeParis(du, '12:00')) / JOUR) + 1;
  if (jours > JOURS_MAX_PAR_LECTURE) return invalide(['au']);
  const db = exigerLaBase(env);

  const l = await lirePourCalculer(db, cleType, du, au, maintenant, blocage ?? null);
  if (!l.ouverte) return refuser('ferme');
  if (!l.type) return { ok: true, creneaux: [] };
  // L'agenda, sur toute la période ; une lecture qui échoue lève : une panne.
  const agenda = await ouvrirAgenda(env);
  const occupations = agenda
    ? [...l.occupations, ...await agenda.occupe(instantDeParis(du, '00:00'), instantDeParis(jourSuivant(au), '00:00'))]
    : l.occupations;
  const debuts = creneauxLibres({ type: l.type, horaires: l.horaires, occupations, maintenant, du, au });
  return { ok: true, creneaux: debuts.map(isoDeParis) };
};

// ─── Réserver ───────────────────────────────────────────────────────────────

/** Le reçu d'une réservation : la référence et les dates. Ni identité, ni réponse. */
type Recu = {
  ok: true; reference: string; debut: string; fin: string; numeroDeCommande?: string;
  paiement?: { mode: 'carte'; url_paiement: string };
};

/**
 * `POST /v1/reservation` (contrat §3.1).
 *
 * 1. Le contrat, le champ piège, la base, le secret.
 * 2. UNE lecture groupée : l'interrupteur, le type, les horaires, les séances
 *    de la journée, la commande de cette clé, une absence non réglée. Une clé
 *    déjà vue rend son reçu ; une absence non réglée, le refus « ferme ».
 * 3. Le créneau, par `verifierCreneau` (tolérance d'un quart d'heure) :
 *    `hors_fenetre` ou `creneau_pris` sans rien écrire.
 * 4. UN lot, qui décide : la commande — sous la borne du jour ET la condition
 *    que l'intervalle soit libre, dans la transaction —, puis la fiche si
 *    aucune n'a cette clé, la séance, son mouvement. Un créneau pris
 *    entre-temps ne laisse rien derrière lui.
 * 5. Après la réponse : deux fiches ou plus pour cette clé, la séance reste
 *    « à rapprocher » et une alerte est levée (§14.4, « Désigner un client »).
 *
 * Deux allers-retours sur le chemin qui réserve ; trois quand le lot n'a rien
 * écrit (la relecture dit pourquoi).
 */
export const reserver = async (env: Env, envoi: unknown, maintenant: number): Promise<{ reponse: Reponse; suite: () => Promise<void> }> => {
  const rien = async () => {};
  if (champPiegeRempli(envoi)) return { reponse: invalide(), suite: rien };
  const v = valider(schemaReservation, envoi);
  if (!v.valide) return { reponse: v.refus, suite: rien };
  const r = v.donnees;
  const debut = instantDepuisIso(r.debut);
  if (debut === null) return { reponse: invalide(['debut']), suite: rien };

  if (!secretDesPortes(env)) throw new Error('incident: portes_secret_absent');
  const db = exigerLaBase(env);
  const empreinte = await empreinteDe(env, r);
  const jour = jourDeParis(debut);

  const fiche = identiteDeFiche(r.identite.prenom, r.identite.nom, r.identite.email);
  const sauf = r.blocage ?? null;
  const lu = await lirePourCalculer(db, r.type, jour, jour, maintenant, sauf, [
    lireCommande(db, 'publique', r.cle), absenceNonReglee(db, fiche.cleClient),
    ...(r.questionnaire ? [lireAccordConnu(db, r.questionnaire.accord.version)] : []),
  ]);
  if (!lu.ouverte) return { reponse: refuser('ferme'), suite: rien };
  const deja = (lu.enPlus[0].results?.[0] as CommandeVue | undefined) ?? null;
  if (deja) return { reponse: reponseAuRejeu(deja, empreinte), suite: rien };
  // Une absence non réglée : pas de nouvelle réservation en ligne tant que la
  // personne n'a pas régularisé (décision de Florent du 28/11/2026). La réponse
  // est celle d'une réception coupée — la page affiche le téléphone de Florent —
  // et rien n'y dit pourquoi : quiconque tape une adresse ne doit rien apprendre
  // de la personne qui la porte.
  if ((lu.enPlus[1].results?.length ?? 0) > 0) return { reponse: refuser('ferme'), suite: rien };
  if (!lu.type || !lu.ligne) return { reponse: refuser('hors_fenetre'), suite: rien };
  // Le questionnaire de santé, quand le type le demande : sans lui, la réservation
  // n'est pas complète, et rien ne naît (Florent, 15/12/2026). Le site ne l'envoie
  // qu'une fois rempli : son absence est un écart de contrat, pas une saisie à reprendre.
  if (Number(lu.ligne.questionnaire_requis) === 1 && !r.questionnaire) return { reponse: invalide(['questionnaire']), suite: rien };
  if (r.questionnaire && !(lu.enPlus[2].results?.length)) return { reponse: invalide(['questionnaire.accord.version']), suite: rien };

  // Le règlement choisi (Florent, 16/12/2026) : seulement pour une séance payante ; jamais
  // d'espèces à distance. Les espèces mettent la séance « en attente d'espèces » : ni lien, ni rappel.
  const mode = r.mode ?? (lu.ligne.lieu === 'sur_place' ? 'sur_place' : lu.ligne.lieu === 'visio' ? 'visio' : null);
  const payante = lu.ligne.etat_paiement_defaut === 'a_payer' && Number(lu.ligne.montant_centimes) > 0;
  const modePaiement = payante ? r.paiement ?? null : null;
  if (modePaiement === 'especes' && mode !== 'sur_place') return { reponse: invalide(['paiement']), suite: rien };
  // L'adresse de facturation (Florent, 21/12/2026) : une séance payante la porte, quel que soit
  // le règlement, sauf si gestion la connaît déjà (le même calcul que `POST /v1/adresse/connue`,
  // qui a décidé de l'écran du site). La facture Qonto l'exige.
  const adresseRecue = r.adresse ?? adresseDuQuestionnaire(r.questionnaire?.coordonnees);
  if (payante && !adresseRecue && !(await adresseConnue(db, r.identite))) return { reponse: invalide(['adresse']), suite: rien };

  // L'intervalle occupé, marge comprise : c'est lui que la décision protège.
  const occupeJusqua = debut + (lu.type.dureeMin + lu.type.margeApresMin) * MINUTE;
  // L'agenda relu juste avant d'écrire, sur cet intervalle. Illisible : une panne, rien n'est réservé.
  const agenda = await ouvrirAgenda(env);
  const occupations = agenda ? [...lu.occupations, ...await agenda.occupe(debut, occupeJusqua)] : lu.occupations;

  const verdict = verifierCreneau({
    type: lu.type, horaires: lu.horaires, occupations, maintenant, debut, toleranceMin: TOLERANCE_MIN,
  });
  if (verdict !== 'libre') return { reponse: refuser(verdict), suite: rien };
  const seanceId = newId();
  const reference = await signerJeton(env, {
    // Choix de S2b (§14.6.2, point 2) : l'échéance d'un lien de questionnaire est le début de la séance.
    usage: 'questionnaire', objet: seanceId, echeance: debut, version: 1,
  });
  const recu: Recu = { ok: true, reference, debut: isoDeParis(debut), fin: isoDeParis(debut + lu.type.dureeMin * MINUTE) };
  // Lot 9 du 13/12/2026 : un premier échange rend le numéro de commande que la balise du
  // site envoie à Google — l'identifiant de la séance, le même que l'import hors ligne
  // (conversions.ts) : Google dédoublonne les deux sur ce numéro. Rien d'autre.
  if (lu.ligne?.nature === 'rencontre') recu.numeroDeCommande = seanceId;
  // Par carte : la page de paiement de la séance, où le site mène la personne tout de suite.
  // Un paiement qui n'aboutit pas ne défait rien : le rendez-vous reste, et l'e-mail le redonne.
  if (modePaiement === 'carte') {
    const url = await lienDePaiement(env, seanceId, 1, maintenant);
    if (url?.startsWith('https://')) recu.paiement = { mode: 'carte', url_paiement: url };
  }

  const clientNeuf = newId();
  const commandeId = newId();
  // Les deux instants sont des entiers calculés ici, jamais un texte reçu : écrits tels quels.
  // Le créneau gardé par un autre compte comme pris ; le sien, jamais (?7 : son jeton).
  const libre = `NOT EXISTS (SELECT 1 FROM seances autre WHERE autre.statut = 'prevue'
    AND autre.debut < ${Math.trunc(occupeJusqua)} AND autre.occupe_jusqua > ${Math.trunc(debut)})
    AND ${sansCreneauBloque(debut, occupeJusqua, maintenant, `'${(sauf ?? '').replace(/[^A-Za-z0-9_-]/g, '')}'`)}
    ${r.questionnaire ? `AND ${envoiNeuf(r.questionnaire.cle)}` : ''}`;

  const creation = lotCreation(db, {
    id: seanceId,
    clientId: null,
    typeSeanceId: lu.ligne.id,
    identiteRecue: JSON.stringify(r.identite),
    debut,
    dureeMin: lu.type.dureeMin,
    etatPaiement: modePaiement === 'especes' ? 'attente_especes' : lu.ligne.etat_paiement_defaut as 'a_payer',
    montantCentimes: Number(lu.ligne.montant_centimes),
    mode,
    modePaiement,
    origine: 'site',
    // La case du type décide (17/12/2026, réglable dans sa fiche) : sans elle, pas de liste d'attente.
    listeAttente: (r.liste_attente ?? false) && Number(lu.ligne.liste_attente_proposee) === 1,
    conditionsAccepteesLe: r.conditions ? maintenant : null,
    conditionsVersion: r.conditions?.version ?? null,
    provenance: r.provenance ? JSON.stringify(r.provenance) : null,
    clicAnnonce: r.provenance?.clic?.id ?? null,
  }, 'personne', maintenant, fiche.cleClient, `EXISTS (SELECT 1 FROM commandes WHERE id = '${commandeId}')`);

  // Le questionnaire joint : il naît avec la séance — sa commande exige celle de la
  // réservation —, rattaché à elle par son identifiant et la version de ses liens.
  const questionnaire = r.questionnaire
    ? recuDuQuestionnaire(r.questionnaire, {
      empreinte: await empreinteDe(env, r.questionnaire), seanceCandidate: seanceId, liensVersion: 1,
      evenementCandidat: null, identite: r.questionnaire.identite ?? r.identite,
    }, maintenant)
    : null;

  const resultats = await db.batch([
    // 0. La décision : la commande, sous la borne ET la liberté de l'intervalle.
    decisionCommande(db, {
      id: commandeId, porte: 'publique', cle: r.cle, sorte: 'reservation', objetType: 'seance', objetId: seanceId,
      empreinte, recu, borne: BORNE,
    }, maintenant, libre),
    // 1. La fiche, si aucune n'a cette clé — et seulement si la commande est passée.
    db.prepare(`
      INSERT INTO clients (id, civilite, prenom, nom, nom_recherche, cle_client, email, telephone, origine, created_at, updated_at)
      SELECT ?1, ?10, ?2, ?3, ?4, ?5, ?6, ?7, 'site', ?8, ?8
      WHERE ${commandeExiste('?9')} AND ?5 IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.cle_client = ?5)`)
      .bind(clientNeuf, fiche.prenom, fiche.nom, fiche.nomRecherche, fiche.cleClient, fiche.email,
        r.identite.telephone ?? null, maintenant, commandeId, r.identite.civilite ?? null),
    // 2 et 3. La séance et son mouvement, liés à la commande : refusée (borne, clé), il n'y a pas de séance.
    ...creation.instructions,
    // 4. La civilité et le téléphone complètent la fiche qui n'en a pas, si elle est seule de sa clé.
    completerCivilite(db, fiche.cleClient, r.identite.civilite ?? null, commandeExiste(`'${commandeId}'`), maintenant),
    completerTelephone(db, fiche.cleClient, r.identite.telephone ?? null, commandeExiste(`'${commandeId}'`), maintenant),
    // 4 bis. L'adresse reçue complète la fiche qui n'en a pas (21/12/2026), quel que soit le règlement.
    completerAdresse(db, fiche.cleClient, adresseRecue, commandeExiste(`'${commandeId}'`), maintenant),
    // 5. La conversion Google Ads d'un premier rendez-vous venu d'une annonce (§14.6.9) : sans séance, rien.
    inscrireImportConversion(db, seanceId, maintenant),
    // 6. La personne dans la liste de la lettre d'information, une fois par fiche (10/12/2026).
    inscrireContactBrevo(db, 'seances', seanceId, maintenant),
    // 7. Le créneau gardé ne garde plus rien : la séance l'occupe.
    libererBlocage(db, sauf, commandeExiste(`'${commandeId}'`)),
    // 7 bis. Les réponses aux questions de la réservation (les trois de la rencontre) : jusqu'au
    //    17/12/2026, le contrat les recevait et rien ne les gardait.
    ...(r.reponses?.some((x) => x.reponse.trim())
      ? [insertionReponsesReservation(db, seanceId, r.reponses.filter((x) => x.reponse.trim()), maintenant,
        `${commandeExiste(`'${commandeId}'`)} AND EXISTS (SELECT 1 FROM seances WHERE id = '${seanceId}')`)]
      : []),
    // 8. Le questionnaire joint, avec son accusé et l'alerte de Florent.
    ...(questionnaire && r.questionnaire
      ? lotDuQuestionnaire(db, questionnaire, r.questionnaire.cle, questionnaire.envoiEmpreinte, maintenant,
        `${sansQuestionnaireDeCetEnvoi('?3')} AND ${commandeExiste(`'${commandeId}'`)}`, true)
      : []),
  ]);

  if (resultats[0].meta.changes === 1) {
    return {
      reponse: recu,
      suite: async () => {
        // La notification de Florent d'abord, et seule : qu'elle échoue n'empêche
        // ni l'agenda ni les e-mails — le passage planifié la représentera.
        try {
          await notifierReservation(env, seanceId, Date.now());
        } catch {
          console.error('incident: notification_reservation');
        }
        const n = await db.prepare('SELECT client_id FROM seances WHERE id = ?1').bind(seanceId).first<{ client_id: string | null }>();
        if (n && n.client_id === null) await ouvrirAlerte(db, { sorte: 'a_rapprocher', objetType: 'seance', objetId: seanceId }, Date.now()).run();
        await signalerFicheJumelle(db, clientNeuf, Date.now());
        if (questionnaire) await completerLaFiche(db, questionnaire.id, Date.now());
        if (agenda) await synchroniserAgenda(env, db, agenda, seanceId);
        else await inscrireMessagesSeance(db, seanceId, Date.now());
        await remettreLesContactsAussitot(env);
      },
    };
  }

  // Rien d'écrit : une clé vue entre-temps, un créneau pris, ou la borne.
  const apres = await lirePourCalculer(db, r.type, jour, jour, maintenant, sauf, [lireCommande(db, 'publique', r.cle)]);
  const vue = (apres.enPlus[0].results?.[0] as CommandeVue | undefined) ?? null;
  if (vue) return { reponse: reponseAuRejeu(vue, empreinte), suite: rien };
  if (apres.type && verifierCreneau({
    type: apres.type, horaires: apres.horaires, occupations: apres.occupations, maintenant, debut, toleranceMin: TOLERANCE_MIN,
  }) !== 'libre') return { reponse: refuser('creneau_pris'), suite: rien };
  await alerteBorne(db, BORNE, maintenant).run();
  return { reponse: refuser('trop_de_demandes'), suite: rien };
};

export type { Recu };
