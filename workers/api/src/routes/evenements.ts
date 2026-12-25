/**
 * Les évènements et leurs inscriptions, vus de la console (SPEC §15.3) —
 * `/api/evenements` et `/api/inscriptions`.
 *
 * Une place ne se prend, et ne se reprend, que par sa décision (§15.2,
 * règle 12) : la dernière place, comptée à l'instant de l'écriture. Les places
 * d'un évènement ne descendent pas sous l'occupation, et un évènement qui a
 * des inscrits ne se supprime pas — chaque fois, la condition est dans
 * l'écriture. `publie` met le stage sur le site, ou l'en retire, au passage
 * planifié suivant (`site.ts`) ; un stage payant sans ses conditions se refuse.
 */
import { z } from 'zod';
import { baseClients } from '../clients/base';
import { newId } from '../db';
import { Refus } from '../refus';
import { etatDuSite, essaiDuFichier } from '../clients/site';
import { prendrePlace, confirmerInscription, supprimerEvenement } from '../clients/decisions';
import {
  listeEvenements, lireEvenement, creerEvenement, modifierEvenement, publieraitSansConditions, etatEvenement, inscriptionExiste,
  changerStatutInscription, encaisserInscription,
} from '../clients/evenements';
import { inscrireMessageInscription, messagesDeLEvenement, ecrireAuxInscrits } from '../clients/messages-inscriptions';
import { creerFactureDInscription } from '../clients/factures';
import { lienDePaiementInscription } from '../clients/paiements';
import { secretDesPortes } from '../clients/jetons';
import { listeCodes, creerCode, modifierCode, normaliserCode, CODE_VALIDE, type ChampsCode } from '../clients/codes-promo';
import { famille, corps, estUnicite, identifiant, instantIso, texte, iso } from './clients-commun';

export const evenements = famille();
export const inscriptions = famille();

export const MESSAGE_COMPLET = 'Cette journée est complète.';
export const MESSAGE_DEJA_INSCRITE = 'Cette personne est déjà inscrite à cette journée.';
export const MESSAGE_INSCRITS = 'Un évènement qui a des inscrits ne se supprime pas.';
const EVENEMENT_INTROUVABLE = 'Cet évènement n’existe pas.';
/** Ce que l'index des inscriptions vivantes écrit quand il refuse un doublon. */
const DOUBLON = /inscriptions\.evenement_id/;

type Brut = Record<string, unknown>;

const enSortie = (e: Brut) => {
  const totales = e.places_totales === null ? null : Number(e.places_totales);
  const occupees = Number(e.places_occupees);
  return {
    id: e.id, nom: e.nom, type: e.type, debut: iso(e.debut as number), fin: iso(e.fin as number | null), ville: e.ville,
    placesTotales: totales, placesOccupees: occupees, placesLibres: totales === null ? null : Math.max(totales - occupees, 0),
    prixCentimes: e.prix_centimes, questionnaireRequis: Number(e.questionnaire_requis) === 1,
    urlInscription: e.url_inscription, publie: Number(e.publie) === 1,
    conditionsASaisir: Number(e.conditions_a_saisir) === 1,
  };
};

// `site` : ce qui manque pour que la console écrive les stages sur le site (§14.6.9) — l'écran le dit.
evenements.get('/', async (c) => c.json({
  evenements: (await listeEvenements(baseClients(c.env), Date.now())).map(enSortie),
  site: etatDuSite(c.env),
}));

evenements.get('/:id', async (c) => {
  const lu = await lireEvenement(baseClients(c.env), c.req.param('id'), Date.now());
  if (!lu) throw new Refus(EVENEMENT_INTROUVABLE, 404);
  const e = lu.evenement;
  return c.json({
    ...enSortie(e),
    metaDescription: e.meta_description, htmlPermalink: e.html_permalink, htmlProgramme: e.html_programme,
    htmlPrix: e.html_prix, htmlConditions: e.html_conditions, htmlLieuAdresse: e.html_lieu_adresse, htmlLieuInstructions: e.html_lieu_instructions,
    jours: lireJours(e.jours),
    inscriptions: lu.inscriptions.map((i) => ({
      id: i.id, statut: i.statut, modePaiement: i.mode_paiement, retenueJusqua: iso(i.retenue_jusqua as number | null),
      montantCentimes: i.montant_centimes, origine: i.origine, le: iso(i.created_at as number),
      paiement: i.paye_par ? { moyen: i.paye_par, le: iso(i.paye_le as number) } : null,
      questionnaire: i.questionnaire_id ? { id: i.questionnaire_id, etat: i.questionnaire_etat } : null,
      codePromo: i.code_promo ?? null,
      aContacter: Number(i.a_contacter) === 1,
      relanceeLe: iso(i.relancee_le as number | null),
      facture: typeof i.facture_qonto_id === 'string' && !i.facture_qonto_id.startsWith('en_cours:')
        ? { numero: i.facture_qonto_numero ?? null } : null,
      personne: { clientId: i.client_id ?? null, prenom: i.personne_prenom ?? null, nom: i.personne_nom ?? null },
    })),
  });
});

/**
 * L'essai à blanc d'un stage (lot 3, C4) : le fichier que le site recevrait, sans
 * rien écrire — en recette et en local aussi. Réservé à Florent comme toute la console.
 */
evenements.get('/:id/fichier-du-site', async (c) => {
  const essai = await essaiDuFichier(baseClients(c.env), c.req.param('id'), Date.now());
  if (!essai) throw new Refus(EVENEMENT_INTROUVABLE, 404);
  return c.json({ ...essai, site: etatDuSite(c.env) });
});

/** Les jours d'un stage (0005), en ISO ; une colonne illisible se lit comme absente. */
const lireJours = (brut: unknown): { debut: string; fin: string }[] | null => {
  if (typeof brut !== 'string' || !brut) return null;
  try {
    const jours = JSON.parse(brut) as { debut: number; fin: number }[];
    return Array.isArray(jours) ? jours.map((j) => ({ debut: iso(j.debut) as string, fin: iso(j.fin) as string })) : null;
  } catch { return null; }
};

const Jour = z.strictObject({ debut: instantIso, fin: instantIso });

/** Les contenus HTML voyagent tels quels : ils ne sont pas interprétés ici. */
const html = z.string().max(100_000).nullable();
const CHAMPS = {
  nom: z.string().trim().min(1).max(200).optional(),
  type: texte(60).optional(),
  debut: instantIso.optional(),
  fin: instantIso.nullable().optional(),
  ville: texte(80).optional(),
  placesTotales: z.number().int().min(0).max(10_000).nullable().optional(),
  prixCentimes: z.number().int().min(0).max(10_000_000).nullable().optional(),
  questionnaireRequis: z.boolean().optional(),
  publie: z.boolean().optional(),
  urlInscription: z.url().max(500).nullable().optional(),
  metaDescription: texte(500).optional(),
  htmlPermalink: html.optional(),
  htmlProgramme: html.optional(),
  htmlPrix: html.optional(),
  htmlConditions: html.optional(),
  htmlLieuAdresse: html.optional(),
  htmlLieuInstructions: html.optional(),
  /** Plusieurs jours, chacun avec ses heures : `debut` et `fin` les suivent (premier début, dernière fin). */
  jours: z.array(Jour).min(1).max(14).nullable().optional(),
};
const Modification = z.strictObject(CHAMPS);

/**
 * Les jours reçus deviennent la colonne `jours`, et `debut`–`fin` les suivent :
 * le début du premier, la fin du dernier — ce que lisent les listes et les places.
 */
const avecJours = <T extends { jours?: { debut: number; fin: number }[] | null }>(champs: T) => {
  const { jours, ...reste } = champs;
  if (jours === undefined) return reste;
  if (jours === null) return { ...reste, jours: null };
  const tries = [...jours].sort((a, b) => a.debut - b.debut);
  if (tries.some((j) => j.fin <= j.debut)) throw new Refus('Chaque jour doit finir après avoir commencé.', 400);
  return { ...reste, debut: tries[0].debut, fin: tries[tries.length - 1].fin, jours: tries.length > 1 ? JSON.stringify(tries) : null };
};
const Creation = z.strictObject({ ...CHAMPS, nom: z.string().trim().min(1).max(200), debut: instantIso });

const SANS_CONDITIONS = 'Pour être publié sur le site, un stage payant a besoin de ses conditions de paiement et d’annulation : écrivez-les dans « Contenus de la page du site », ou décochez « Publié sur le site ».';

evenements.post('/', async (c) => {
  const champs = avecJours(await corps(c, Creation));
  const db = baseClients(c.env);
  if (await publieraitSansConditions(db, null, champs, Date.now())) throw new Refus(SANS_CONDITIONS, 409);
  const id = newId();
  await creerEvenement(db, id, champs as typeof champs & { nom: string; debut: number }, Date.now());
  return c.json({ id }, 201);
});

evenements.patch('/:id', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  const champs = avecJours(await corps(c, Modification));
  if (await publieraitSansConditions(db, id, champs, Date.now())) throw new Refus(SANS_CONDITIONS, 409);
  if (await modifierEvenement(db, id, champs, Date.now())) return c.json({ id });
  const etat = await etatEvenement(db, id);
  if (!etat || etat.deleted_at !== null) throw new Refus(EVENEMENT_INTROUVABLE, 404);
  throw new Refus('Il y a plus de places occupées que ce nombre de places.', 409);
});

evenements.delete('/:id', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  if (await supprimerEvenement(db, id, Date.now())) return c.json({ id });
  const etat = await etatEvenement(db, id);
  if (!etat || etat.deleted_at !== null) throw new Refus(EVENEMENT_INTROUVABLE, 404);
  throw new Refus(MESSAGE_INSCRITS, 409);
});

// ─── L'onglet Messages d'un stage (lot 07) ──────────────────────────────────

evenements.get('/:id/messages', async (c) => {
  const lu = await messagesDeLEvenement(baseClients(c.env), c.req.param('id'));
  if (!lu) throw new Refus(EVENEMENT_INTROUVABLE, 404);
  return c.json(lu);
});

/**
 * « Écrire aux inscrits » : les infos pratiques relues, envoyées à chaque
 * inscrit vivant. La version lue protège d'un double envoi : un second clic
 * trouve la version déjà avancée.
 */
evenements.post('/:id/messages/inscrits', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  const e = await corps(c, z.strictObject({
    objet: z.string().trim().min(1).max(200), corps: z.string().trim().min(1).max(10_000), version: z.number().int().min(0),
  }));
  const etat = await etatEvenement(db, id);
  if (!etat || etat.deleted_at !== null) throw new Refus(EVENEMENT_INTROUVABLE, 404);
  const fait = await ecrireAuxInscrits(db, id, e.objet, e.corps, e.version, Date.now());
  if (!fait) throw new Refus('Un message a été envoyé entre-temps : rechargez la page.', 409);
  return c.json(fait);
});

/** 32 caractères tirés au hasard : la référence d'une inscription ne signifie rien. */
const reference = () => crypto.randomUUID().replace(/-/g, '');

evenements.post('/:id/inscriptions', async (c) => {
  const db = baseClients(c.env);
  const evenementId = c.req.param('id');
  // `virement` (lot 07) : la place est retenue en attendant le virement, et la
  // personne reçoit « Paiement en attente », avec les coordonnées bancaires.
  const { clientId, virement } = await corps(c, z.strictObject({ clientId: identifiant, virement: z.boolean().optional() }));
  const id = newId();
  const maintenant = Date.now();
  try {
    const issue = await prendrePlace(db, {
      id, evenementId, clientId, reference: reference(), origine: 'console',
      ...(virement
        // Comme sur le site (03/12/2026) : par virement, la place reste gardée sans échéance ;
        // le rappel et « À contacter » du Flux prennent le relais.
        ? { statut: 'retenue' as const, modePaiement: 'virement' as const, retenueJusqua: maintenant }
        : { statut: 'confirmee' as const }),
    }, maintenant);
    if (issue.faite) {
      if (virement) await inscrireMessageInscription(db, 'inscription_paiement_attente', id, maintenant).run();
      return c.json({ id }, 201);
    }
  } catch (err) {
    if (estUnicite(err, DOUBLON)) throw new Refus(MESSAGE_DEJA_INSCRITE, 409);
    throw err;
  }
  const etat = await etatEvenement(db, evenementId);
  if (!etat || etat.deleted_at !== null) throw new Refus(EVENEMENT_INTROUVABLE, 404);
  if (etat.places_totales === null) throw new Refus('Cette journée n’a pas de nombre de places : l’inscription se fait ailleurs.', 409);
  throw new Refus(MESSAGE_COMPLET, 409);
});

const Statut = z.strictObject({ statut: z.enum(['annulee', 'deconseillee', 'confirmee']) });

inscriptions.patch('/:id', async (c) => {
  const db = baseClients(c.env);
  const id = c.req.param('id');
  const { statut } = await corps(c, Statut);
  const maintenant = Date.now();
  if (statut !== 'confirmee') {
    if (!(await changerStatutInscription(db, id, statut, maintenant))) throw new Refus('Cette inscription n’existe pas.', 404);
    return c.json({ id });
  }
  try {
    if ((await confirmerInscription(db, id, maintenant)).faite) return c.json({ id });
  } catch (err) {
    if (estUnicite(err, DOUBLON)) throw new Refus(MESSAGE_DEJA_INSCRITE, 409);
    throw err;
  }
  if (!(await inscriptionExiste(db, id))) throw new Refus('Cette inscription n’existe pas.', 404);
  throw new Refus(MESSAGE_COMPLET, 409);
});

/** Encaisser à la main un stage payé en espèces ou par virement (refonte, lot 8). */
inscriptions.post('/:id/paiement', async (c) => {
  const db = baseClients(c.env);
  const { moyen } = await corps(c, z.strictObject({ moyen: z.enum(['especes', 'virement', 'zettle']) }));
  if (await encaisserInscription(db, c.req.param('id'), moyen, Date.now())) return c.json({ id: c.req.param('id') });
  if (!(await inscriptionExiste(db, c.req.param('id')))) throw new Refus('Cette inscription n’existe pas.', 404);
  throw new Refus('Rien à encaisser : l’inscription est déjà payée, ou elle est annulée.', 409);
});

/**
 * Le lien de paiement d'une inscription (03/12/2026) : `<PAGE_INSCRIPTION>#paiement=<jeton>`,
 * à copier dans un message. Rangé nulle part ; il ne paie que cette inscription, à son
 * montant, vaut deux mois et pas au-delà du stage. Une instruction.
 */
inscriptions.post('/:id/lien-paiement', async (c) => {
  const db = baseClients(c.env);
  if (!secretDesPortes(c.env)) throw new Refus('Le secret des liens n’est pas configuré dans cet environnement (PORTES_SECRET).', 409);
  const id = c.req.param('id');
  const i = await db.prepare(`
    SELECT i.statut, i.liens_version, e.debut, COALESCE(i.montant_centimes, e.prix_centimes, 0) AS montant,
      EXISTS (SELECT 1 FROM paiements p WHERE p.inscription_id = i.id AND p.statut = 'reussi') AS paye
    FROM inscriptions i JOIN evenements e ON e.id = i.evenement_id WHERE i.id = ?1`).bind(id)
    .first<{ statut: string; liens_version: number; debut: number; montant: number; paye: number }>();
  if (!i) throw new Refus('Cette inscription n’existe pas.', 404);
  if (Number(i.paye) === 1 || i.statut === 'payee' || i.statut === 'deconseillee' || Number(i.montant) <= 0) {
    throw new Refus('Cette inscription n’attend pas de paiement : réglée, gratuite ou déconseillée.', 409);
  }
  if (Number(i.debut) <= Date.now()) throw new Refus('Le stage a commencé : le lien ne servirait plus.', 409);
  const lien = await lienDePaiementInscription(c.env, id, Number(i.liens_version ?? 1), Number(i.debut), Date.now());
  if (!lien) throw new Refus('La page d’inscription n’est pas configurée dans cet environnement (PAGE_INSCRIPTION).', 409);
  return c.json({ lien });
});

/** « Contactée » : l'alerte « À contacter » se résout, et ne se rouvrira pas. Une instruction. */
inscriptions.post('/:id/contactee', async (c) => {
  const db = baseClients(c.env);
  const r = await db.prepare(`
    UPDATE alertes SET resolue_le = ?2, updated_at = ?2
    WHERE sorte = 'a_contacter' AND objet_type = 'inscription' AND objet_id = ?1 AND resolue_le IS NULL`)
    .bind(c.req.param('id'), Date.now()).run();
  if ((r.meta.changes ?? 0) === 0 && !(await inscriptionExiste(db, c.req.param('id')))) throw new Refus('Cette inscription n’existe pas.', 404);
  return c.json({ id: c.req.param('id') });
});

/** La facture brouillon d'un stage, à la demande (le passage planifié la crée aussi, le stage passé). */
inscriptions.post('/:id/facture', async (c) => {
  const f = await creerFactureDInscription(c.env, baseClients(c.env), c.req.param('id'), Date.now());
  return c.json({ id: c.req.param('id'), numero: f.numero, bacASable: f.bacASable });
});

// ─── Les codes promo des stages (02/12/2026, §14.6.6) ───────────────────────

const MESSAGE_CODE_PRIS = 'Ce code existe déjà.';
const MESSAGE_CODE_FORME = 'Un code : de 2 à 40 lettres, chiffres, tirets ou soulignés, sans espace.';
const MESSAGE_REDUCTION = 'Une réduction : en pourcentage (1 à 99) ou en euros, l’un des deux. Pas de code à 100 %.';

const ChampsDuCode = {
  code: z.string().trim().min(1).max(60).optional(),
  // Pas de code à 100 % (Florent, 02/12/2026) : la base admet 100, la route s'arrête à 99.
  reductionPourcent: z.number().int().min(1).max(99).nullable().optional(),
  reductionCentimes: z.number().int().min(1).max(10_000_000).nullable().optional(),
  evenementId: identifiant.nullable().optional(),
  finLe: instantIso.nullable().optional(),
  utilisationsMax: z.number().int().min(1).max(10_000).nullable().optional(),
  actif: z.boolean().optional(),
};

/** Le code mis en forme, et la réduction : l'une ou l'autre, jamais les deux. */
const champsVerifies = (c: ChampsCode, creation: boolean): ChampsCode => {
  const champs = { ...c };
  if (champs.code !== undefined) {
    champs.code = normaliserCode(champs.code);
    if (!CODE_VALIDE.test(champs.code)) throw new Refus(MESSAGE_CODE_FORME, 400);
  }
  const p = champs.reductionPourcent, e = champs.reductionCentimes;
  if (creation || p !== undefined || e !== undefined) {
    if ((p ?? null) === null === ((e ?? null) === null)) throw new Refus(MESSAGE_REDUCTION, 400);
    champs.reductionPourcent = p ?? null;
    champs.reductionCentimes = e ?? null;
  }
  return champs;
};

const CODE_UNIQUE = /codes_promo\.code/;

const codeEnSortie = (k: Record<string, unknown>) => ({
  id: k.id, code: k.code, reductionPourcent: k.reduction_pourcent ?? null, reductionCentimes: k.reduction_centimes ?? null,
  evenement: k.evenement_id ? { id: k.evenement_id, nom: k.evenement_nom ?? null, debut: iso(k.evenement_debut as number | null) } : null,
  finLe: iso(k.fin_le as number | null), utilisationsMax: k.utilisations_max ?? null, utilisations: Number(k.utilisations ?? 0),
  actif: Number(k.actif) === 1, creeLe: iso(k.created_at as number),
});

inscriptions.get('/codes-promo', async (c) => c.json({ codes: (await listeCodes(baseClients(c.env))).map(codeEnSortie) }));

inscriptions.post('/codes-promo', async (c) => {
  const champs = champsVerifies(await corps(c, z.strictObject({ ...ChampsDuCode, code: z.string().trim().min(1).max(60) })), true);
  try {
    const id = await creerCode(baseClients(c.env), champs as ChampsCode & { code: string }, Date.now());
    return c.json({ id }, 201);
  } catch (err) {
    if (estUnicite(err, CODE_UNIQUE)) throw new Refus(MESSAGE_CODE_PRIS, 409);
    throw err;
  }
});

inscriptions.patch('/codes-promo/:id', async (c) => {
  const champs = champsVerifies(await corps(c, z.strictObject(ChampsDuCode)), false);
  try {
    if (!(await modifierCode(baseClients(c.env), c.req.param('id'), champs, Date.now()))) throw new Refus('Ce code n’existe pas.', 404);
  } catch (err) {
    if (estUnicite(err, CODE_UNIQUE)) throw new Refus(MESSAGE_CODE_PRIS, 409);
    throw err;
  }
  return c.json({ id: c.req.param('id') });
});
