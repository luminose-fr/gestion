/**
 * Les SMS (SPEC §14.6.3) : le numéro au format international, le texte composé
 * au départ, et ce qu'il coûte en SMS.
 *
 * Un SMS se facture par segment. L'alphabet GSM 7 bits tient 160 caractères en
 * un SMS (153 par segment au-delà) ; un seul caractère hors de cet alphabet
 * — un « ê », un « ô », un « œ », une apostrophe courbe — fait passer tout le
 * message en Unicode : 70 caractères en un SMS, 67 par segment. C'est la
 * surprise la plus chère d'un modèle de SMS, d'où le compte exposé ici, pour
 * l'écran qui les éditera.
 */

import { retirerLignesVides } from './courriel.ts';

/**
 * L'alphabet GSM 03.38 de base, et son extension (comptée double : elle passe
 * par un caractère d'échappement).
 */
const GSM_BASE = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
);
const GSM_EXTENSION = new Set('^{}\\[~]|€\f');

/** Combien de SMS facturés pour ce texte, et dans quel alphabet il part. */
export const segmentsSms = (texte: string): { caracteres: number; segments: number; unicode: boolean } => {
  const signes = [...texte];
  const unicode = signes.some((c) => !GSM_BASE.has(c) && !GSM_EXTENSION.has(c));
  const caracteres = unicode ? signes.length : signes.reduce((n, c) => n + (GSM_EXTENSION.has(c) ? 2 : 1), 0);
  const [seul, parSegment] = unicode ? [70, 67] : [160, 153];
  const segments = caracteres === 0 ? 0 : caracteres <= seul ? 1 : Math.ceil(caracteres / parSegment);
  return { caracteres, segments, unicode };
};

/**
 * Les signes d'un texte qui le font passer en Unicode (« ê », « ’ », « — »…),
 * sans doublon, dans l'ordre où ils apparaissent : c'est ce que l'écran nomme
 * pour que Florent sache quoi remplacer, s'il le veut.
 */
export const signesHorsSms = (texte: string): string[] =>
  [...new Set([...texte].filter((c) => !GSM_BASE.has(c) && !GSM_EXTENSION.has(c)))];

/**
 * Un numéro saisi par une personne → `+33612345678`, ou `null`.
 *
 * Un numéro qui commence par un zéro est lu comme français : c'est le cas de
 * presque tous les numéros que reçoit Luminose, et le deviner autrement serait
 * écrire à un inconnu. Tout le reste doit déjà porter son indicatif. Un numéro
 * français a dix chiffres, neuf après +33 : ni plus, ni moins (24/12/2026).
 */
export const telephoneInternational = (saisi: string | null | undefined): string | null => {
  if (!saisi) return null;
  let n = saisi.replace(/[\s.()\-]/g, '');
  if (n.startsWith('00')) n = `+${n.slice(2)}`;
  else if (/^0[1-9]\d{8}$/.test(n)) n = `+33${n.slice(1)}`;
  // « +33 0 6 … » : le zéro national laissé après l'indicatif.
  n = n.replace(/^\+330/, '+33');
  if (n.startsWith('+33')) return /^\+33[1-9]\d{8}$/.test(n) ? n : null;
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : null;
};

/**
 * Le texte d'un SMS, composé AU DÉPART depuis le modèle et les valeurs du
 * moment. Un champ inconnu reste visible (`{{nom}}`), comme dans un e-mail ; un
 * champ vide ne laisse ni double espace ni ligne blanche.
 *
 * La règle des valeurs vides vaut ici aussi — la ligne d'un champ vide
 * disparaît —, sauf si elle emportait tout : un SMS tient souvent en une
 * ligne, et un champ vide ne doit pas le faire disparaître. La fin commune
 * (`MiseEnPage.finSms`) s'ajoute à la suite.
 */
export const composerSms = (corps: string, valeurs: Record<string, string>, fin = ''): string =>
  [retirerLignesVides(corps, valeurs).trim() || corps, fin.trim()].filter(Boolean).join(' ')
    .replace(/\{\{(\w+)\}\}/g, (tel, nom: string) => (nom in valeurs ? valeurs[nom] : tel))
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ ([,.])/g, '$1')
    .trim();
