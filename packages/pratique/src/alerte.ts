/**
 * Le gabarit des alertes de Florent (brief du 06/12/2026, maquette
 * `alerte.html`) : un e-mail compact, sans logo ni carte, qu'on lit sur un
 * téléphone sans l'ouvrir en grand.
 *
 * L'alerte d'avant tenait en une phrase et un lien « Ouvrir la console » vers
 * l'accueil. Celle-ci porte l'essentiel dans l'objet (tout se lit dans la
 * liste des messages, et la notification de l'iPhone le reprend), deux à
 * quatre faits, et un bouton qui ouvre l'objet concerné — la séance, le
 * questionnaire, le stage —, pas l'accueil.
 *
 * Un seul gabarit pour toutes les alertes : aucune n'a son HTML à elle. Le
 * Worker décide quoi dire (`workers/api/src/clients/notifications.ts`), ce
 * module ne fait que la mise en forme. Jamais de donnée de santé : c'est
 * l'appelant qui en répond, et la note du questionnaire le rappelle.
 */
import { COULEURS_COURRIEL as C, echapper } from './courriel.ts';

export type FaitAlerte = {
  nom: string;
  /** Une valeur ; `\n` y fait une ligne de plus. */
  valeur: string;
  /** Une étiquette devant la valeur (« À relire ») : ce qui attend un geste. */
  etiquette?: string;
};

export type Alerte = {
  /** Le type d'alerte : « Nouvelle réservation ». Il ouvre l'objet. */
  titre: string;
  /** L'objet après le titre : « Séance, mar. 15 déc. à 14 h ». */
  precision?: string;
  /** Une phrase, reprise par la notification de l'iPhone. */
  phrase: string;
  faits: FaitAlerte[];
  bouton?: { libelle: string; adresse: string };
  /** Une ligne en petit sous le bouton. */
  note?: string;
};

const POLICE = 'Helvetica, Arial, sans-serif';

/**
 * L'alerte composée : l'objet (préfixé « [Recette] » hors production), la
 * phrase (pour l'iPhone), le texte complet et le HTML.
 */
export const composerAlerte = (a: Alerte, recette = false) => {
  const objet = `${recette ? '[Recette] ' : ''}${a.titre}${a.precision ? ` : ${a.precision}` : ''}`.replace(/\s+/g, ' ').trim();
  const faits = a.faits.filter((f) => f.valeur.trim() || f.etiquette);
  const texte = [
    a.titre, '', a.phrase, '',
    ...faits.map((f) => `${f.nom} : ${[f.etiquette, f.valeur.replace(/\n/g, ', ')].filter(Boolean).join(' ')}`),
    ...(a.bouton ? ['', `${a.bouton.libelle} : ${a.bouton.adresse}`] : []),
    ...(a.note ? ['', a.note] : []),
  ].join('\n');
  const filet = `border-top:1px solid ${C.filet};`;
  const lignes = faits.map((f) => {
    const etiquette = f.etiquette
      ? `<span style="display:inline-block;background-color:#FFF1D6;color:#7A4B00;border-radius:6px;padding:1px 7px;font-size:13px;line-height:1.5">${echapper(f.etiquette)}</span> `
      : '';
    return `<tr>
<td valign="top" width="110" style="${filet}padding:9px 12px 9px 0;width:110px;font-family:${POLICE};font-size:14px;line-height:1.45;color:${C.second}">${echapper(f.nom)}</td>
<td valign="top" style="${filet}padding:9px 0;font-family:${POLICE};font-size:16px;line-height:1.45;color:${C.encre}">${etiquette}${echapper(f.valeur).replace(/\n/g, '<br>')}</td>
</tr>`;
  }).join('\n');
  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${echapper(objet)}</title>
</head>
<body style="margin:0;padding:0;background-color:#FFFFFF;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#FFFFFF">${echapper(a.phrase)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background-color:#FFFFFF">
<tr><td style="padding:20px 20px 28px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">
<tr><td style="padding:0 0 6px 0;font-family:${POLICE};font-size:13px;line-height:1.5;color:${C.second}">Luminose · console</td></tr>
<tr><td style="padding:0 0 4px 0"><h1 style="margin:0;font-family:${POLICE};font-size:22px;line-height:1.3;font-weight:bold;color:${C.encre}">${echapper(a.titre)}</h1></td></tr>
<tr><td style="padding:0 0 16px 0;font-family:${POLICE};font-size:16px;line-height:1.5;color:${C.texte}">${echapper(a.phrase)}</td></tr>
${faits.length ? `<tr><td style="padding:0 0 18px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${lignes}
</table>
</td></tr>` : ''}
${a.bouton ? `<tr><td style="padding:0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${C.encre}" style="background-color:${C.encre};border-radius:24px">
<a href="${echapper(a.bouton.adresse)}" style="display:inline-block;padding:14px 22px;font-family:${POLICE};font-size:16px;line-height:20px;font-weight:bold;color:#FFFFFF;text-decoration:none;border-radius:24px">${echapper(a.bouton.libelle)}</a>
</td></tr></table>
</td></tr>` : ''}
${a.note ? `<tr><td style="padding:16px 0 0 0;font-family:${POLICE};font-size:13px;line-height:1.5;color:${C.second}">${echapper(a.note)}</td></tr>` : ''}
</table>
</td></tr>
</table>
</body>
</html>`;
  return { objet, phrase: a.phrase, texte, html };
};
