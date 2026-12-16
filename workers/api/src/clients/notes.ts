/**
 * Les notes d'une séance tiennent en UN texte Markdown (retour de Florent du
 * 27/11/2026, qui remplace la trame en six champs du §15.4) : un seul champ,
 * pré-rempli de quelques titres qu'il garde ou efface, comme le modèle de page
 * qu'il utilisait dans Notion.
 *
 * Deux champs courts restent à part, au-dessus du texte (retour du 16/12/2026) :
 * la « Demande initiale » (colonne `demande`) et l'« Intention de la séance »
 * (colonne `objectif`) — les propriétés Demande et Objectif des pages de Notion,
 * renommées pour l'usage qu'il en a. Le texte vit dans la colonne `seance`, et
 * toute écriture vide les trois autres colonnes de l'ancienne trame. Une note
 * écrite avant ce changement n'est pas perdue : ses colonnes se lisent en un
 * seul texte, chacune sous son titre, et ses titres « Demande » et « Objectif »
 * (l'import et l'écran les y avaient versés) reviennent dans leur champ ; la
 * prochaine écriture l'enregistre ainsi.
 *
 * Aucune dépendance, aucun nom de table : l'outil d'import s'en sert aussi.
 */

/** Les colonnes de l'ancienne trame versées dans le texte, dans leur ordre, et leur titre. `seance` porte le texte entier. */
export const COLONNES_TRAME = [
  ['seance', 'Séance'],
  ['travail_personnel', 'Travail personnel'],
  ['idees_suite', 'Idées pour la suite'],
  ['reponse_sms', 'Réponse SMS'],
] as const;

export type ColonnesTrame = Partial<Record<(typeof COLONNES_TRAME)[number][0], string | null | undefined>>;

/**
 * Les colonnes d'une note, en un seul texte. Le corps (`seance`) n'a pas de
 * titre s'il ouvre le texte ou s'il commence par un titre à lui ; les autres
 * colonnes non vides passent chacune sous le sien. Rien de non vide : `null`.
 */
export const texteDesNotes = (c: ColonnesTrame): string | null => {
  const parties: string[] = [];
  for (const [colonne, titre] of COLONNES_TRAME) {
    const v = c[colonne]?.trim();
    if (!v) continue;
    const sansTitre = colonne === 'seance' && (parties.length === 0 || v.startsWith('#'));
    parties.push(sansTitre ? v : `## ${titre}\n\n${v}`);
  }
  return parties.length ? parties.join('\n\n') : null;
};

/** Une section d'un texte, du titre (niveaux 1 à 3) jusqu'au titre suivant de ces niveaux. */
const SECTION = (titre: string) => new RegExp(`^#{1,3}[ \\t]*${titre}[ \\t]*\\n([\\s\\S]*?)(?=^#{1,3}[ \\t]|(?![\\s\\S]))`, 'im');

/**
 * Les anciens titres « Demande » et « Objectif » sortis du texte : ce qu'ils
 * portaient revient dans les deux champs, le texte garde le reste.
 */
export const separerLesChamps = (texte: string): { texte: string | null; demande: string | null; intention: string | null } => {
  let reste = texte;
  const prendre = (titre: string) => {
    const m = SECTION(titre).exec(reste);
    if (!m) return null;
    reste = reste.slice(0, m.index) + reste.slice(m.index + m[0].length);
    return m[1].trim() || null;
  };
  const demande = prendre('Demande');
  const intention = prendre('Objectif');
  reste = reste.trim();
  return { texte: reste || null, demande, intention };
};

/** Une réponse du questionnaire de santé, telle que la page l'a affichée. */
export type QuestionRepondue = { libelle: string; reponse: string };

/** Le questionnaire en Markdown : chaque question en gras, sa réponse dessous. */
export const questionnaireEnTexte = (questions: QuestionRepondue[], informations = ''): string => [
  ...questions.map((q) => `**${q.libelle.trim()}**\n${q.reponse.trim() || '—'}`),
  ...(informations.trim() ? [`**Informations complémentaires**\n${informations.trim()}`] : []),
].join('\n\n');

/** Le titre sous lequel le résumé d'un entretien préalable entre dans les notes. */
export const TITRE_ENTRETIEN = 'Entretien';

/**
 * Le modèle d'une note neuve (retours du 16/12/2026). Une séance : Séance,
 * Travail personnel, Idées pour la suite. Un entretien préalable (une
 * rencontre) : Questionnaire, avec les réponses que la personne a données en
 * réservant, puis Entretien, où vient le résumé de l'enregistrement. Rien n'est
 * enregistré tant que Florent n'a rien tapé.
 */
export const modeleDesNotes = (nature: string | null, questionnaire: string | null): string =>
  nature === 'rencontre'
    ? `## Questionnaire\n\n${questionnaire ? `${questionnaire}\n\n` : '\n'}## ${TITRE_ENTRETIEN}\n\n`
    : '## Séance\n\n\n## Travail personnel\n\n\n## Idées pour la suite\n\n';
