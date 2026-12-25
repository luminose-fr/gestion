/**
 * Les stages du site (SPEC §14.6.9, v3.19) : la console écrit elle-même les
 * fichiers `_evenements/<adresse>.html` du dépôt du site, au format que l'ancien scénario
 * écrivait chaque nuit depuis Notion — l'en-tête que lit
 * `_includes/contenu-evenement.html`, puis l'inclusion.
 *
 * Le passage compose le fichier de chaque stage publié et à venir, le compare
 * à l'empreinte du dernier écrit, et n'écrit que ce qui a changé, deux stages
 * au plus. Un stage à venir dépublié ou supprimé dans la console — ou dont
 * l'adresse a changé — voit son fichier retiré du site (retours de Florent,
 * 10/12/2026 : « dépublié veut dire non publié »), dans le même budget. Sans branche (`SITE_BRANCHE`), ou hors production, rien n'est
 * écrit. Un refus de GitHub ouvre `site_echec` sur le stage.
 */
import { conditionsASaisirSql } from './evenements';
import type { Env } from '../env';
import { isoDeParis } from '@luminose/pratique';
import { baseClients } from './base';
import { ouvrirAlerte } from './alertes';
import { placesOccupees } from './decisions';
import { ecrireDansLeDepot, retirerDuDepot } from '../github';

export const DEPOT_DU_SITE = 'luminose-fr/luminose-fr.github.io';
/** Combien de stages un passage écrit au plus : deux appels à GitHub chacun. */
const STAGES_PAR_PASSAGE = 2;

export type EtatDuSite = 'pret' | 'sans_branche' | 'sans_jeton' | 'hors_production';

/** Ce qui manque pour écrire, dit à l'écran Stages. */
export const etatDuSite = (env: Env): EtatDuSite =>
  env.ENVIRONNEMENT !== 'production' ? 'hors_production'
    : !env.SITE_BRANCHE?.trim() ? 'sans_branche'
      : !env.GITHUB_TOKEN ? 'sans_jeton' : 'pret';

export type StagePourLeSite = {
  id: string; nom: string; type: string | null; debut: number; fin: number | null; ville: string | null;
  places_totales: number | null; places_occupees: number; url_inscription: string | null;
  meta_description: string | null; html_permalink: string | null; html_programme: string | null; html_prix: string | null;
  html_lieu_adresse: string | null; html_lieu_instructions: string | null;
  /** Lot 3 du 13/12/2026 : ce que le site lit déjà et que le fichier ne portait pas. */
  questionnaire_requis: number | null; html_conditions: string | null; jours: string | null;
};

/** L'instant au format des fichiers d'avant : `2027-01-30T09:30:00.000+01:00`. */
const dateDuSite = (t: number) => isoDeParis(t).replace(/([+-]\d\d:\d\d)$/, '.000$1');

/** Un bloc HTML de l'en-tête : une ligne vide sous `|` s'il est vide, sinon chaque ligne décalée de quatre espaces. */
const bloc = (html: string | null) => `|\n${(html ?? '').split(/\r?\n/).map((l) => `    ${l}`.trimEnd() || '    ').join('\n')}`;

/** Une valeur sur une ligne : les retours à la ligne deviennent des espaces. */
const ligne = (v: string | number | null) => String(v ?? '').replace(/\s*\r?\n\s*/g, ' ');

/** Entre guillemets, échappée comme YAML le veut. */
const citee = (v: string | null) => `"${ligne(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * Les jours d'un stage de plusieurs jours, dans l'ordre (0005) : rien pour un
 * stage d'un jour, ni pour un JSON illisible — `date` et `date_fin` suffisent alors.
 */
const joursDuStage = (jours: string | null): { debut: number; fin: number }[] => {
  try {
    const l = JSON.parse(jours ?? 'null');
    if (!Array.isArray(l)) return [];
    const propres = l.filter((j) => Number.isFinite(j?.debut) && Number.isFinite(j?.fin))
      .map((j) => ({ debut: Number(j.debut), fin: Number(j.fin) })).sort((a, b) => a.debut - b.debut);
    return propres.length > 1 ? propres : [];
  } catch { return []; }
};

/** L'adresse du fichier : celle de la page, ou le nom et la date du stage. */
export const cheminDuStage = (e: Pick<StagePourLeSite, 'html_permalink' | 'nom' | 'debut'>) => {
  const propre = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const adresse = propre(e.html_permalink?.replace(/\.html$/, '').split('/').pop() ?? '')
    || `${propre(e.nom)}-${isoDeParis(e.debut).slice(0, 10)}`;
  return `_evenements/${adresse}.html`;
};

/**
 * Le fichier d'un stage, au format d'avant. Pur.
 *
 * Lot 3 du 13/12/2026, sous les noms que le site lit déjà : `questionnaire_sante`
 * (`_includes/reservation/stage-sante.html`, `_plugins/page_drop.rb`), toujours
 * écrit — absent, le site devinait par la catégorie ; `html_conditions`
 * (`respiration-holotropique/inscription-etape-2.html`), seulement s'il est écrit —
 * sans lui, un stage payant n'ouvre pas son inscription ; `jours`, seulement pour un stage de plusieurs
 * jours, une liste de `debut` / `fin` au format de `date`. Le site ne lit pas
 * encore `jours` : c'est au brief du site.
 */
export const composerFichierDuStage = (e: StagePourLeSite): string => {
  const total = Number(e.places_totales ?? 0);
  const jours = joursDuStage(e.jours);
  return [
    '---',
    'layout: colonne',
    `title: ${ligne(e.nom)}`,
    'section: evenements',
    `category: ${ligne(e.type)}`,
    `description: ${citee(e.meta_description)}`,
    `date: ${dateDuSite(e.debut)}`,
    `date_fin: ${e.fin ? dateDuSite(e.fin) : ''}`,
    ...(jours.length ? ['jours:', ...jours.flatMap((j) => [`  - debut: ${dateDuSite(j.debut)}`, `    fin: ${dateDuSite(j.fin)}`])] : []),
    `nombre_places_total: ${total}`,
    `nombre_places_libres: ${Math.max(0, total - Number(e.places_occupees))}`,
    `ville: ${ligne(e.ville)}`,
    `url_inscription: ${ligne(e.url_inscription)}`,
    `html_lieu_adresse: ${bloc(e.html_lieu_adresse)}`,
    `html_lieu_instructions: ${bloc(e.html_lieu_instructions)}`,
    `html_programme: ${bloc(e.html_programme)}`,
    `html_prix: ${bloc(e.html_prix)}`,
    ...(e.html_conditions?.trim() ? [`html_conditions: ${bloc(e.html_conditions)}`] : []),
    `questionnaire_sante: ${Number(e.questionnaire_requis) === 1}`,
    // Le nom que le site donne à l'identifiant du stage, depuis Notion : l'inscription le lit.
    `notion_page_id: ${e.id}`,
    '---',
    '{% include contenu-evenement.html %}',
    '',
  ].join('\n');
};

const empreinte = async (t: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((o) => o.toString(16).padStart(2, '0')).join('');

/**
 * L'essai à blanc (C4, lot 3 du 13/12/2026) : le fichier qu'un stage produirait,
 * sans rien écrire ni appeler GitHub — donc dans tous les environnements. Dit aussi
 * s'il serait écrit au prochain passage (publié, à venir, différent du dernier écrit).
 * Une requête.
 */
export const essaiDuFichier = async (db: D1Database, id: string, maintenant: number) => {
  const e = await db.prepare(`
    SELECT e.id, e.nom, e.type, e.debut, e.fin, e.ville, e.places_totales, e.url_inscription, e.meta_description,
      e.html_permalink, e.html_programme, e.html_prix, e.html_lieu_adresse, e.html_lieu_instructions,
      e.questionnaire_requis, e.html_conditions, e.jours, e.publie, e.site_empreinte, e.site_chemin,
      ${conditionsASaisirSql('e')} AS conditions_a_saisir,
      ${placesOccupees('e', '?2')} AS places_occupees
    FROM evenements e WHERE e.id = ?1 AND e.deleted_at IS NULL`).bind(id, maintenant)
    .first<StagePourLeSite & { publie: number; site_empreinte: string | null; site_chemin: string | null; conditions_a_saisir: number }>();
  if (!e) return null;
  const fichier = composerFichierDuStage(e);
  const chemin = cheminDuStage(e);
  const aVenir = Number(e.fin ?? e.debut) >= maintenant;
  return {
    chemin, fichier,
    publie: Number(e.publie) === 1, aVenir, conditionsASaisir: Number(e.conditions_a_saisir) === 1,
    dejaEcrit: e.site_empreinte === await empreinte(fichier) && (e.site_chemin ?? chemin) === chemin,
  };
};

export type BilanSite = { ecrits: number; echecs: number; retires?: number; attente?: EtatDuSite };

/**
 * Écrire sur le site les stages qui ont changé, et en retirer ceux qui ne
 * sont plus publiés. Requêtes : une lecture groupée (les stages publiés à
 * venir, cinquante au plus ; ceux à retirer, dix au plus), puis une écriture
 * par stage traité. Appels : deux à GitHub par stage (quatre si son adresse
 * a changé), deux stages au plus.
 */
export const ecrireLesStages = async (env: Env, maintenant: number): Promise<BilanSite> => {
  const etat = etatDuSite(env);
  if (etat !== 'pret') return { ecrits: 0, echecs: 0, attente: etat };
  const db = baseClients(env);
  const [lus, aRetirer] = await db.batch([
    db.prepare(`
      SELECT e.id, e.nom, e.type, e.debut, e.fin, e.ville, e.places_totales, e.url_inscription, e.meta_description,
        e.html_permalink, e.html_programme, e.html_prix, e.html_lieu_adresse, e.html_lieu_instructions, e.site_empreinte, e.site_chemin,
        e.questionnaire_requis, e.html_conditions, e.jours,
        ${placesOccupees('e', '?1')} AS places_occupees
      FROM evenements e
      WHERE e.publie = 1 AND e.deleted_at IS NULL AND COALESCE(e.fin, e.debut) >= ?1
        -- Sans ses conditions, un stage payant ne va pas sur le site ; déjà écrit, il continue de suivre ses places.
        AND NOT (e.site_chemin IS NULL AND ${conditionsASaisirSql('e')})
      ORDER BY e.debut, e.id LIMIT 50`).bind(maintenant),
    // Dépublié ou supprimé, encore à venir, et pas encore retiré. Un stage passé reste :
    // le site garde ses stages d'avant.
    db.prepare(`
      SELECT e.id, e.nom, e.debut, e.html_permalink, e.site_chemin FROM evenements e
      WHERE (e.publie = 0 OR e.deleted_at IS NOT NULL) AND COALESCE(e.fin, e.debut) >= ?1 AND e.site_retire_le IS NULL
      ORDER BY e.debut, e.id LIMIT 10`).bind(maintenant),
  ]);

  const bilan: BilanSite = { ecrits: 0, echecs: 0 };
  let retires = 0;
  const depot = env.SITE_DEPOT?.trim() || DEPOT_DU_SITE;
  const branche = env.SITE_BRANCHE!.trim();
  const fait = () => bilan.ecrits + bilan.echecs + retires >= STAGES_PAR_PASSAGE;

  for (const e of (aRetirer.results ?? []) as (Pick<StagePourLeSite, 'id' | 'nom' | 'debut' | 'html_permalink'> & { site_chemin: string | null })[]) {
    if (fait()) break;
    const r = await retirerDuDepot(env, depot, branche, e.site_chemin ?? cheminDuStage(e), `Stage retiré : ${ligne(e.nom)} (console)`);
    if (r.issue === 'retire' || r.issue === 'absent') {
      await db.prepare('UPDATE evenements SET site_empreinte = NULL, site_chemin = NULL, site_retire_le = ?2 WHERE id = ?1').bind(e.id, maintenant).run();
      retires += 1;
    } else {
      if (r.issue === 'refus') await ouvrirAlerte(db, { sorte: 'site_echec', objetType: 'evenement', objetId: e.id }, maintenant).run();
      bilan.echecs += 1;
    }
  }

  for (const e of (lus.results ?? []) as (StagePourLeSite & { site_empreinte: string | null; site_chemin: string | null })[]) {
    if (fait()) break;
    const fichier = composerFichierDuStage(e);
    const marque = await empreinte(fichier);
    const chemin = cheminDuStage(e);
    if (marque === e.site_empreinte && (e.site_chemin ?? chemin) === chemin) continue;
    const r = await ecrireDansLeDepot(env, depot, branche, chemin, fichier, `Stage : ${ligne(e.nom)} (console)`);
    if (r.issue === 'ecrit' || r.issue === 'inchange') {
      // L'adresse a changé : l'ancien fichier part, sans quoi le stage paraîtrait deux fois.
      const ancien = e.site_chemin && e.site_chemin !== chemin
        ? await retirerDuDepot(env, depot, branche, e.site_chemin, `Stage déplacé : ${ligne(e.nom)} (console)`)
        : null;
      const garderAncien = ancien && ancien.issue !== 'retire' && ancien.issue !== 'absent';
      await db.prepare(`UPDATE evenements SET site_empreinte = ?2, site_ecrit_le = ?3, site_chemin = ?4, site_retire_le = NULL WHERE id = ?1`)
        .bind(e.id, garderAncien ? null : marque, maintenant, garderAncien ? e.site_chemin : chemin).run();
      bilan.ecrits += 1;
    } else {
      // Une panne se reprend au passage suivant ; un refus aussi, mais Florent en est averti.
      if (r.issue === 'refus') await ouvrirAlerte(db, { sorte: 'site_echec', objetType: 'evenement', objetId: e.id }, maintenant).run();
      bilan.echecs += 1;
    }
  }
  return retires ? { ...bilan, retires } : bilan;
};
