/**
 * Écrire dans les notes d'une séance depuis un autre endroit de l'écran (retour
 * de Florent du 16/12/2026) : le résumé gardé d'un entretien préalable entre
 * sous le titre « Entretien », le questionnaire sous « Questionnaire ».
 *
 * Par un évènement de la page, et non par une écriture à l'API : les notes ont
 * leur saisie en cours et leur version (règle 7). Écrire à côté d'elles ferait
 * un conflit avec ce que Florent est en train de taper ; passer par l'éditeur
 * l'enregistre comme une frappe.
 */
export const EVENEMENT_AJOUT_NOTES = 'luminose:ajout-notes';

export type AjoutNotes = { seanceId: string; texte: string; titre?: string };

export const ajouterAuxNotes = (ajout: AjoutNotes) =>
  window.dispatchEvent(new CustomEvent<AjoutNotes>(EVENEMENT_AJOUT_NOTES, { detail: ajout }));

/** Les titres d'un texte qui entre sous un titre `##` descendent d'un niveau : ils restent dans sa section. */
export const sousUnTitre = (texte: string) => texte.replace(/^(#{1,5})(?=\s)/gm, (h) => (h.length < 3 ? '###' : `${h}#`));

const echapper = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Le texte a-t-il ce titre (niveaux 1 à 3) ? */
export const aLeTitre = (texte: string, titre: string) => new RegExp(`^#{1,3}[ \\t]*${echapper(titre)}[ \\t]*$`, 'im').test(texte);

/**
 * `ajout` à la fin de la section `titre` (jusqu'au titre suivant de niveau 1
 * ou 2) ; sans ce titre, une section neuve à la fin du texte.
 */
export const insererSousTitre = (texte: string, titre: string, ajout: string): string => {
  const a = ajout.trim();
  const m = new RegExp(`^#{1,3}[ \\t]*${echapper(titre)}[ \\t]*$`, 'im').exec(texte);
  if (!m) return `${texte.trimEnd()}${texte.trim() ? '\n\n' : ''}## ${titre}\n\n${a}\n`;
  const debut = m.index + m[0].length;
  const suite = texte.slice(debut);
  const fin = suite.search(/^#{1,2}\s/m);
  const corps = (fin < 0 ? suite : suite.slice(0, fin)).trim();
  const apres = fin < 0 ? '' : suite.slice(fin);
  return `${texte.slice(0, debut)}\n\n${corps ? `${corps}\n\n` : ''}${a}\n${apres ? `\n${apres}` : ''}`;
};
