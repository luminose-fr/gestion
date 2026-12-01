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

/** Les couleurs fixes du gabarit ; l'accent, lui, se règle (`MiseEnPage.couleur`). */
const C = {
  page: '#F4EFF9',
  carte: '#FFFFFF',
  filet: '#E8DEF6',
  texte: '#231A2E',
  second: '#6B6180',
} as const;

/**
 * Ce que Florent règle de la mise en page (Réglages › Pratique › Messages ›
 * Mise en page, demande du 30/11/2026 : « il faut un moyen de la consulter et
 * de la modifier »). Des champs, pas du HTML : la structure d'un e-mail
 * (tableaux, styles en ligne) est fragile, et une balise oubliée casserait tous
 * les messages à la fois.
 */
export type MiseEnPage = {
  /** Le violet du logo par défaut : liseré de la carte, liens, nom signé. */
  couleur: string;
  signatureNom: string;
  signatureTitre: string;
  /** Une ligne de plus sous la signature (adresse, téléphone) ; vide : rien. */
  mention: string;
  lienTexte: string;
  lienAdresse: string;
  /**
   * Ajoutée à la fin de chaque SMS (lot 07, 01/12/2026) : un SMS envoyé au nom
   * de « Luminose » ne permet pas de répondre, il faut y laisser un numéro.
   * Vide : rien n'est ajouté.
   */
  finSms: string;
  /** Le champ « Mon téléphone » des textes. */
  telephone: string;
  /**
   * Saisies une fois, ici, et jamais dans un texte : le champ « Coordonnées
   * bancaires » les reprend partout où il est posé.
   */
  coordonneesBancaires: string;
};

export const MISE_EN_PAGE_DEFAUT: MiseEnPage = {
  couleur: '#613F7F',
  signatureNom: 'Florent Jaouali',
  signatureTitre: 'Psychopraticien transpersonnel · Luminose',
  mention: '',
  lienTexte: 'luminose.fr',
  lienAdresse: 'https://www.luminose.fr',
  finSms: '',
  telephone: '',
  coordonneesBancaires: '',
};

/**
 * Les couleurs d'accent proposées (maquette ReglagesMiseEnPage) : assez
 * sombres pour un lien sur fond blanc. Elles vivent ici, avec le gabarit
 * qu'elles colorent, et non dans la console : ce sont des couleurs d'e-mail,
 * pas des couleurs d'interface.
 */
export const COULEURS_ACCENT = [
  { nom: 'Violet Luminose', valeur: '#613F7F' },
  { nom: 'Prune', valeur: '#7A3A62' },
  { nom: 'Sauge', valeur: '#4F6B57' },
  { nom: 'Ardoise', valeur: '#3E4C6B' },
  { nom: 'Terre', valeur: '#8A5A3C' },
] as const;

const COULEUR = /^#[0-9A-Fa-f]{6}$/;
const ADRESSE = /^https:\/\/[^\s"'<>]+$/;

/**
 * La mise en page rangée (du JSON, versionné avec les modèles), relue sans
 * confiance : un champ absent ou invalide reprend sa valeur par défaut. Un
 * e-mail doit partir même si le réglage a été abîmé.
 */
export const lireMiseEnPage = (json: string | null | undefined): MiseEnPage => {
  let brut: Record<string, unknown> = {};
  try { brut = json ? JSON.parse(json) : {}; } catch { brut = {}; }
  const texte = (k: keyof MiseEnPage, max: number) =>
    typeof brut[k] === 'string' && (brut[k] as string).length <= max ? (brut[k] as string).trim() : MISE_EN_PAGE_DEFAUT[k];
  const couleur = texte('couleur', 7);
  const lienAdresse = texte('lienAdresse', 300);
  return {
    couleur: COULEUR.test(couleur) ? couleur : MISE_EN_PAGE_DEFAUT.couleur,
    signatureNom: texte('signatureNom', 120),
    signatureTitre: texte('signatureTitre', 200),
    mention: texte('mention', 300),
    lienTexte: texte('lienTexte', 120),
    lienAdresse: lienAdresse === '' || ADRESSE.test(lienAdresse) ? lienAdresse : MISE_EN_PAGE_DEFAUT.lienAdresse,
    finSms: texte('finSms', 120),
    telephone: texte('telephone', 40),
    coordonneesBancaires: texte('coordonneesBancaires', 300),
  };
};

const POLICE = "Figtree, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const POLICE_TITRE = "Fraunces, Georgia, 'Times New Roman', serif";
const LOGO = 'https://www.luminose.fr/images/luminose-logo-hz@2x.png';

const echapper = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const remplir = (gabarit: string, valeurs: Record<string, string>) =>
  gabarit.replace(/\{\{(\w+)\}\}/g, (tel, nom: string) => (nom in valeurs ? valeurs[nom] : tel));

/**
 * La règle des valeurs vides (lot 07) : une ligne qui porte un champ connu et
 * vide disparaît tout entière — « Par virement : {{coordonnees_bancaires}} »
 * sans coordonnées, « {{reglement_sur_place}} » pour une séance à distance.
 * C'est ce qui évite d'écrire un texte de plus pour retirer une phrase. Un
 * champ inconnu, lui, reste visible : il signale une faute de frappe.
 */
export const retirerLignesVides = (gabarit: string, valeurs: Record<string, string>) =>
  gabarit.split('\n')
    .filter((l) => ![...l.matchAll(/\{\{(\w+)\}\}/g)].some(([, nom]) => nom in valeurs && !valeurs[nom].trim()))
    .join('\n');

/**
 * Une adresse dans le texte devient un lien. Le lien du questionnaire arrive
 * par un champ, au milieu d'une phrase : sans cela, certains clients le
 * laisseraient inerte. La ponctuation finale reste hors du lien.
 */
const lier = (html: string, couleur: string) =>
  html.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)»]/g, (url) =>
    `<a href="${url}" style="color:${couleur};text-decoration:underline;word-break:break-all">${url}</a>`);

/** Les paragraphes : un par bloc séparé d'une ligne vide, comme Florent les écrit. */
const paragraphes = (corps: string) => corps.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

/**
 * Le message composé AU DÉPART, depuis le modèle et les valeurs du moment.
 * Toute valeur insérée est échappée dans le HTML ; le texte brut, lui, part
 * tel quel (c'est la version que lisent les clients sans HTML). Un champ
 * inconnu reste visible (`{{nom}}`) plutôt que de disparaître en silence.
 */
export const composerCourriel = (
  modele: { objet: string | null; corps: string }, valeurs: Record<string, string>, miseEnPage: MiseEnPage = MISE_EN_PAGE_DEFAUT,
) => {
  const m = lireMiseEnPage(JSON.stringify(miseEnPage));
  // Ce que la mise en page sait, tout message peut l'insérer.
  valeurs = { coordonnees_bancaires: m.coordonneesBancaires, mon_telephone: m.telephone, ...valeurs };
  modele = { objet: modele.objet, corps: retirerLignesVides(modele.corps, valeurs) };
  const echappees = Object.fromEntries(Object.entries(valeurs).map(([k, v]) => [k, echapper(v)]));
  const objet = remplir(modele.objet ?? '', valeurs).trim();
  const blocs = paragraphes(modele.corps).map((p) => lier(remplir(echapper(p), echappees).replace(/\n/g, '<br>'), m.couleur));
  // L'aperçu de la boîte de réception : la première phrase, pas le texte de remplacement du logo.
  const entree = remplir(paragraphes(modele.corps)[0] ?? '', valeurs).replace(/\s+/g, ' ').slice(0, 140);
  return { objet, texte: remplir(modele.corps, valeurs), html: habiller(objet, entree, blocs, m) };
};

const habiller = (objet: string, entree: string, blocs: string[], m: MiseEnPage) => {
  const site = m.lienAdresse || MISE_EN_PAGE_DEFAUT.lienAdresse;
  const pied = [
    m.signatureNom && `<span style="font-family:${POLICE_TITRE};font-size:15px;color:${m.couleur}">${echapper(m.signatureNom)}</span>`,
    m.signatureTitre && echapper(m.signatureTitre),
    m.mention && echapper(m.mention),
    m.lienTexte && m.lienAdresse && `<a href="${echapper(m.lienAdresse)}" style="color:${C.second};text-decoration:underline">${echapper(m.lienTexte)}</a>`,
  ].filter(Boolean).join('<br>\n');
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
<a href="${echapper(site)}" style="text-decoration:none"><img src="${LOGO}" width="180" height="60" alt="Luminose" style="display:block;border:0;width:180px;height:60px;font-family:${POLICE_TITRE};font-size:24px;color:${m.couleur}"></a>
</td></tr>
<tr><td style="background-color:${C.carte};border:1px solid ${C.filet};border-top:4px solid ${m.couleur};border-radius:12px;padding:32px 32px 16px 32px">
${corps}
</td></tr>
<tr><td align="center" style="padding:24px 16px 0 16px;font-family:${POLICE};font-size:13px;line-height:1.6;color:${C.second}">
${pied}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
};
