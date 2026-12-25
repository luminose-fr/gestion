/**
 * Tenir l'agenda Google d'accord avec les séances (SPEC §14.4, §14.12).
 *
 * **Une seule fonction, quelle que soit la cause** — une réservation du site,
 * un rendez-vous posé, déplacé, annulé ou remis à « prévue » dans la console,
 * un type ou un mode changés : `synchroniserAgenda` lit la séance telle
 * qu'elle est, et rend l'agenda conforme. Elle se rejoue sans rien doubler.
 *
 *   - prévue, sans évènement      → écrit (avec un lien Meet en visio) ;
 *   - prévue, avec un évènement   → mis à jour ; disparu de l'agenda, réécrit ;
 *   - annulée, avec un évènement  → retiré ;
 *   - réalisée, absente           → laissée telle quelle : c'est l'histoire.
 *
 * Une fois l'agenda d'accord, elle inscrit les messages de la séance dans son
 * état présent (messages-seances.ts) : confirmation et rappel, ou annulation.
 *
 * Elle part APRÈS la réponse (`waitUntil`) : un agenda en panne ne bloque ni la
 * console ni la porte. Une synchronisation manquée met la séance en `echec`, et
 * le passage planifié la reprend. Agenda non relié : rien, et rien n'est noté.
 */
import type { Env } from '../env';
import { baseClients, clientsReliee } from './base';
import { ouvrirAgenda, type Agenda } from './agenda';
import { inscrireMessagesSeance } from './messages-seances';
import { inscrireOrdre } from './ordres';
import { ouvrirAlerte } from './alertes';

const MINUTE = 60_000;
const LIBELLES_MODE: Record<string, string> = { sur_place: 'sur place', visio: 'en visio', appel: 'par téléphone' };

type Ligne = Record<string, string | number | null>;

const lire = (db: D1Database, seanceId: string) => db.prepare(`
  SELECT s.id, s.debut, s.duree_min, s.mode, s.statut, s.revision, s.origine, s.agenda_etat, s.agenda_evenement_id, s.visio_url, s.identite_recue,
    t.libelle AS type, c.prenom, c.nom, c.telephone
  FROM seances s LEFT JOIN types_seance t ON t.id = s.type_seance_id LEFT JOIN clients c ON c.id = s.client_id
  WHERE s.id = ?1`).bind(seanceId).first<Ligne>();

/** Le titre et la description : le type et le nom, tels que la fiche ou l'envoi les donnent. En recette, « [Recette] ». */
const rendezVous = (env: Env, s: Ligne) => {
  let recue: { prenom?: string; nom?: string; telephone?: string } = {};
  try { recue = JSON.parse(String(s.identite_recue ?? '{}')); } catch { /* sans identité reçue */ }
  const nom = [s.prenom ?? recue.prenom, s.nom ?? recue.nom].filter(Boolean).join(' ') || 'Personne à rapprocher';
  const recette = env.ENVIRONNEMENT === 'recette';
  const adresseConsole = recette ? 'https://gestion-recette.luminose.fr' : 'https://gestion.luminose.fr';
  const telephone = s.telephone ?? recue.telephone;
  const debut = Number(s.debut);
  return {
    seanceId: String(s.id),
    titre: `${recette ? '[Recette] ' : ''}${s.type ?? 'Séance'} — ${nom}`,
    description: [
      `${s.origine === 'site' ? 'Réservée sur le site' : 'Posée dans gestion'}, ${LIBELLES_MODE[String(s.mode)] ?? ''}`.trim().replace(/,$/, ''),
      telephone ? `Téléphone : ${telephone}` : null,
      `Dans gestion : ${adresseConsole}/#agenda/${encodeURIComponent(String(s.id))}`,
    ].filter(Boolean).join('\n'),
    debut,
    fin: debut + Number(s.duree_min) * MINUTE,
    visio: s.mode === 'visio',
  };
};

/** La séance n'est plus « effacée de l'agenda » : elle y est revenue. */
const resoudreEffacee = (db: D1Database, seanceId: string, maintenant: number) => db.prepare(`
  UPDATE alertes SET resolue_le = ?2, updated_at = ?2
  WHERE sorte = 'a_revoir' AND objet_type = 'seance' AND objet_id = ?1 AND resolue_le IS NULL`).bind(seanceId, maintenant);

const noter = (db: D1Database, seanceId: string, etat: 'ecrit' | 'echec', evenementId?: string | null, visioUrl?: string | null) =>
  db.prepare(`UPDATE seances SET agenda_etat = ?2, agenda_evenement_id = CASE WHEN ?3 = 1 THEN ?4 ELSE agenda_evenement_id END,
      visio_url = COALESCE(?5, visio_url), updated_at = ?6 WHERE id = ?1`)
    .bind(seanceId, etat, evenementId !== undefined ? 1 : 0, evenementId ?? null, visioUrl ?? null, Date.now()).run();

/**
 * Noter un évènement écrit pour une séance PRÉVUE, à la révision lue — et seulement alors.
 * Lot 6 du 13/12/2026 : en recette, une séance posée puis annulée 115 ms plus tard a gardé
 * son évènement. Les deux synchronisations couraient ensemble ; celle de l'annulation, finie
 * la première, n'avait rien à retirer ; celle de la pose a écrit l'évènement ensuite, et l'a
 * noté sur une séance déjà annulée. Rend `false` si la séance a changé entre-temps.
 */
const noterSiToujoursPrevue = async (db: D1Database, seanceId: string, revision: number, evenementId: string, visioUrl?: string | null) => {
  const [r] = await db.batch([
    db.prepare(`UPDATE seances SET agenda_etat = 'ecrit', agenda_evenement_id = ?3,
      visio_url = COALESCE(?4, visio_url), updated_at = ?5 WHERE id = ?1 AND statut = 'prevue' AND revision = ?2`)
      .bind(seanceId, revision, evenementId, visioUrl ?? null, Date.now()),
    // Écrit : une séance effacée de l'agenda à la main y est revenue.
    resoudreEffacee(db, seanceId, Date.now()),
  ]);
  return r.meta.changes === 1;
};

/**
 * L'alerte d'une écriture d'agenda manquée (lot 6) : Florent sait qu'un rendez-vous n'est
 * pas — ou plus — comme il faut dans son agenda. Un quart d'heure de délai : le passage
 * suivant la reprend, et l'alerte s'annule si elle a réussi. Une par séance, révision et état.
 */
const alerterEchec = (db: D1Database, s: Ligne) => inscrireOrdre(db, {
  sorte: 'notification.florent', modeleCle: null, objetType: 'seance', objetId: String(s.id),
  prevuLe: Date.now() + 15 * MINUTE, cleUnicite: `agenda:${s.id}:${s.revision}-${s.statut}`,
}, Date.now()).run();

/** Rend l'agenda conforme à la séance. Ne lève pas. `true` : l'agenda est d'accord. */
export const synchroniserAgenda = async (env: Env, db: D1Database, agenda: Agenda, seanceId: string, essais = 2): Promise<boolean> => {
  const s = await lire(db, seanceId);
  if (!s) return false;
  const revision = Number(s.revision ?? 0);
  const evenement = s.agenda_evenement_id ? String(s.agenda_evenement_id) : null;
  try {
    if (s.statut === 'annulee') {
      if (evenement) await agenda.retirer(evenement);
      await noter(db, seanceId, 'ecrit', null);
      await inscrireMessagesSeance(db, seanceId, Date.now());
      return true;
    }
    if (s.statut !== 'prevue') return true;
    const rv = rendezVous(env, s);
    if (evenement) {
      const fait = await agenda.modifier(evenement, rv, rv.visio && !s.visio_url);
      if (fait) {
        if (!await noterSiToujoursPrevue(db, seanceId, revision, evenement, fait.visioUrl)) return synchroniserAgenda(env, db, agenda, seanceId, essais - 1);
        await inscrireMessagesSeance(db, seanceId, Date.now());
        return true;
      }
      // Disparu de l'agenda (supprimé à la main, ou un autre agenda d'écriture) : on le réécrit.
    }
    const { evenementId, visioUrl } = await agenda.ecrire(rv);
    if (!await noterSiToujoursPrevue(db, seanceId, revision, evenementId, visioUrl)) {
      // La séance a changé pendant l'écriture (annulée, déplacée) : l'évènement écrit ne lui
      // correspond plus. Il est retiré, puis la séance est relue et l'agenda rendu conforme.
      await agenda.retirer(evenementId);
      if (essais <= 0) throw new Error('agenda.course');
      return synchroniserAgenda(env, db, agenda, seanceId, essais - 1);
    }
    // La confirmation et le rappel, une fois l'agenda écrit (contrat §3.1, point 3).
    await inscrireMessagesSeance(db, seanceId, Date.now());
    return true;
  } catch (erreur) {
    console.error(erreur instanceof Error && erreur.message.startsWith('agenda.') ? erreur.message : 'agenda.synchronisation');
    await noter(db, seanceId, 'echec');
    await alerterEchec(db, s).catch(() => { console.error('agenda.alerte'); });
    return false;
  }
};

/**
 * Après une action de la console : l'agenda suit, après la réponse. Rien si
 * l'agenda n'est pas relié ou la base des clients absente.
 */
export const apresChangement = (env: Env, contexte: () => { waitUntil: (p: Promise<unknown>) => void }, seanceId: string) => {
  const travail = (async () => {
    if (!clientsReliee(env)) return;
    const agenda = await ouvrirAgenda(env);
    // Sans agenda relié, les messages partent tout de suite ; avec, une fois l'agenda d'accord.
    if (agenda) await synchroniserAgenda(env, baseClients(env), agenda, seanceId);
    else await inscrireMessagesSeance(baseClients(env), seanceId, Date.now());
  })().catch(() => { console.error('agenda.apres_changement'); });
  // Sans contexte d'exécution (un appel direct, dans les essais), le travail part seul.
  try { contexte().waitUntil(travail); } catch { void travail; }
};

/**
 * Le passage planifié : les séances dont la synchronisation a échoué, quelques-unes
 * à la fois (§14.7) ; les séances passées ne se rattrapent pas. Agenda non relié : rien.
 * Lot 6 : aussi celles restées « à écrire » depuis plus de dix minutes — une
 * synchronisation partie après la réponse et perdue (le Worker arrêté avant la fin)
 * ne laissait aucune trace, et une annulation gardait son évènement pour toujours.
 */
export const reprendreLesAgendas = async (env: Env, limite = 5): Promise<number> => {
  if (!clientsReliee(env)) return 0;
  const agenda = await ouvrirAgenda(env);
  if (!agenda) return 0;
  const db = baseClients(env);
  const { results } = await db.prepare(`
    SELECT id FROM seances WHERE debut > ?1
      AND (agenda_etat = 'echec' OR (agenda_etat = 'a_ecrire' AND updated_at < ?1 - ${10 * MINUTE}))
    ORDER BY debut LIMIT ?2`)
    .bind(Date.now(), limite).all<{ id: string }>();
  let faites = 0;
  for (const { id } of results) if (await synchroniserAgenda(env, db, agenda, id)) faites += 1;
  return faites;
};

/** Ce que le passage relit de l'agenda : une semaine, pour couvrir une connexion Google restée en panne. */
const RELECTURE_MS = 7 * 24 * 60 * MINUTE;

/**
 * Une séance à venir effacée à la main dans Google Agenda (Florent, 25/12/2026) :
 * gestion ne sait pas si c'est une erreur ou une annulation voulue. Elle ne remet
 * rien et n'annule rien : l'alerte `a_revoir` s'ouvre sur la séance, Florent est
 * prévenu, et choisit dans l'écran de la séance.
 *
 * Une alerte par effacement : son heure, dite par Google, empêche la même de se
 * rouvrir au passage suivant. Un évènement rétabli dans Google referme la sienne.
 * Rend le nombre de séances signalées ou refermées. Agenda non relié : rien.
 */
export const releverLesEffacementsAgenda = async (env: Env, maintenant: number): Promise<number> => {
  if (!clientsReliee(env)) return 0;
  const db = baseClients(env);
  const A_VENIR = `statut = 'prevue' AND agenda_etat = 'ecrit' AND agenda_evenement_id IS NOT NULL AND debut > ?1`;
  // Rien d'écrit pour l'avenir : Google n'est pas interrogé.
  if (!await db.prepare(`SELECT 1 FROM seances WHERE ${A_VENIR} LIMIT 1`).bind(maintenant).first()) return 0;
  const agenda = await ouvrirAgenda(env);
  if (!agenda) return 0;
  const changes = new Map((await agenda.changes(maintenant - RELECTURE_MS)).map((e) => [e.evenementId, e]));
  if (!changes.size) return 0;
  const { results } = await db.prepare(`
    SELECT s.id, s.agenda_evenement_id AS evenement,
      (SELECT MAX(a.created_at) FROM alertes a WHERE a.sorte = 'a_revoir' AND a.objet_type = 'seance' AND a.objet_id = s.id) AS signalee,
      EXISTS (SELECT 1 FROM alertes a WHERE a.sorte = 'a_revoir' AND a.objet_type = 'seance' AND a.objet_id = s.id AND a.resolue_le IS NULL) AS ouverte
    FROM seances s WHERE ${A_VENIR} AND agenda_evenement_id IN (SELECT value FROM json_each(?2)) ORDER BY debut LIMIT 200`)
    .bind(maintenant, JSON.stringify([...changes.keys()])).all<{ id: string; evenement: string; signalee: number | null; ouverte: number }>();
  const instructions: D1PreparedStatement[] = [];
  let vues = 0;
  for (const s of results) {
    const e = changes.get(s.evenement)!;
    if (!e.efface && Number(s.ouverte) === 1) {
      instructions.push(resoudreEffacee(db, s.id, maintenant));
      vues += 1;
    } else if (e.efface && Number(s.ouverte) !== 1 && !(s.signalee !== null && Number(s.signalee) >= e.le)) {
      instructions.push(
        ouvrirAlerte(db, { sorte: 'a_revoir', objetType: 'seance', objetId: s.id }, maintenant),
        inscrireOrdre(db, {
          sorte: 'notification.florent', modeleCle: null, objetType: 'seance', objetId: s.id,
          prevuLe: maintenant, cleUnicite: `agenda:${s.id}:efface-${e.le}`,
        }, maintenant),
      );
      vues += 1;
    }
  }
  if (instructions.length) await db.batch(instructions);
  return vues;
};

/**
 * Retirer de l'agenda les évènements des personnes effacées (Florent, 24/12/2026).
 * Leurs séances ne sont plus là pour les désigner : c'est la trace de l'effacement
 * qui les garde (`retires.agenda`), jusqu'à ce que Google les ait retirés. Part
 * juste après l'effacement ; ce qui a échoué attend le passage planifié. Ne lève
 * pas pour un évènement ; un effacement qui échoue passe derrière les autres.
 */
export const retirerLesEffaces = async (env: Env, limite = 5): Promise<number> => {
  if (!clientsReliee(env)) return 0;
  const db = baseClients(env);
  const { results } = await db.prepare(`SELECT id, json_extract(retires, '$.agenda') AS agenda FROM effacements
    WHERE json_array_length(retires, '$.agenda') > 0 ORDER BY updated_at LIMIT ?1`).bind(limite).all<{ id: string; agenda: string }>();
  if (!results.length) return 0;
  const agenda = await ouvrirAgenda(env);
  if (!agenda) return 0;
  let retires = 0, essais = 0;
  for (const { id, agenda: liste } of results) {
    const restent: string[] = [];
    for (const evenement of JSON.parse(liste) as string[]) {
      if (essais >= limite) { restent.push(evenement); continue; }
      essais += 1;
      try { await agenda.retirer(evenement); retires += 1; } catch {
        console.error('agenda.retrait_efface');
        restent.push(evenement);
      }
    }
    await db.prepare(`UPDATE effacements SET updated_at = ?2,
        retires = CASE WHEN ?3 = '[]' THEN json_remove(retires, '$.agenda') ELSE json_set(retires, '$.agenda', json(?3)) END WHERE id = ?1`)
      .bind(id, Date.now(), JSON.stringify(restent)).run();
    if (essais >= limite) break;
  }
  return retires;
};

/** Après un effacement : l'agenda suit, après la réponse, comme pour une séance. */
export const apresEffacement = (env: Env, contexte: () => { waitUntil: (p: Promise<unknown>) => void }) => {
  const travail = retirerLesEffaces(env, 20).catch(() => { console.error('agenda.apres_effacement'); });
  try { contexte().waitUntil(travail); } catch { void travail; }
};
