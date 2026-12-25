/**
 * La typographie française d'un message envoyé (Florent, 20/12/2026) : les espaces
 * qui ne doivent pas se couper en fin de ligne. Les mêmes règles que le site
 * (`_plugins/typographie.rb` et `js/typographie.js` du dépôt du site).
 *
 *   « ? », « ! », « ; » : espace fine insécable avant (U+202F) ;
 *   « : »               : espace insécable avant (U+00A0) ;
 *   « … »               : espace insécable à l'intérieur des guillemets ;
 *   35 €, 20 %, 5 000   : le nombre ne se sépare ni de son unité ni de ses milliers ;
 *   11 h 00             : l'heure reste d'un bloc ;
 *   1er février         : le premier du mois ne s'écrit pas « 1 février ».
 *
 * Hors du premier du mois, seuls les espaces ordinaires déjà écrits changent : aucun
 * mot n'est ajouté ni retiré. Appliquée à l'envoi d'un e-mail (`gmail.ts`), pas aux modèles : ce qu'on
 * écrit dans Gestion reste lisible et modifiable. Pas aux SMS : une espace insécable
 * n'existe pas dans l'alphabet des SMS, elle ferait passer le message en Unicode,
 * deux fois plus court par SMS facturé.
 */
const FINE = '\u202F';
const INSECABLE = '\u00A0';

const REGLES: Array<[RegExp, string]> = [
  [/ ([?!;])/g, `${FINE}$1`],
  [/ :(?=\s|$|<)/g, `${INSECABLE}:`],
  [/« /g, `«${INSECABLE}`],
  [/ »/g, `${INSECABLE}»`],
  [/(\d) (€|%)/g, `$1${INSECABLE}$2`],
  [/(\d) h (\d)/g, '$1' + INSECABLE + 'h' + INSECABLE + '$2'],
  [/(\d) h\b/g, '$1' + INSECABLE + 'h'],
  [/(\d) (?=\d{3}\b)/g, `$1${INSECABLE}`],
  [/(^|[^\d.,])1(?=[ \u00A0](?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|janv\.|févr\.|juil\.|sept\.|oct\.|nov\.|déc\.))/g, '$11er'],
];

/** Un texte brut (objet, version texte d'un e-mail). */
export const typographier = (texte: string): string =>
  REGLES.reduce((s, [motif, remplacement]) => s.replace(motif, remplacement), texte);

const JETONS = /(<!--[\s\S]*?-->|<[^>]*>)/;
const A_L_ABRI = /^<(script|style|pre|code|textarea)\b/i;

/** Un HTML : le texte entre les balises seulement, ni les attributs, ni <style>. */
export const typographierHtml = (html: string): string => {
  let abri: string | null = null;
  return html.split(JETONS).map((morceau) => {
    if (morceau.startsWith('<')) {
      const ouvre = abri === null ? A_L_ABRI.exec(morceau) : null;
      if (ouvre) abri = ouvre[1]!.toLowerCase();
      else if (abri && new RegExp(`^</${abri}\\s*>`, 'i').test(morceau)) abri = null;
      return morceau;
    }
    return abri ? morceau : typographier(morceau);
  }).join('');
};
