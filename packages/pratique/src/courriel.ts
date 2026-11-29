/**
 * La mise en page des e-mails qui partent seuls (Réglages › Pratique ›
 * Messages ; demande de Florent du 29/11/2026 : « une vraie mise en page aux
 * couleurs de Luminose, pas du texte brut »).
 *
 * Un seul gabarit pour tous les messages : Florent n'écrit que le texte, la
 * maison l'habille. Il vit ici, et non dans le Worker, parce que deux endroits
 * le composent et ne doivent jamais diverger : la remise à Make (le vrai
 * message, `workers/api/src/clients/ordres.ts`) et l'aperçu de la console (le
 * même HTML, avec des valeurs d'exemple). Un aperçu qui ne serait pas le
 * message mentirait.
 *
 * Contraintes d'un e-mail, qui ne sont pas celles d'une page : des tableaux et
 * des styles en ligne (Outlook ignore le reste), aucune police téléchargée
 * (Gmail les retire ; les piles de repli suffisent), une image hébergée sur le
 * site, et une largeur de 560 px qui se resserre seule sur un téléphone.
 */

/** Les couleurs du site (luminose.fr, `_sass`) : le violet du logo, ses fonds. */
const C = {
  page: '#F4EFF9',
  carte: '#FFFFFF',
  filet: '#E8DEF6',
  texte: '#231A2E',
  second: '#6B6180',
  marque: '#613F7F',
} as const;

const POLICE = "Figtree, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const POLICE_TITRE = "Fraunces, Georgia, 'Times New Roman', serif";
const LOGO = 'https://www.luminose.fr/images/luminose-logo-hz@2x.png';
const SITE = 'https://www.luminose.fr';

const echapper = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const remplir = (gabarit: string, valeurs: Record<string, string>) =>
  gabarit.replace(/\{\{(\w+)\}\}/g, (tel, nom: string) => (nom in valeurs ? valeurs[nom] : tel));

/**
 * Une adresse dans le texte devient un lien. Le lien du questionnaire arrive
 * par un champ, au milieu d'une phrase : sans cela, certains clients le
 * laisseraient inerte. La ponctuation finale reste hors du lien.
 */
const lier = (html: string) =>
  html.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)»]/g, (url) =>
    `<a href="${url}" style="color:${C.marque};text-decoration:underline;word-break:break-all">${url}</a>`);

/** Les paragraphes : un par bloc séparé d'une ligne vide, comme Florent les écrit. */
const paragraphes = (corps: string) => corps.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

/**
 * Le message composé AU DÉPART, depuis le modèle et les valeurs du moment.
 * Toute valeur insérée est échappée dans le HTML ; le texte brut, lui, part
 * tel quel (c'est la version que lisent les clients sans HTML). Un champ
 * inconnu reste visible (`{{nom}}`) plutôt que de disparaître en silence.
 */
export const composerCourriel = (modele: { objet: string | null; corps: string }, valeurs: Record<string, string>) => {
  const echappees = Object.fromEntries(Object.entries(valeurs).map(([k, v]) => [k, echapper(v)]));
  const objet = remplir(modele.objet ?? '', valeurs).trim();
  const blocs = paragraphes(modele.corps).map((p) => lier(remplir(echapper(p), echappees).replace(/\n/g, '<br>')));
  // L'aperçu de la boîte de réception : la première phrase, pas le texte de remplacement du logo.
  const entree = remplir(paragraphes(modele.corps)[0] ?? '', valeurs).replace(/\s+/g, ' ').slice(0, 140);
  return { objet, texte: remplir(modele.corps, valeurs), html: habiller(objet, entree, blocs) };
};

const habiller = (objet: string, entree: string, blocs: string[]) => {
  const p = `margin:0 0 16px 0;font-family:${POLICE};font-size:16px;line-height:1.6;color:${C.texte}`;
  const corps = blocs.map((b) => `<p style="${p}">${b}</p>`).join('\n');
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${echapper(objet)}</title>
</head>
<body style="margin:0;padding:0;background-color:${C.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page}">${echapper(entree)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${C.page}">
<tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
<tr><td align="center" style="padding:0 0 24px 0">
<a href="${SITE}" style="text-decoration:none"><img src="${LOGO}" width="180" height="60" alt="Luminose" style="display:block;border:0;width:180px;height:60px;font-family:${POLICE_TITRE};font-size:24px;color:${C.marque}"></a>
</td></tr>
<tr><td style="background-color:${C.carte};border:1px solid ${C.filet};border-top:4px solid ${C.marque};border-radius:12px;padding:32px 32px 16px 32px">
${corps}
</td></tr>
<tr><td align="center" style="padding:24px 16px 0 16px;font-family:${POLICE};font-size:13px;line-height:1.6;color:${C.second}">
<span style="font-family:${POLICE_TITRE};font-size:15px;color:${C.marque}">Florent Jaouali</span><br>
Psychopraticien transpersonnel · Luminose<br>
<a href="${SITE}" style="color:${C.second};text-decoration:underline">luminose.fr</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
};
