/**
 * Les séances, vues de la console (SPEC §15.3) — `/api/seances`.
 *
 * L'agenda ne se modifie que par ses décisions (§15.2, règle 6) : poser,
 * déplacer, remettre à « prévue », changer le type ou la durée d'une séance
 * prévue. Un chevauchement est refusé, y compris à Florent ; lui seul passe
 * outre la fenêtre et les horaires — aucune vérification de fenêtre ici.
 * Rien n'est écrit dans l'agenda Google : une séance posée garde
 * `agenda_etat = 'a_ecrire'`, et aucun message ne part.
 */
import { CHEMINS_DU_SITE, pageDuSite } from '../reglages';
import { z } from 'zod';
import { heureLue, instantDeParis, isoDeParis, jourDeParis, jourSuivant } from '@luminose/pratique';
import { baseClients } from '../clients/base';
import { newId } from '../db';
import { Refus } from '../refus';
import { creerSeance, deplacerSeance, retablirSeance, annulerSeance, changerSeance } from '../clients/decisions';
import { apresChangement, synchroniserAgenda } from '../clients/agenda-seances';
import { ouvrirAgenda } from '../clients/agenda';
import { lireJumelles } from '../clients/jumelles';
import { notifierGesteConsole } from '../clients/notifications';
import { libererApresMouvement } from '../clients/liberation';
import type { Env } from '../env';
import { lireAujourdhui, provenanceEnClair, HEURE_DU_SOIR } from '../clients/aujourdhui';
import { creneauxDuType, disponibilites } from '../clients/disponibilites';
import { lireEncaissements } from '../clients/encaissements';
import { seancesDeLaPeriode, lireSeance, etatSeance, gabaritType, seancePourUnLien, revoquerLesLiens, quiOccupe, gabaritSeance, seancesARattacher, rattacherSeance } from '../clients/seances';
import { secretDesPortes, signerJeton } from '../clients/jetons';
import { lireNotesSeance, ecrireNotesSeance, questionnairesARattacher, identifiantsDeLaSeance, proposerResume, lireResumesSeance, garderResume, ecarterResume } from '../clients/sensible';
import { creerFactureDeSeance } from '../clients/factures';
import { lienDePaiement, seancePayable } from '../clients/paiements';
import { masquer, remettre, resumer, transcrire, MOTEUR } from '../clients/enregistrement';

import { famille, corps, valider, dateSimple, identifiant, instantIso, iso, resumeEnSortie } from './clients-commun';
import { MESSAGE_NOTE_MODIFIEE } from './clients';

export const seances = famille();

export const MESSAGE_CHEVAUCHEMENT = 'Ce créneau chevauche un autre rendez-vous.';

/** « 9 h 00 », « 10 h 15 », à l'heure de Paris. */
const heureDeParis = (instant: number) => heureLue(instant);

/**
 * Le refus d'un chevauchement dit avec qui (refonte, lot 4 ; 04, §5) : « …
 * le rendez-vous de Camille Martin, de 9 h à 10 h 30 ». La lecture vient après
 * le refus et ne décide de rien ; si l'autre séance a disparu entre-temps, le
 * message générique reste vrai. Le nom n'est rendu qu'à Florent, et un refus
 * ne se journalise pas (CLAUDE.md, « Un refus n'est pas une panne »).
 */
const refusChevauchement = async (db: D1Database, debut: number, dureeMin: number, typeId: string | null, sauf: string | null = null) => {
  const autre = await quiOccupe(db, debut, dureeMin, typeId, sauf);
  if (!autre) return new Refus(MESSAGE_CHEVAUCHEMENT, 409);
  const qui = [autre.prenom, autre.nom].filter(Boolean).join(' ') || 'une personne sans nom';
  return new Refus(`Ce créneau chevauche le rendez-vous de ${qui}, de ${heureDeParis(autre.debut)} à ${heureDeParis(autre.occupe_jusqua)}.`, 409);
};

/** Le même refus pour une séance déjà posée, lue telle qu'elle est (ou avec sa nouvelle durée, son nouveau type). */
const refusPourLaSeance = async (db: D1Database, id: string, debut?: number, change: { dureeMin?: number; typeId?: string | null } = {}) => {
  const g = await gabaritSeance(db, id);
  if (!g) return new Refus(MESSAGE_CHEVAUCHEMENT, 409);
  return refusChevauchement(db, debut ?? g.debut, change.dureeMin ?? g.duree_min, change.typeId !== undefined ? change.typeId : g.type_seance_id, id);
};
const SEANCE_INTROUVABLE = 'Cette séance n’existe pas.';
const JOURS_MAX = 62;

type Brut = Record<string, unknown>;

/** Une séance telle que la console la lit : la personne par son prénom et son nom, jamais plus. */
const enSortie = (s: Brut) => ({
  id: s.id, debut: iso(s.debut as number), fin: iso((s.debut as number) + Number(s.duree_min) * 60_000),
  occupeJusqua: iso(s.occupe_jusqua as number), dureeMin: s.duree_min, revision: s.revision,
  statut: s.statut, etatPaiement: s.etat_paiement, modePaiement: s.mode_paiement ?? null, montantCentimes: s.montant_centimes, mode: s.mode,
  listeAttente: Number(s.liste_attente) === 1, agendaEtat: s.agenda_etat, origine: s.origine,
  type: s.type_id ? { id: s.type_id, cle: s.type_cle, libelle: s.type_libelle } : null,
  libelleImporte: s.libelle_importe,
  personne: { clientId: s.client_id ?? null, prenom: s.personne_prenom ?? null, nom: s.personne_nom ?? null },
});

const Periode = z.strictObject({ du: dateSimple, au: dateSimple });

/** Les dates d'une période sont des jours, pas des personnes : elles peuvent être dans l'adresse. */
seances.get('/', async (c) => {
  const { du, au } = valider(Periode, c.req.query());
  const debut = instantDeParis(du, '00:00');
  const fin = instantDeParis(jourSuivant(au), '00:00');
  if (fin <= debut) throw new Refus('La fin de la période précède son début.', 400);
  if (fin - debut > (JOURS_MAX + 1) * 24 * 3_600_000) throw new Refus(`Une période couvre ${JOURS_MAX} jours au plus.`, 400);
  return c.json({ seances: (await seancesDeLaPeriode(baseClients(c.env), debut, fin)).map(enSortie) });
});

/**
 * Rattacher (refonte, lot 8 ; maquette Rattacher) : les réservations et les
 * envois de santé (questionnaire) reçus sans fiche, avec l’identité envoyée — jamais une
 * réponse. Deux instructions. Déclarée avant `/:id`.
 */
seances.get('/a-rattacher', async (c) => {
  const db = baseClients(c.env);
  const [lignes, recus, jumelles] = await Promise.all([seancesARattacher(db), questionnairesARattacher(db), lireJumelles(db)]);
  return c.json({
    seances: lignes.map((s) => ({ ...enSortie(s), email: s.recu_email ?? null, telephone: s.recu_telephone ?? null })),
    sante: recus.map((q) => ({ id: q.id, recuLe: iso(q.created_at as number), contexte: q.contexte, prenom: q.prenom ?? null, nom: q.nom ?? null, email: q.email ?? null })),
    // Deux fiches du même nom et du même téléphone, dont une créée par le site (25/12/2026).
    jumelles: jumelles.map((j) => ({ ...j, fiches: j.fiches.map((f) => ({ ...f, creeeLe: iso(f.creeeLe) })) })),
  });
});

seances.post('/:id/rattacher', async (c) => {
  const { clientId } = await corps(c, z.strictObject({ clientId: identifiant }));
  if (await rattacherSeance(baseClients(c.env), c.req.param('id'), clientId, Date.now())) return c.json({ id: c.req.param('id') });
  throw new Refus('Rien à rattacher : la séance a déjà une fiche, ou l’une des deux n’existe pas.', 409);
});

/**
 * L'écran Paiements par mode (décision de Florent, 18/12/2026) : séances, stages et
 * commandes de l'Oracle, attendus ou reçus, chacun avec son mode — l'écran les range
 * en trois onglets (clients/encaissements.ts). Un lot de six instructions.
 * Déclarée avant `/:id`.
 */
seances.get('/paiements', async (c) => {
  valider(z.strictObject({}), c.req.query());
  return c.json({ lignes: await lireEncaissements(baseClients(c.env), Date.now()) });
});

/**
 * Les jours d'une période pour l'Agenda (refonte, lot 5) : fermés ou non, et
 * les créneaux libres du type « séance », comptés comme le site les
 * proposerait. 62 jours au plus, comme les séances. Déclarée avant `/:id`.
 */
seances.get('/disponibilites', async (c) => {
  const { du, au } = valider(Periode, c.req.query());
  if (au < du) throw new Refus('La fin de la période précède son début.', 400);
  const jours = Math.round((instantDeParis(au, '12:00') - instantDeParis(du, '12:00')) / 86_400_000) + 1;
  if (jours > JOURS_MAX) throw new Refus(`Une période couvre ${JOURS_MAX} jours au plus.`, 400);
  return c.json(await disponibilites(c.env, du, au, Date.now()));
});

/**
 * Les heures libres d'un type, pour poser ou déplacer un rendez-vous (retours
 * du 28/11, §5) : le calcul du site, sans sa fenêtre de réservation en ligne.
 * `sauf` : la séance qu'on déplace, qui ne s'occupe pas elle-même. 62 jours au
 * plus. Déclarée avant `/:id`.
 */
seances.get('/creneaux', async (c) => {
  const q = c.req.query();
  const { du, au } = valider(Periode, { du: q.du, au: q.au });
  const { type, sauf, horsPlanning } = valider(z.object({ type: identifiant, sauf: identifiant.optional(), horsPlanning: z.literal('1').optional() }), { type: q.type, sauf: q.sauf, horsPlanning: q.horsPlanning });
  if (au < du) throw new Refus('La fin de la période précède son début.', 400);
  const jours = Math.round((instantDeParis(au, '12:00') - instantDeParis(du, '12:00')) / 86_400_000) + 1;
  if (jours > JOURS_MAX) throw new Refus(`Une période couvre ${JOURS_MAX} jours au plus.`, 400);
  const r = await creneauxDuType(c.env, type, du, au, Date.now(), sauf ?? null, horsPlanning === '1');
  if (!r) throw new Refus('Ce type de rendez-vous n’existe pas ou n’est plus actif.', 404);
  return c.json({ creneaux: r.creneaux.map(isoDeParis), agendaLu: r.agendaLu });
});

/**
 * L'écran Aujourd'hui (refonte, lot 3) : la journée, la prochaine séance, et
 * À traiter — quatre instructions, un aller-retour (clients/aujourdhui.ts).
 * Déclarée avant `/:id`, qui la prendrait pour un identifiant.
 *
 * Le soir (dès 18 h à Paris), la journée s'étend au lendemain midi. Une ligne
 * ne porte que l'état d'une note ou d'un questionnaire, jamais leur contenu.
 */
seances.get('/aujourdhui', async (c) => {
  const maintenant = Date.now();
  const jour = jourDeParis(maintenant);
  const lendemain = jourSuivant(jour);
  const soir = Number(isoDeParis(maintenant).slice(11, 13)) >= HEURE_DU_SOIR;
  const du = instantDeParis(jour, '00:00');
  const au = soir ? instantDeParis(lendemain, '12:00') : instantDeParis(lendemain, '00:00');
  const lu = await lireAujourdhui(baseClients(c.env), du, au, maintenant);

  const enLigne = (s: Brut) => ({
    ...enSortie(s),
    nature: s.type_nature ?? null,
    // L'origine ne se dit que pour un entretien préalable : c'est là qu'elle sert (01, §3).
    provenance: s.type_nature === 'rencontre' ? provenanceEnClair(s) : null,
    questionnaire: (s.questionnaire as string | null | undefined) ?? (Number(s.questionnaire_requis) === 1 ? 'pas_recu' : null),
    notesEcrites: s.notes_ecrites === undefined ? null : Number(s.notes_ecrites) === 1,
    questionnaireId: s.questionnaire_id ?? null,
  });
  return c.json({
    maintenant: iso(maintenant),
    jour,
    lendemainMatin: soir ? lendemain : null,
    journee: lu.journee.map(enLigne),
    prochaine: lu.prochaine ? enLigne(lu.prochaine) : null,
    // Du plus ancien au plus récent : le plus en retard est le plus pressé.
    aTraiter: [
      ...lu.aClore.map((s) => ({ sorte: 'clore' as const, s })),
      ...lu.notes.map((s) => ({ sorte: 'notes' as const, s })),
      ...lu.aRelire.map((s) => ({ sorte: 'questionnaire' as const, s })),
      ...lu.aRattacher.map((s) => ({ sorte: 'rattacher' as const, s })),
      ...lu.effaceesAgenda.map((s) => ({ sorte: 'agenda' as const, s })),
    ].sort((a, b) => Number(a.s.debut) - Number(b.s.debut)).map(({ sorte, s }) => ({ sorte, seance: enLigne(s) })),
    // Les inscriptions à contacter (03/12/2026) : le stage le plus proche d'abord.
    aContacter: lu.aContacter.map((i) => ({
      inscriptionId: i.id, evenementId: i.evenement_id, evenement: i.evenement, debut: iso(i.debut as number),
      personne: { prenom: i.personne_prenom ?? null, nom: i.personne_nom ?? null },
    })),
    // Deux fiches pour la même personne ? (25/12/2026)
    jumelles: lu.jumelles.map((j) => ({ clientId: j.id, personne: { prenom: j.prenom ?? null, nom: j.nom ?? null }, depuis: iso(j.depuis as number) })),
    // Les messages du virement retenus faute de coordonnées bancaires (06/12/2026).
    virementsEnAttente: lu.virementsEnAttente.map((i) => ({
      inscriptionId: i.id, evenementId: i.evenement_id, evenement: i.evenement, debut: iso(i.debut as number),
      personne: { prenom: i.personne_prenom ?? null, nom: i.personne_nom ?? null },
    })),
  });
});

// ─── Le résumé d'une séance enregistrée (SPEC §16) ─────────────────────────
//
// Deux temps, pour qu'un enregistrement de 20 minutes ne dépasse aucune limite :
// le navigateur envoie le son par tranches de quelques minutes, et reçoit leur
// texte ; puis il envoie le texte assemblé, et reçoit le résumé proposé. Ni le
// son ni le texte ne sont rangés, ni journalisés (§14.2, règle 7) : seul le
// résumé l'est. Déclarées avant `/:id`.

const sansAI = () => new Refus('La transcription passe par Workers AI, et la liaison « AI » manque à ce Worker : ajoutez-la à workers/api/wrangler.toml pour cet environnement, puis redéployez.', 409);

seances.post('/:id/enregistrement/tranche', async (c) => {
  if (!c.env.AI) throw sansAI();
  // Cinq minutes de WAV mono 16 kHz pèsent environ 13 Mo en base64.
  const { audio } = await corps(c, z.strictObject({ audio: z.string().min(100).max(20_000_000) }));
  if (!(await etatSeance(baseClients(c.env), c.req.param('id')))) throw new Refus(SEANCE_INTROUVABLE, 404);
  try {
    return c.json(await transcrire(c.env.AI, audio));
  } catch (e) {
    // Le message du fournisseur, jamais le contenu : un quota épuisé se corrige.
    return c.json({ error: `Workers AI n’a pas transcrit ce passage : ${e instanceof Error ? e.message : 'erreur'}` }, 502);
  }
});

seances.post('/:id/enregistrement/resume', async (c) => {
  if (!c.env.AI) throw sansAI();
  const { transcription, dureeS } = await corps(c, z.strictObject({
    transcription: z.string().trim().min(20).max(200_000), dureeS: z.number().int().min(0).max(4 * 3600).nullable().optional(),
  }));
  const db = baseClients(c.env);
  const ids = await identifiantsDeLaSeance(db, c.req.param('id'));
  if (!ids) throw new Refus(SEANCE_INTROUVABLE, 404);
  let resume: string;
  try {
    resume = remettre(await resumer(c.env.AI, masquer(transcription, ids), String(ids.nature)), ids);
  } catch (e) {
    return c.json({ error: `Workers AI n’a pas résumé l’enregistrement : ${e instanceof Error ? e.message : 'erreur'}` }, 502);
  }
  const id = await proposerResume(db, c.req.param('id'), resume, dureeS ?? null, MOTEUR, Date.now());
  return c.json({ id, resume, etat: 'propose' }, 201);
});

seances.get('/:id/resumes', async (c) => c.json({ resumes: (await lireResumesSeance(baseClients(c.env), c.req.param('id'))).map(resumeEnSortie) }));

seances.patch('/resumes/:rid', async (c) => {
  const { resume } = await corps(c, z.strictObject({ resume: z.string().trim().min(1).max(50_000) }));
  if (!(await garderResume(baseClients(c.env), c.req.param('rid'), resume, Date.now()))) throw new Refus('Ce résumé n’existe plus.', 404);
  return c.json({ id: c.req.param('rid'), etat: 'garde' });
});

seances.delete('/resumes/:rid', async (c) => {
  if (!(await ecarterResume(baseClients(c.env), c.req.param('rid')))) throw new Refus('Ce résumé n’existe plus.', 404);
  return c.json({ id: c.req.param('rid') });
});

/**
 * La facture Qonto d'une séance : la sienne, ou celle que la reprise de Notion
 * a rattachée à son paiement. `en_cours` : l'appel à Qonto n'a pas répondu.
 */
const factureEnSortie = (s: Brut) => {
  const id = (s.facture_qonto_id as string | null) ?? (s.facture_paiement as string | null);
  if (!id) return null;
  if (id.startsWith('en_cours:')) return { etat: 'en_cours' as const, numero: null, creeeLe: null };
  return { etat: 'creee' as const, numero: (s.facture_qonto_numero as string | null) ?? null, creeeLe: iso(s.facture_creee_le as number | null) };
};

seances.get('/:id', async (c) => {
  const lue = await lireSeance(baseClients(c.env), c.req.param('id'));
  if (!lue) throw new Refus(SEANCE_INTROUVABLE, 404);
  return c.json({
    ...enSortie(lue.seance),
    // Les coordonnées de la fiche, dans le détail d'une séance seulement (25/12/2026) ; sans fiche, rien (règle 13).
    contact: { telephone: lue.seance.client_telephone ?? null, email: lue.seance.client_email ?? null },
    creeeLe: iso(lue.seance.created_at as number),
    // Refonte, lot 4 : ce que l'écran de la séance montre selon le moment.
    nature: lue.seance.type_nature ?? null,
    provenance: lue.seance.type_nature === 'rencontre' ? provenanceEnClair(lue.seance) : null,
    questionnaire: (lue.seance.questionnaire as string | null) ?? (Number(lue.seance.questionnaire_requis) === 1 ? 'pas_recu' : null),
    questionnaireId: lue.seance.questionnaire_id ?? null,
    motif: lue.seance.motif ?? null,
    effaceeDeLAgenda: Number(lue.seance.effacee_agenda) === 1,
    // La fiche sur la liste noire (liste-noire.ts) : absence non réglée, ou geste de Florent.
    listeNoire: Number(lue.seance.sur_liste_noire) === 1,
    facture: factureEnSortie(lue.seance),
    // Le paiement en ligne (§14.6.6) : la dernière tentative, réussie d'abord. Ni carte, ni lien.
    paiementEnLigne: lue.seance.en_ligne_statut
      ? { prestataire: lue.seance.en_ligne_prestataire, statut: lue.seance.en_ligne_statut, le: iso((lue.seance.en_ligne_le ?? null) as number | null) }
      : null,
    precedente: lue.precedente ? { id: lue.precedente.id, debut: iso(lue.precedente.debut as number) } : null,
    mouvements: lue.mouvements.map((m) => ({
      id: m.id, nature: m.nature, par: m.par, ancienDebut: iso(m.ancien_debut as number | null),
      nouveauDebut: iso(m.nouveau_debut as number | null), revision: m.revision, le: iso(m.created_at as number),
    })),
  });
});

// ─── Les notes (règles 4 et 7) ──────────────────────────────────────────────

// Un seul texte Markdown (clients/notes.ts) ; vide, il s'enregistre comme rien.
const EcritureNotes = z.strictObject({
  texte: z.string().max(100_000).nullable(),
  // Les deux champs courts (16/12/2026) ; absents, un ancien écran : ils s'écrivent vides.
  demande: z.string().max(5_000).nullable().optional(),
  intention: z.string().max(5_000).nullable().optional(),
  version: z.number().int().nonnegative().nullable(),
});

seances.get('/:id/notes', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  if (!(await etatSeance(db, id))) throw new Refus(SEANCE_INTROUVABLE, 404);
  return c.json(await lireNotesSeance(db, id));
});

seances.put('/:id/notes', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  const { texte, demande, intention, version } = await corps(c, EcritureNotes);
  const vide = (v: string | null | undefined) => (v?.trim() ? v : null);
  const issue = await ecrireNotesSeance(db, id, { texte: vide(texte), demande: vide(demande), intention: vide(intention) }, version, Date.now(), newId());
  if (issue.ecrite) return c.json({ version: issue.version });
  if (!(await etatSeance(db, id))) throw new Refus(SEANCE_INTROUVABLE, 404);
  throw new Refus(MESSAGE_NOTE_MODIFIEE, 409);
});

// ─── Poser un rendez-vous ───────────────────────────────────────────────────

const MODES = ['sur_place', 'visio', 'appel'] as const;
const PAIEMENTS = ['a_payer', 'attente_especes', 'payee', 'offerte', 'annulee'] as const;
const REGLEMENTS = ['carte', 'virement', 'especes'] as const;
export const MESSAGE_ESPECES_A_DISTANCE = 'Une séance à distance ne se règle pas en espèces.';

const Pose = z.strictObject({
  clientId: identifiant,
  typeSeanceId: identifiant,
  debut: instantIso,
  dureeMin: z.number().int().min(5).max(24 * 60).optional(),
  mode: z.enum(MODES).optional(),
  montantCentimes: z.number().int().min(0).max(10_000_000).optional(),
  // Le règlement que la personne a choisi, au téléphone ou par SMS (Florent, 16/12/2026) :
  // la séance l'attend, et la confirmation permet de le faire (lien de paiement, coordonnées).
  modePaiement: z.enum(REGLEMENTS).nullable().optional(),
});

/** Le mode par défaut d'un type, d'après son lieu. */
const modeDuLieu = (lieu: string): (typeof MODES)[number] => (lieu === 'sur_place' ? 'sur_place' : 'visio');

seances.post('/', async (c) => {
  const db = baseClients(c.env);
  const pose = await corps(c, Pose);
  const type = await gabaritType(db, pose.typeSeanceId);
  if (!type) throw new Refus('Ce type de séance n’existe pas.', 400);
  const id = newId();
  const mode = pose.mode ?? modeDuLieu(type.lieu);
  if (pose.modePaiement === 'especes' && mode !== 'sur_place') throw new Refus(MESSAGE_ESPECES_A_DISTANCE, 400);
  const defaut = type.etatPaiementDefaut as (typeof PAIEMENTS)[number];
  const montant = pose.montantCentimes ?? type.montantCentimes;
  // Une séance sans rien à payer n'a pas de règlement : le choix ne s'enregistre pas.
  const payante = defaut === 'a_payer' && montant > 0;
  const modePaiement = payante ? pose.modePaiement ?? null : null;
  const issue = await creerSeance(db, {
    id, clientId: pose.clientId, typeSeanceId: type.id, debut: pose.debut,
    dureeMin: pose.dureeMin ?? type.dureeMin,
    etatPaiement: modePaiement === 'especes' ? 'attente_especes' : defaut,
    montantCentimes: montant,
    mode,
    modePaiement,
    origine: 'console',
  }, 'florent', Date.now());
  if (!issue.faite) throw await refusChevauchement(db, pose.debut, pose.dureeMin ?? type.dureeMin, type.id);
  apresChangement(c.env, () => c.executionCtx, id);
  alerterFlorent(c, id, 'pose');
  return c.json({ id }, 201);
});

// ─── Déplacer, annuler, remettre à « prévue » ───────────────────────────────

/** `prevenir` : la case « Prévenir la personne (e-mail et SMS) », cochée par défaut (lot 07). */
const Deplacement = z.strictObject({ debut: instantIso, revision: z.number().int().nonnegative(), prevenir: z.boolean().optional() });

/**
 * Le créneau rendu par un déplacement ou une annulation : proposé, après la
 * réponse, aux personnes en liste d'attente (§14.6.8). Un échec ne défait rien
 * de ce qui vient d'être fait — personne n'est prévenu, voilà tout.
 */
const libererLeCreneau = (c: { env: Env; executionCtx: { waitUntil: (p: Promise<unknown>) => void } }, id: string) => {
  const travail = libererApresMouvement(baseClients(c.env), id, Date.now()).catch(() => { console.error('liberation.creneau'); });
  try { c.executionCtx.waitUntil(travail); } catch { void travail; }
};

/**
 * L'alerte du geste de Florent (17/12/2026), après la réponse : un échec ne
 * défait rien de ce qui vient d'être fait.
 */
const alerterFlorent = (c: { env: Env; executionCtx: { waitUntil: (p: Promise<unknown>) => void } }, id: string, geste: 'pose' | 'deplacement' | 'annulation') => {
  const travail = notifierGesteConsole(c.env, id, geste, Date.now()).catch(() => { console.error('alerte.geste_console'); });
  try { c.executionCtx.waitUntil(travail); } catch { void travail; }
};

seances.post('/:id/deplacer', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  const { debut, revision, prevenir } = await corps(c, Deplacement);
  const issue = await deplacerSeance(db, { seanceId: id, nouveauDebut: debut, revisionAttendue: revision, prevenir }, 'florent', Date.now());
  if (issue.faite) { apresChangement(c.env, () => c.executionCtx, id); libererLeCreneau(c, id); alerterFlorent(c, id, 'deplacement'); return c.json({ id }); }
  // Rien d'écrit : dire pourquoi, sans rien décider sur cette lecture.
  const etat = await etatSeance(db, id);
  if (!etat) throw new Refus(SEANCE_INTROUVABLE, 404);
  if (etat.statut !== 'prevue') throw new Refus('Seule une séance prévue se déplace.', 409);
  if (Number(etat.revision) !== revision) throw new Refus('Cette séance a changé depuis son affichage. Rechargez-la.', 409);
  throw await refusPourLaSeance(db, id, debut);
});

/**
 * « Remettre dans l'agenda » (25/12/2026) : une séance prévue, effacée à la main dans
 * Google Agenda, y est réécrite. La réponse attend Google : l'écran dit ce qui est.
 */
seances.post('/:id/agenda', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  const s = await etatSeance(db, id);
  if (!s) throw new Refus(SEANCE_INTROUVABLE, 404);
  if (s.statut !== 'prevue') throw new Refus('Seule une séance prévue s’écrit dans l’agenda.', 409);
  const agenda = await ouvrirAgenda(c.env);
  if (!agenda) throw new Refus('L’agenda Google n’est pas relié : Réglages › Connexions.', 409);
  if (!await synchroniserAgenda(c.env, db, agenda, id)) {
    throw new Refus('Google n’a pas répondu. Gestion réessaie seul toutes les cinq minutes.', 409);
  }
  return c.json({ id });
});

seances.post('/:id/annuler', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  // Un corps facultatif : l'ancienne console annulait sans rien envoyer.
  const brut = await c.req.json().catch(() => ({}));
  const { prevenir, motif } = valider(z.strictObject({
    prevenir: z.boolean().optional(),
    // Le motif de l'annulation (16/12/2026), facultatif.
    motif: z.string().trim().max(2_000).nullable().optional(),
  }), brut ?? {});
  const issue = await annulerSeance(db, id, 'florent', Date.now(), prevenir !== false, motif === undefined ? undefined : motif || null);
  if (!issue.faite && !(await etatSeance(db, id))) throw new Refus(SEANCE_INTROUVABLE, 404);
  if (issue.faite) { apresChangement(c.env, () => c.executionCtx, id); libererLeCreneau(c, id); alerterFlorent(c, id, 'annulation'); }
  // Annuler une séance qui n'est plus prévue est sans effet : `fait` le dit.
  return c.json({ id, fait: issue.faite });
});

seances.post('/:id/prevoir', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  const issue = await retablirSeance(db, id, 'florent', Date.now());
  if (issue.faite) { apresChangement(c.env, () => c.executionCtx, id); return c.json({ id }); }
  const etat = await etatSeance(db, id);
  if (!etat) throw new Refus(SEANCE_INTROUVABLE, 404);
  if (etat.statut === 'prevue') throw new Refus('Cette séance est déjà prévue.', 409);
  throw await refusPourLaSeance(db, id);
});

// ─── Modifier une séance ────────────────────────────────────────────────────

/** Jamais le début (c'est un déplacement), jamais `prevue` (c'est « remettre à prévue »), jamais `annulee`. */
const Modification = z.strictObject({
  statut: z.enum(['realisee', 'absent']).optional(),
  etatPaiement: z.enum(PAIEMENTS).optional(),
  montantCentimes: z.number().int().min(0).max(10_000_000).optional(),
  mode: z.enum(MODES).nullable().optional(),
  modePaiement: z.enum(REGLEMENTS).nullable().optional(),
  listeAttente: z.boolean().optional(),
  // Le motif d'une annulation ou d'une absence (16/12/2026) ; vide : rien de dit.
  motif: z.string().trim().max(2_000).nullable().optional().transform((m) => (m === '' ? null : m)),
  typeSeanceId: identifiant.nullable().optional(),
  dureeMin: z.number().int().min(5).max(24 * 60).optional(),
});

seances.patch('/:id', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  const { typeSeanceId, dureeMin, ...champs } = await corps(c, Modification);
  if (typeSeanceId && !(await gabaritType(db, typeSeanceId))) throw new Refus('Ce type de séance n’existe pas.', 400);
  const issue = await changerSeance(db, { seanceId: id, champs, typeSeanceId, dureeMin }, Date.now());
  // Le type, la durée ou le mode changent le titre, la fin ou la visio : l'agenda suit.
  if (issue.faite) {
    // Un règlement choisi après coup inscrit ce qui lui revient (le rappel du virement, l'alerte de J-2).
    if (typeSeanceId !== undefined || dureeMin !== undefined || champs.mode !== undefined || champs.modePaiement !== undefined) {
      apresChangement(c.env, () => c.executionCtx, id);
    }
    return c.json({ id });
  }
  if (!(await etatSeance(db, id))) throw new Refus(SEANCE_INTROUVABLE, 404);
  throw await refusPourLaSeance(db, id, undefined, { dureeMin, typeId: typeSeanceId });
});

// ─── La facture brouillon (décision du 29/11/2026) ──────────────────────────

/**
 * Créer dans Qonto la facture brouillon de la séance (clients/factures.ts) :
 * une seule fois, et seulement pour une séance rattachée à une fiche, avec un
 * montant, ni offerte ni annulée. Hors production, dans le bac à sable de
 * Qonto. Florent la relit et l'envoie depuis Qonto.
 */
seances.post('/:id/facture', async (c) => {
  const f = await creerFactureDeSeance(c.env, baseClients(c.env), c.req.param('id'), Date.now());
  return c.json({ id: c.req.param('id'), numero: f.numero, bacASable: f.bacASable });
});

// ─── Les liens d'une séance (SPEC §14.5, phase S2b) ─────────────────────────

export const MESSAGE_SECRET_ABSENT = 'Le secret des portes n’est pas posé dans cet environnement.';
export const MESSAGE_SITE_ABSENT = 'L’adresse du site n’est pas configurée.';

/**
 * Le lien de questionnaire d'une séance : `<ORIGINE_SITE>` + la page du questionnaire + `#r=<jeton>`, jeton
 * d'usage `questionnaire`, objet la séance, version son `liens_version`,
 * échéance son début. **Le lien n'est rangé nulle part** et n'est jamais
 * journalisé : il se recalcule quand on en a besoin (§14.5). Une instruction.
 *
 * C'est un `POST`, pas un `GET` : il fabrique un droit, et l'origine de
 * l'environnement est exigée comme pour une écriture.
 */
seances.post('/:id/lien-questionnaire', async (c) => {
  const db = baseClients(c.env);
  if (!secretDesPortes(c.env)) throw new Refus(MESSAGE_SECRET_ABSENT, 409);
  const origine = c.env.ORIGINE_SITE?.trim();
  if (!origine) throw new Refus(MESSAGE_SITE_ABSENT, 409);
  const id = c.req.param('id');
  const seance = await seancePourUnLien(db, id);
  if (!seance) throw new Refus(SEANCE_INTROUVABLE, 404);
  const jeton = await signerJeton(c.env, { usage: 'questionnaire', objet: id, echeance: seance.debut, version: seance.liens_version });
  return c.json({ lien: `${pageDuSite(origine, CHEMINS_DU_SITE.questionnaire)}#r=${jeton}` });
});

export const MESSAGE_PAGE_PAIEMENT_ABSENTE = 'La page de paiement n’est pas configurée dans cet environnement (PAGE_PAIEMENT).';
export const MESSAGE_RIEN_A_PAYER = 'Cette séance n’attend pas de paiement : réglée, offerte, annulée ou sans montant.';

/**
 * Le lien de paiement d'une séance (SPEC §14.6.6) : `<PAGE_PAIEMENT>#paiement=<jeton>`,
 * à copier dans un message. Comme le lien de questionnaire, il n'est rangé nulle
 * part ; le jeton vaut deux mois et ne paie que cette séance, à son montant du
 * moment. Une instruction.
 */
seances.post('/:id/lien-paiement', async (c) => {
  const db = baseClients(c.env);
  if (!secretDesPortes(c.env)) throw new Refus(MESSAGE_SECRET_ABSENT, 409);
  const id = c.req.param('id');
  const s = await db.prepare(`
    SELECT statut, etat_paiement, montant_centimes, liens_version,
      EXISTS (SELECT 1 FROM paiements p WHERE p.seance_id = seances.id AND p.statut = 'reussi') AS paye
    FROM seances WHERE id = ?1`).bind(id).first<{ statut: string; etat_paiement: string; montant_centimes: number; liens_version: number; paye: number }>();
  if (!s) throw new Refus(SEANCE_INTROUVABLE, 404);
  if (!seancePayable(s) || Number(s.paye) === 1) throw new Refus(MESSAGE_RIEN_A_PAYER, 409);
  const lien = await lienDePaiement(c.env, id, Number(s.liens_version), Date.now());
  if (!lien) throw new Refus(MESSAGE_PAGE_PAIEMENT_ABSENTE, 409);
  return c.json({ lien });
});

/** Révoquer les liens d'une séance : le geste qu'aura l'écran de séance (C2). Une instruction. */
seances.post('/:id/revoquer-liens', async (c) => {
  const db = baseClients(c.env);
  if (!(await revoquerLesLiens(db, c.req.param('id'), Date.now()))) throw new Refus(SEANCE_INTROUVABLE, 404);
  return c.json({ revoques: true });
});
