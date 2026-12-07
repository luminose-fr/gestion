/**
 * Avancer son rendez-vous sur un créneau libéré (SPEC §14.6.8 ; parcours de
 * Florent du 06/12/2026).
 *
 *   - `lireCreneauLibere` — `POST /v1/creneau-libere` : ce que le lien propose.
 *     **Une lecture** : ni clé, ni commande, rien n'est écrit. Une messagerie
 *     qui ouvre les liens d'un e-mail toute seule ne prend pas le créneau.
 *   - `confirmerCreneauLibere` — `POST /v1/creneau-libere/confirmer` : la
 *     décision. **Premier arrivé, premier servi**, au moment du clic : un seul
 *     lot vérifie que le lien vaut, que la séance est toujours prévue et n'a pas
 *     bougé depuis l'envoi, que le créneau n'est pas pris, n'est pas trop proche,
 *     et que tout l'intervalle visé est libre, marge comprise ; puis il prend le
 *     créneau, déplace la séance, écrit le mouvement et l'alerte de Florent.
 *     Tout, ou rien (§14.4, règle 6). Deux clics au même instant : un seul gagne,
 *     l'autre lit « vient d'être pris ».
 *
 * Après la réponse : l'agenda Google suit, la personne reçoit l'e-mail et le
 * SMS « Rendez-vous avancé », Florent son alerte, et le créneau qu'elle rend
 * est proposé à son tour aux personnes qui restent (la cascade).
 *
 * **Le lien ne sert qu'à cela** : il ne lit que les deux dates, le type, la
 * durée et le lieu ; ni nom, ni autre séance. La règle des 48 h ne joue pas :
 * la personne avance son rendez-vous sur une proposition de Florent.
 */
import {
  refuser, valider, lectureCreneauLibere as schemaLecture, confirmationCreneauLibere as schemaConfirmation, type Reponse,
} from '@luminose/contrat';
import { isoDeParis } from '@luminose/pratique';
import type { Env } from '../../env';
import { newId } from '../../db';
import { baseClients, clientsReliee } from '../base';
import { verifierJeton } from '../jetons';
import { decisionCommande, empreinteDe, lireCommande, reponseAuRejeu, commandeExiste, type CommandeVue } from '../commandes';
import { seancePayable, lienDePaiement } from '../paiements';
import { inscrireAlerteAvance, cleAlerteAvance, releverLesNotifications } from '../notifications';
import { libreSurLeCreneau, tientDansLeCreneau, libererApresMouvement } from '../liberation';
import { ouvrirAgenda } from '../agenda';
import { synchroniserAgenda } from '../agenda-seances';
import { inscrireMessagesSeance } from '../messages-seances';

const HEURE = 3_600_000;
/** En deçà, le règlement est dû avant la séance (« au moins 3 jours avant ») : la page le rappelle. */
const REGLEMENT_AVANT_MS = 72 * HEURE;
const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";
const ADRESSE = '2 avenue de Verdun, 31290 Villefranche-de-Lauragais';
const LIEUX: Record<string, string> = { visio: 'En visio', appel: 'Par téléphone', visio_ou_appel: 'En visio ou par téléphone' };

type Reception = { reponse: Reponse; suite: () => Promise<void> };
const RIEN = async () => {};

type Lue = {
  creneau_id: string; propose: number; fin: number; pris_par: string | null;
  id: string; statut: string; revision: number; debut: number; occupe_jusqua: number; duree_min: number;
  etat_paiement: string; montant_centimes: number; liens_version: number; type: string | null; lieu: string | null;
  libre: number; min_h: number; paiement_reussi: number;
};

/**
 * UNE lecture groupée : l'interrupteur, le créneau et la séance du lien, avec ce
 * qu'il faut pour trancher. Le jeton est vérifié avant : faux, échu ou d'un
 * autre usage, la lecture se fait sur un identifiant témoin — le même nombre
 * d'instructions, et rien de trouvé.
 */
const lire = async (env: Env, jeton: string, maintenant: number, enPlus: D1PreparedStatement[] = []) => {
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  const contenu = await verifierJeton(env, jeton, 'creneau', maintenant);
  const [creneauId = '', seanceId = ''] = (contenu?.objet ?? '').split(':');
  const db = baseClients(env);
  const [reglage, lignes, ...plus] = await db.batch([
    db.prepare(INTERRUPTEUR),
    db.prepare(`
      SELECT c.id AS creneau_id, c.debut AS propose, c.fin, c.pris_par,
        s.id, s.statut, s.revision, s.debut, s.occupe_jusqua, s.duree_min, s.etat_paiement, s.montant_centimes, s.liens_version,
        t.libelle AS type, COALESCE(s.mode, t.lieu) AS lieu,
        (${tientDansLeCreneau('c', 's')}) AND ${libreSurLeCreneau('c', 's')} AS libre,
        COALESCE((SELECT valeur FROM reglages WHERE cle = 'liste_attente_creneau_min_h'), 48) AS min_h,
        EXISTS (SELECT 1 FROM paiements p WHERE p.seance_id = s.id AND p.statut = 'reussi') AS paiement_reussi
      FROM creneaux_liberes c JOIN seances s ON s.id = ?2 LEFT JOIN types_seance t ON t.id = s.type_seance_id
      WHERE c.id = ?1`).bind(creneauId, seanceId),
    ...enPlus,
  ]);
  const ouverte = Number((reglage.results?.[0] as { valeur?: number } | undefined)?.valeur ?? 0) === 1;
  const l = contenu ? ((lignes.results?.[0] as Lue | undefined) ?? null) : null;
  return { db, ouverte, l, version: contenu?.version ?? -1, plus };
};

const rendezVous = (l: Lue) => ({
  seance: String(l.type ?? 'Séance').slice(0, 120),
  duree_min: Number(l.duree_min),
  lieu: LIEUX[String(l.lieu)] ?? ADRESSE,
});

/** L'état du lien, d'après la lecture : la page a une phrase et une sortie pour chacun. */
const etatDe = (l: Lue, version: number, maintenant: number) => {
  // Déjà fait par cette personne : la page rouverte le dit, plutôt que « ne correspond plus ».
  if (l.pris_par === l.id && l.statut === 'prevue' && Number(l.debut) === Number(l.propose)) return 'deplace' as const;
  if (l.statut !== 'prevue' || Number(l.revision) !== version) return 'change' as const;
  if (l.pris_par !== null) return 'pris' as const;
  if (Number(l.propose) < maintenant + Number(l.min_h) * HEURE) return 'expire' as const;
  if (Number(l.libre) !== 1) return 'pris' as const;
  return 'propose' as const;
};

/** La réponse d'un état qui n'est pas une proposition : rien n'a été, ni ne sera, écrit. */
const reponseDe = (l: Lue, etat: Exclude<ReturnType<typeof etatDe>, 'propose'>): Reponse => {
  if (etat === 'deplace') return { ok: true, etat, nouveau: isoDeParis(Number(l.debut)), ...rendezVous(l) };
  if (etat === 'change') return { ok: true, etat };
  return { ok: true, etat, actuel: isoDeParis(Number(l.debut)) };
};

/** `POST /v1/creneau-libere`. */
export const lireCreneauLibere = async (env: Env, envoi: unknown, maintenant: number): Promise<Reponse> => {
  const v = valider(schemaLecture, envoi);
  if (!v.valide) return v.refus;
  const { ouverte, l, version } = await lire(env, v.donnees.jeton, maintenant);
  if (!ouverte) return refuser('ferme');
  if (!l) return refuser('lien_invalide');
  const etat = etatDe(l, version, maintenant);
  if (etat !== 'propose') return reponseDe(l, etat);
  // Pas réglée, et le nouveau créneau à moins de trois jours : « Le règlement est à faire avant la séance ».
  const regler = seancePayable(l) && Number(l.paiement_reussi) !== 1 && Number(l.propose) - maintenant < REGLEMENT_AVANT_MS;
  const paiementUrl = regler ? await lienDePaiement(env, l.id, Number(l.liens_version), maintenant) : null;
  return {
    ok: true, etat, actuel: isoDeParis(Number(l.debut)), propose: isoDeParis(Number(l.propose)), ...rendezVous(l),
    ...(paiementUrl ? { paiement_url: paiementUrl } : {}),
  };
};

/** `POST /v1/creneau-libere/confirmer`. `suite` : l'agenda, les messages, l'alerte, la cascade — après la réponse. */
export const confirmerCreneauLibere = async (env: Env, envoi: unknown, maintenant: number): Promise<Reception> => {
  const v = valider(schemaConfirmation, envoi);
  if (!v.valide) return { reponse: v.refus, suite: RIEN };
  const { cle, jeton } = v.donnees;
  const empreinte = await empreinteDe(env, v.donnees);
  const db0 = baseClients(env);
  const { db, ouverte, l, version, plus } = await lire(env, jeton, maintenant, [lireCommande(db0, 'publique', cle)]);
  if (!ouverte) return { reponse: refuser('ferme'), suite: RIEN };
  // Une clé déjà vue : le même reçu, sans rien rejouer (règle 5).
  const deja = (plus[0].results?.[0] as CommandeVue | undefined) ?? null;
  if (deja) return { reponse: reponseAuRejeu(deja, empreinte), suite: RIEN };
  if (!l) return { reponse: refuser('lien_invalide'), suite: RIEN };
  const etat = etatDe(l, version, maintenant);
  if (etat !== 'propose') return { reponse: reponseDe(l, etat), suite: RIEN };

  const occupation = Number(l.occupe_jusqua) - Number(l.debut);
  const nouveau = Number(l.propose);
  const recu: Reponse = { ok: true, etat: 'deplace', nouveau: isoDeParis(nouveau), ...rendezVous(l) };
  const commandeId = newId();
  // Des identifiants lus en base (des UUID) et des entiers calculés ici : écrits tels quels.
  const id = (x: string) => `'${x.replace(/'/g, '')}'`;
  const [S, C] = [id(l.id), id(l.creneau_id)];
  const revision = Math.trunc(Number(l.revision));
  // La décision, en une condition : tout ce que la lecture a vu, revu dans l'instruction.
  const decision = `EXISTS (
    SELECT 1 FROM seances s JOIN creneaux_liberes c ON c.id = ${C}
    WHERE s.id = ${S} AND s.statut = 'prevue' AND s.revision = ${revision} AND c.pris_par IS NULL
      AND c.debut >= ?9 + COALESCE((SELECT valeur FROM reglages WHERE cle = 'liste_attente_creneau_min_h'), 48) * ${HEURE}
      AND ${tientDansLeCreneau('c', 's')} AND ${libreSurLeCreneau('c', 's')}
  )`;
  const lie = commandeExiste(id(commandeId));

  const resultats = await db.batch([
    // 0. La commande : elle n'existe que si le créneau est encore à prendre.
    decisionCommande(db, {
      id: commandeId, porte: 'publique', cle, sorte: 'deplacement', objetType: 'seance', objetId: l.id,
      empreinte, recu, borne: null,
    }, maintenant, decision),
    // 1. Le mouvement, avant le déplacement : il garde l'ancien début. « Par la personne ».
    db.prepare(`
      INSERT INTO seances_mouvements (id, seance_id, nature, par, ancien_debut, nouveau_debut, revision, prevenir, created_at, updated_at)
      SELECT ?1, s.id, 'deplacee', 'personne', s.debut, ?2, s.revision + 1, 1, ?3, ?3 FROM seances s WHERE s.id = ${S} AND ${lie}`)
      .bind(newId(), nouveau, maintenant),
    // 2. Le créneau est pris : les autres liens diront « vient d'être pris ».
    db.prepare(`UPDATE creneaux_liberes SET pris_par = ${S}, pris_le = ?1, updated_at = ?1 WHERE id = ${C} AND pris_par IS NULL AND ${lie}`)
      .bind(maintenant),
    // 3. La séance se déplace : même durée, même marge ; l'agenda Google est à réécrire.
    db.prepare(`
      UPDATE seances SET debut = ?1, occupe_jusqua = ?1 + ?2, revision = revision + 1, agenda_etat = 'a_ecrire', updated_at = ?3
      WHERE id = ${S} AND revision = ${revision} AND ${lie}`).bind(nouveau, occupation, maintenant),
    // 4. L'alerte « Rendez-vous avancé » de Florent, à la nouvelle révision.
    inscrireAlerteAvance(db, l.id, revision + 1, maintenant, lie),
  ]);
  if (resultats[0].meta.changes === 1) return { reponse: recu, suite: () => apresAvancement(env, l.id) };

  // Rien d'écrit : la même clé arrivée entre-temps, ou le créneau pris à l'instant.
  const relu = await lire(env, jeton, maintenant, [lireCommande(db, 'publique', cle)]);
  const vue = (relu.plus[0].results?.[0] as CommandeVue | undefined) ?? null;
  if (vue) return { reponse: reponseAuRejeu(vue, empreinte), suite: RIEN };
  if (!relu.l) return { reponse: refuser('lien_invalide'), suite: RIEN };
  const ensuite = etatDe(relu.l, relu.version, maintenant);
  return { reponse: reponseDe(relu.l, ensuite === 'propose' ? 'pris' : ensuite), suite: RIEN };
};

/**
 * Après un rendez-vous avancé, une fois la réponse rendue : l'alerte de Florent
 * tout de suite (comme une réservation), puis l'agenda Google et, une fois
 * d'accord, l'e-mail et le SMS « Rendez-vous avancé » ; enfin la cascade — le
 * créneau rendu par la personne, proposé à celles qui restent. Chaque étape se
 * reprend seule si elle manque : le passage représente l'alerte, reprend
 * l'agenda en échec ; seule la cascade ne se rattrape pas, et ne casse rien.
 */
export const apresAvancement = async (env: Env, seanceId: string): Promise<void> => {
  const db = baseClients(env);
  try {
    const s = await db.prepare('SELECT revision FROM seances WHERE id = ?1').bind(seanceId).first<{ revision: number }>();
    if (s) await releverLesNotifications(env, Date.now(), 1, cleAlerteAvance(seanceId, Number(s.revision)));
  } catch {
    console.error('incident: notification_avance');
  }
  const agenda = await ouvrirAgenda(env);
  if (agenda) await synchroniserAgenda(env, db, agenda, seanceId);
  else await inscrireMessagesSeance(db, seanceId, Date.now());
  await libererApresMouvement(db, seanceId, Date.now());
};
