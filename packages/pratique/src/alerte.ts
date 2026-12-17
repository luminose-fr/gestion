/**
 * Le gabarit des alertes de Florent (brief du 06/12/2026, maquette
 * `alerte.html`) : un e-mail compact, qu'on lit sur un téléphone sans l'ouvrir
 * en grand. Habillé le 16/12/2026 (« un peu moches », rendu validé par Florent
 * sur captures) : le logo et le fond mauve des e-mails aux personnes, une carte
 * dont la couleur dit le genre d'alerte (`ton`), les faits dans un encadré, un
 * bouton pleine largeur.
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

/** La couleur de l'alerte : la marque (une nouvelle), un succès, ce qui attend un regard, ce qui a échoué. */
export type TonAlerte = 'marque' | 'succes' | 'alerte' | 'erreur';

export type Alerte = {
  /** Défaut : la marque. */
  ton?: TonAlerte;
  /** Le type d'alerte : « Nouvelle réservation ». Il ouvre l'objet. */
  titre: string;
  /** L'objet après le titre : « Séance, mar. 15 déc. à 14 h 00 ». */
  precision?: string;
  /** Une phrase, reprise par la notification de l'iPhone. */
  phrase: string;
  faits: FaitAlerte[];
  bouton?: { libelle: string; adresse: string };
  /** Une ligne en petit sous le bouton. */
  note?: string;
};

const POLICE = 'Helvetica, Arial, sans-serif';
const SERIF = "Georgia, 'Times New Roman', serif";
/** Le violet du logo (celui de `MISE_EN_PAGE_DEFAUT.couleur`) : le bouton. */
const VIOLET = '#613F7F';
const LOGO = 'https://www.luminose.fr/images/luminose-logo-hz@2x.png';
/** Chaque ton : le fond et l'encre de la pastille, la couleur du liseré de la carte. */
const TONS: Record<TonAlerte, { fond: string; encre: string; lisere: string }> = {
  marque: { fond: '#EFE7F8', encre: '#4B2C6B', lisere: '#7B52A8' },
  succes: { fond: '#E4F3EA', encre: '#1F5E36', lisere: '#2E8B57' },
  alerte: { fond: '#FFF1D6', encre: '#7A4B00', lisere: '#D98E04' },
  erreur: { fond: '#FBE7E7', encre: '#8E1F24', lisere: '#C0392B' },
};

/**
 * L'alerte composée : l'objet (préfixé « [Recette] » hors production), la
 * phrase (pour l'iPhone), le texte complet et le HTML.
 */
export const composerAlerte = (a: Alerte, recette = false) => {
  const objet = `${recette ? '[Recette] ' : ''}${a.titre}${a.precision ? ` : ${a.precision}` : ''}`.replace(/\s+/g, ' ').trim();
  const faits = a.faits.filter((f) => f.valeur.trim() || f.etiquette);
  const t = TONS[a.ton ?? 'marque'];
  const texte = [
    a.titre, '', a.phrase, '',
    ...faits.map((f) => `${f.nom} : ${[f.etiquette, f.valeur.replace(/\n/g, ', ')].filter(Boolean).join(' ')}`),
    ...(a.bouton ? ['', `${a.bouton.libelle} : ${a.bouton.adresse}`] : []),
    ...(a.note ? ['', a.note] : []),
  ].join('\n');
  const lignes = faits.map((f, i) => {
    const etiquette = f.etiquette
      ? `<span style="display:inline-block;background-color:#FFF1D6;color:#7A4B00;border-radius:999px;padding:2px 9px;font-size:13px;line-height:1.5;font-weight:bold">${echapper(f.etiquette)}</span><br>`
      : '';
    return `<tr><td style="${i ? `border-top:1px solid ${C.filet};` : ''}padding:11px 0">
<div style="padding:0 0 3px 0;font-family:${POLICE};font-size:12px;line-height:1.4;letter-spacing:0.06em;text-transform:uppercase;color:${C.second}">${echapper(f.nom)}</div>
<div style="font-family:${POLICE};font-size:16px;line-height:1.45;color:${C.encre}">${etiquette}${echapper(f.valeur).replace(/\n/g, '<br>')}</div>
</td></tr>`;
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
<body style="margin:0;padding:0;background-color:${C.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${C.page}">${echapper(a.phrase)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background-color:${C.page}">
<tr><td align="center" style="padding:20px 12px 28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:540px">
<tr><td style="padding:0 4px 14px 4px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle"><img src="${LOGO}" width="105" height="35" alt="Luminose" style="display:block;border:0;width:105px;height:35px;font-family:${SERIF};font-size:20px;line-height:35px;color:${VIOLET}"></td>
<td valign="middle" align="right" style="font-family:${POLICE};font-size:12px;line-height:1.4;color:${C.second}">${recette
    ? `<span style="display:inline-block;border:1px solid ${C.second};border-radius:999px;padding:2px 9px;font-weight:bold;letter-spacing:0.04em">RECETTE</span>`
    : 'Console'}</td>
</tr></table>
</td></tr>
<tr><td bgcolor="#FFFFFF" style="background-color:#FFFFFF;border:1px solid ${C.filet};border-top:5px solid ${t.lisere};border-radius:18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="padding:22px 24px 6px 24px"><span style="display:inline-block;background-color:${t.fond};color:${t.encre};border-radius:999px;padding:4px 12px;font-family:${POLICE};font-size:13px;line-height:1.4;font-weight:bold">${echapper(a.titre)}</span></td></tr>
<tr><td style="padding:10px 24px 4px 24px"><h1 style="margin:0;font-family:${SERIF};font-size:23px;line-height:1.3;font-weight:normal;color:${C.encre}">${echapper(a.phrase)}</h1></td></tr>
${faits.length ? `<tr><td style="padding:14px 24px 4px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.fiche}" style="background-color:${C.fiche};border-radius:12px">
<tr><td style="padding:4px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${lignes}
</table>
</td></tr>
</table>
</td></tr>` : ''}
${a.bouton ? `<tr><td style="padding:18px 24px 4px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${VIOLET}" style="background-color:${VIOLET};border-radius:12px">
<a href="${echapper(a.bouton.adresse)}" style="display:block;padding:14px 20px;font-family:${POLICE};font-size:16px;line-height:20px;font-weight:bold;color:#FFFFFF;text-decoration:none;border-radius:12px">${echapper(a.bouton.libelle)} →</a>
</td></tr></table>
</td></tr>` : ''}
${a.note ? `<tr><td style="padding:12px 24px 0 24px;font-family:${POLICE};font-size:13px;line-height:1.5;color:${C.second}">${echapper(a.note)}</td></tr>` : ''}
<tr><td style="padding:0 0 22px 0;font-size:0;line-height:0">&nbsp;</td></tr>
</table>
</td></tr>
<tr><td align="center" style="padding:14px 16px 0 16px;font-family:${POLICE};font-size:12px;line-height:1.6;color:${C.second}">Alerte de la console Luminose · se règle dans Réglages › Alertes</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  return { objet, phrase: a.phrase, texte, html };
};
