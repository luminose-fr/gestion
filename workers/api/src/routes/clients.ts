/**
 * Les fiches, vues de la console (SPEC §14.5, §15.3) — `/api/clients`.
 *
 * Sans liaison `CLIENTS`, 409 et le message du refus dans `error`, rien dans
 * les journaux (règle 2). Fermée au serveur MCP (§14.5). Une recherche de
 * personne part dans le corps d'un `POST` : aucune route de cette famille ne
 * lit un nom, une adresse ou un téléphone dans son adresse (§15.2, règle 3).
 */
import type { Env } from '../env';
import { remettreLesContactsAussitot } from '../clients/contacts';
import { z } from 'zod';
import { baseClients } from '../clients/base';
import type { EtatBaseClients } from '../clients/db';
import { newId } from '../db';
import { Refus } from '../refus';
import {
  rechercherFiches, fichesSemblables, creerFiche, modifierFiche, lireFiche, ficheExiste, type ChampsFiche,
} from '../clients/fiches';
import { lireNoteFiche, ecrireNoteFiche, lireConfiance, ecrireConfiance, lireResumesFiche } from '../clients/sensible';
import { marquerJumellesVues } from '../clients/jumelles';
import { lireRecents, lireToutes, valeursFiches, type LigneRecente } from '../clients/recents';
import { apercuEffacement, effacer } from '../clients/effacement';
import { apresEffacement } from '../clients/agenda-seances';
import { nomRecherche } from '@luminose/pratique';
import { famille, corps, dateSimple, identifiant, texte, iso, emailFacultatif, telephoneFacultatif, resumeEnSortie } from './clients-commun';
import { changerListeNoire, changerMotifListeNoire } from '../clients/liste-noire';

export const clients = famille();

export const MESSAGE_NOTE_MODIFIEE = "Cette note a été modifiée ailleurs. Rechargez-la avant d'enregistrer.";
const FICHE_INTROUVABLE = 'Cette fiche n’existe pas.';

/** Les trois effectifs en UNE instruction : trois sous-comptages, un aller-retour. */
clients.get('/etat', async (c) => {
  const ligne = await baseClients(c.env).prepare(`
    SELECT
      (SELECT COUNT(*) FROM clients) AS fiches,
      (SELECT COUNT(*) FROM seances) AS seances,
      (SELECT COUNT(*) FROM evenements WHERE deleted_at IS NULL) AS evenements`).first<EtatBaseClients>();
  const etat: EtatBaseClients = {
    fiches: Number(ligne?.fiches ?? 0),
    seances: Number(ligne?.seances ?? 0),
    evenements: Number(ligne?.evenements ?? 0),
  };
  return c.json(etat);
});

// ─── La liste et les fiches semblables ──────────────────────────────────────

const Recherche = z.strictObject({ q: z.string().max(200).default(''), page: z.number().int().min(0).max(10_000).default(0) });

clients.post('/recherche', async (c) => {
  const { q, page } = await corps(c, Recherche);
  const { fiches, suite } = await rechercherFiches(baseClients(c.env), q, page, Date.now());
  return c.json({
    fiches: fiches.map((f) => ({ ...f, derniereSeance: iso(f.derniereSeance), prochaineSeance: iso(f.prochaineSeance) })),
    page, suite,
  });
});

const ligneEnSortie = (l: LigneRecente) => ({
  id: l.id, prenom: l.prenom, nom: l.nom, ville: l.ville, origine: l.origine, creeeLe: iso(l.creeeLe),
  derniere: iso(l.derniere), prochaine: iso(l.prochaine), nbSeances: l.nbSeances, typeProchaine: l.typeProchaine,
  premiereFois: l.premiereFois, aReprogrammer: l.aReprogrammer,
});

// ─── Récents, Toutes les fiches, les valeurs (lot 06) ───────────────────────

clients.get('/recents', async (c) => {
  const maintenant = Date.now();
  const { recents, fiches } = await lireRecents(baseClients(c.env), maintenant);
  return c.json({ fiches, recents: recents.map(ligneEnSortie) });
});

const Toutes = z.strictObject({
  q: z.string().max(200).optional(),
  statut: z.enum(['en_cours', 'en_pause', 'jamais']).optional(),
  ville: z.string().max(80).optional(),
  provenance: z.string().max(80).optional(),
  creee: z.enum(['30j', '90j', 'an']).optional(),
  tri: z.enum(['nom', 'ville', 'provenance', 'seances', 'derniere', 'prochaine']).optional(),
  sens: z.enum(['asc', 'desc']).optional(),
  page: z.number().int().min(0).max(1000).optional(),
});

clients.post('/toutes', async (c) => {
  const filtres = await corps(c, Toutes);
  const r = await lireToutes(baseClients(c.env), filtres, Date.now());
  return c.json({ ...r, fiches: r.fiches.map(ligneEnSortie) });
});

clients.get('/valeurs', async (c) => c.json(await valeursFiches(baseClients(c.env))));

const Semblables = z.strictObject({
  prenom: z.string().max(80).default(''), nom: z.string().max(80).default(''), email: z.string().max(254).default(''),
});

clients.post('/semblables', async (c) => {
  const { prenom, nom, email } = await corps(c, Semblables);
  return c.json({ fiches: await fichesSemblables(baseClients(c.env), prenom, nom, email) });
});

/** « Marquer comme vu » deux fiches de la même personne (25/12/2026). Une instruction. */
clients.post('/:id/jumelles/vu', async (c) => {
  if (!(await marquerJumellesVues(baseClients(c.env), c.req.param('id'), Date.now()))) throw new Refus('Ce signalement est déjà vu, ou n’existe pas.', 404);
  return c.json({ id: c.req.param('id') });
});

// ─── Créer, lire, modifier une fiche ────────────────────────────────────────

/**
 * La liste fermée du §15.3. Jamais : la clé, le nom de recherche, le clic
 * d'annonce et sa date, les identifiants Stancer et Qonto, les traces d'envoi
 * vers Brevo et la comptabilité — un objet strict les refuse comme champs
 * inconnus, sans les nommer.
 */
const CHAMPS_FICHE = {
  civilite: texte(10).optional(),
  prenom: z.string().trim().min(1).max(80).optional(),
  nom: texte(80).optional(),
  email: emailFacultatif.optional(),
  telephone: telephoneFacultatif.optional(),
  dateNaissance: dateSimple.nullable().optional(),
  anneeNaissanceEstimee: z.number().int().min(1880).max(2100).nullable().optional(),
  naissanceApprox: z.boolean().optional(),
  profession: texte(120).optional(),
  adresse: texte(200).optional(),
  codePostal: texte(12).optional(),
  ville: texte(80).optional(),
  pays: texte(2).optional(),
  origine: texte(80).optional(),
  motCleGoogleAds: texte(120).optional(),
  viaProfessionnelId: identifiant.nullable().optional(),
  viaClientId: identifiant.nullable().optional(),
  coupleClientId: identifiant.nullable().optional(),
};
const ModificationFiche = z.strictObject(CHAMPS_FICHE);
const CreationFiche = z.strictObject({ ...CHAMPS_FICHE, prenom: z.string().trim().min(1).max(80) });

const refuserSoiMeme = (id: string, champs: ChampsFiche) => {
  if (champs.viaClientId === id || champs.coupleClientId === id) throw new Refus('Une fiche ne peut pas se désigner elle-même.', 400);
};

/** Après la réponse : la personne ajoutée est dans Brevo en quelques secondes (24/12/2026). */
const versBrevo = (c: { env: Env; executionCtx: { waitUntil: (p: Promise<unknown>) => void } }) => {
  const travail = remettreLesContactsAussitot(c.env);
  try { c.executionCtx.waitUntil(travail); } catch { void travail; }
};

clients.post('/', async (c) => {
  const champs = await corps(c, CreationFiche);
  const id = newId();
  refuserSoiMeme(id, champs);
  await creerFiche(baseClients(c.env), id, champs, Date.now());
  versBrevo(c);
  return c.json({ id }, 201);
});

/**
 * L'âge, en années révolues, calculé et jamais rangé (modèle §4). Sans date,
 * l'année estimée (« Ne saisir que l'âge », lot 06) donne un âge approché.
 */
const age = (dateNaissance: string | null, maintenant: number, anneeEstimee: number | null = null): number | null => {
  if (!dateNaissance) return anneeEstimee ? new Date(maintenant).getUTCFullYear() - anneeEstimee : null;
  const [a, m, j] = dateNaissance.split('-').map(Number);
  const auj = new Date(maintenant);
  let ans = auj.getUTCFullYear() - a;
  if (auj.getUTCMonth() + 1 < m || (auj.getUTCMonth() + 1 === m && auj.getUTCDate() < j)) ans -= 1;
  return ans;
};

// ─── L'effacement (règle 8, S4) ─────────────────────────────────────────────

/** Ce que l'effacement retirerait : des nombres, pour l'écran de confirmation. */
clients.get('/:id/effacement', async (c) => c.json(await apercuEffacement(baseClients(c.env), c.req.param('id'))));

/**
 * Effacer la personne. La confirmation est son prénom et son nom, retapés :
 * sans accents ni casse, mais en entier. Un geste qui ne se défait pas ne part
 * pas d'un clic.
 */
const Effacement = z.strictObject({ confirmation: z.string().trim().min(1).max(200) });
clients.post('/:id/effacement', async (c) => {
  const { confirmation } = await corps(c, Effacement);
  const db = baseClients(c.env);
  const fiche = await db.prepare('SELECT prenom, nom FROM clients WHERE id = ?').bind(c.req.param('id')).first<{ prenom: string; nom: string }>();
  if (!fiche) throw new Refus(FICHE_INTROUVABLE, 404);
  if (nomRecherche(confirmation, '') !== nomRecherche(fiche.prenom, fiche.nom)) {
    throw new Refus('Le nom tapé ne correspond pas à la fiche : rien n’a été effacé.', 400);
  }
  const bilan = await effacer(db, c.req.param('id'), Date.now());
  apresEffacement(c.env, () => c.executionCtx);
  return c.json(bilan);
});

clients.get('/:id', async (c) => {
  const lue = await lireFiche(baseClients(c.env), c.req.param('id'));
  if (!lue) throw new Refus(FICHE_INTROUVABLE, 404);
  const f = lue.fiche;
  return c.json({
    id: f.id, civilite: f.civilite, prenom: f.prenom, nom: f.nom, email: f.email, telephone: f.telephone,
    dateNaissance: f.date_naissance, age: age(f.date_naissance as string | null, Date.now(), (f.annee_naissance_estimee as number | null) ?? null),
    anneeNaissanceEstimee: f.annee_naissance_estimee ?? null, naissanceApprox: !f.date_naissance && Number(f.naissance_approx) === 1,
    profession: f.profession, adresse: f.adresse, codePostal: f.code_postal, ville: f.ville, pays: f.pays,
    origine: f.origine, motCleGoogleAds: f.mot_cle_google_ads,
    viaProfessionnel: lue.viaProfessionnel, viaClient: lue.viaClient, couple: lue.couple, aRecommande: lue.aRecommande,
    creeeLe: iso(f.created_at as number), modifieeLe: iso(f.updated_at as number),
    seances: lue.seances.map((s) => ({
      id: s.id, numero: s.numero === null ? null : Number(s.numero), debut: iso(s.debut as number), dureeMin: s.duree_min,
      type: s.type_id ? { id: s.type_id, cle: s.type_cle, libelle: s.type_libelle } : null,
      libelleImporte: s.libelle_importe, statut: s.statut, etatPaiement: s.etat_paiement,
      montantCentimes: s.montant_centimes, mode: s.mode, motif: s.motif ?? null,
    })),
    // La liste noire (liste-noire.ts) : l'état qui compte, et ce que Florent en a décidé.
    listeNoire: {
      active: Number(f.sur_liste_noire) === 1, forcee: Number(f.liste_noire_forcee) === 1,
      leveeLe: iso(f.liste_noire_levee_le as number | null), motif: (f.liste_noire_motif as string | null) ?? null,
    },
    inscriptions: lue.inscriptions.map((i) => ({
      id: i.id, statut: i.statut, modePaiement: i.mode_paiement, retenueJusqua: iso(i.retenue_jusqua as number | null),
      montantCentimes: i.montant_centimes,
      evenement: { id: i.evenement_id, nom: i.evenement_nom, debut: iso(i.evenement_debut as number) },
    })),
    // Le pluriel du mot est réservé à sensible.ts (§14.2, règle 3) : d'où ce nom composé.
    listeQuestionnaires: lue.listeQuestionnaires.map((q) => ({ id: q.id, date: iso(q.date), version: q.version, relu: q.relu, aRevoir: q.aRevoir })),
    // Les commandes de l'Oracle (lot 10) : la carte de la fiche, et l'adresse de livraison quand elle diffère.
    commandesOracle: lue.commandesOracle.map((a) => ({
      id: a.id, statut: a.statut, quantite: Number(a.quantite), ville: a.ville, montantCentimes: Number(a.montant_centimes),
      creeeLe: iso(a.created_at as number),
      livraison: { adresse: a.adresse, complement: a.complement ?? null, codePostal: a.code_postal, ville: a.ville, pays: a.pays },
    })),
  });
});

/**
 * La liste noire d'une fiche (16/12/2026) : `forcer`, `lever`, revenir à la
 * `regle` ; ou, sans geste, changer le seul motif.
 */
const ListeNoire = z.strictObject({
  geste: z.enum(['forcer', 'lever', 'regle']).optional(),
  motif: z.string().trim().max(2_000).nullable(),
});
clients.put('/:id/liste-noire', async (c) => {
  const id = c.req.param('id');
  const { geste, motif } = await corps(c, ListeNoire);
  const db = baseClients(c.env);
  const fait = geste
    ? await changerListeNoire(db, id, geste, motif || null, Date.now())
    : await changerMotifListeNoire(db, id, motif || null, Date.now());
  if (!fait) throw new Refus(FICHE_INTROUVABLE, 404);
  return c.json({ id });
});

clients.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const champs = await corps(c, ModificationFiche);
  refuserSoiMeme(id, champs);
  if (!(await modifierFiche(baseClients(c.env), id, champs, Date.now()))) throw new Refus(FICHE_INTROUVABLE, 404);
  if (champs.email) versBrevo(c);
  return c.json({ id });
});

// ─── La note et la personne de confiance (règles 4 et 7) ────────────────────

/** Les résumés gardés des séances de la fiche (SPEC §16), du plus récent au plus ancien. */
clients.get('/:id/resumes', async (c) => c.json({ resumes: (await lireResumesFiche(baseClients(c.env), c.req.param('id'))).map(resumeEnSortie) }));

clients.get('/:id/notes', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  if (!(await ficheExiste(db, id))) throw new Refus(FICHE_INTROUVABLE, 404);
  return c.json(await lireNoteFiche(db, id));
});

const EcritureNote = z.strictObject({ texte: z.string().max(100_000), version: z.number().int().nonnegative().nullable() });

clients.put('/:id/notes', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  const { texte: contenu, version } = await corps(c, EcritureNote);
  const issue = await ecrireNoteFiche(db, id, contenu, version, Date.now(), newId());
  if (issue.ecrite) return c.json({ version: issue.version });
  if (!(await ficheExiste(db, id))) throw new Refus(FICHE_INTROUVABLE, 404);
  throw new Refus(MESSAGE_NOTE_MODIFIEE, 409);
});

clients.get('/:id/confiance', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  if (!(await ficheExiste(db, id))) throw new Refus(FICHE_INTROUVABLE, 404);
  const confiance = await lireConfiance(db, id);
  return c.json({ confiance: confiance && { ...confiance, misAJourLe: iso(confiance.misAJourLe) } });
});

const EcritureConfiance = z.strictObject({
  civilite: texte(10).default(null), prenom: texte(80).default(null), nom: texte(80).default(null),
  telephone: telephoneFacultatif.default(null),
  email: emailFacultatif.default(null),
});

clients.put('/:id/confiance', async (c) => {
  const id = c.req.param('id');
  const confiance = await corps(c, EcritureConfiance);
  if (!(await ecrireConfiance(baseClients(c.env), id, confiance, Date.now(), newId()))) throw new Refus(FICHE_INTROUVABLE, 404);
  return c.json({ id });
});
