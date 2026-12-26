/**
 * La mise en page des e-mails qui partent seuls (Réglages › Pratique ›
 * Messages ; demande de Florent du 29/11/2026, refaite d'après son brief du
 * 06/12/2026 et ses maquettes `client.html`).
 *
 * Un seul gabarit pour tous les messages aux personnes : Florent n'écrit que le
 * texte, la maison l'habille. Il vit ici, et non dans le Worker, parce que deux
 * endroits le composent et ne doivent jamais diverger : la remise à Gmail (le
 * vrai message, `workers/api/src/clients/ordres.ts`) et l'aperçu de la console
 * (le même HTML, avec des valeurs d'exemple). Un aperçu qui ne serait pas le
 * message mentirait.
 *
 * Ce que le gabarit ajoute au texte (brief du 06/12, constat sur trois e-mails
 * de recette : les faits noyés dans une phrase, un lien de cinq lignes) :
 *
 *   - `{{faits}}`, seul sur sa ligne, rend l'encadré des faits de la famille
 *     du message (quoi, quand, où, combien) ;
 *   - un champ de lien seul sur sa ligne devient un bouton, et son adresse
 *     n'est jamais affichée ; au milieu d'une phrase, un lien court ;
 *   - la ligne des coordonnées bancaires devient un encadré : IBAN, BIC, objet
 *     du virement ;
 *   - une adresse écrite en clair devient un lien, affiché sans `https://`.
 *
 * La version texte garde tout, à plat. Contraintes d'un e-mail, qui ne sont
 * pas celles d'une page : des tableaux et des styles en ligne (Outlook ignore
 * le reste), aucune police téléchargée, une seule image (le logo, hébergé sur
 * le site), une largeur de 600 px qui se resserre seule sur un téléphone.
 */

/** Les couleurs fixes du gabarit (maquette du 06/12) ; l'accent, lui, se règle (`MiseEnPage.couleur`). */
export const COULEURS_COURRIEL = {
  page: '#F3EEFB',
  carte: '#FFFFFF',
  filet: '#E6DDF3',
  fiche: '#F6F1FD',
  /** L'encre forte : les valeurs des faits, le bouton. */
  encre: '#2A1845',
  texte: '#3B2D55',
  /** Les noms des faits, les notes, le pied : 4,99:1 sur le fond pâle, au-dessus des 4,5 voulus. */
  second: '#6F5F8C',
} as const;
const C = COULEURS_COURRIEL;

/**
 * Ce que Florent règle de la mise en page (Réglages › Pratique › Messages ›
 * Mise en page, demande du 30/11/2026 : « il faut un moyen de la consulter et
 * de la modifier »). Des champs, pas du HTML : la structure d'un e-mail
 * (tableaux, styles en ligne) est fragile, et une balise oubliée casserait tous
 * les messages à la fois.
 */
export type MiseEnPage = {
  /** Le violet du logo par défaut : liens, nom du pied. */
  couleur: string;
  signatureNom: string;
  signatureTitre: string;
  /** Une ligne de plus sous le titre ; vide : rien. */
  mention: string;
  lienTexte: string;
  lienAdresse: string;
  /** L'adresse de contact du pied (06/12/2026) ; vide : rien. */
  email: string;
  /**
   * Ajoutée à la fin de chaque SMS (lot 07, 01/12/2026) : un SMS envoyé au nom
   * de « Luminose » ne permet pas de répondre, il faut y laisser un numéro.
   * Vide : rien n'est ajouté.
   */
  finSms: string;
  /** Le champ « Mon téléphone » des textes, et le téléphone du pied. */
  telephone: string;
  /**
   * L'IBAN et le BIC, deux réglages distincts depuis le 06/12/2026 (ils
   * étaient une seule ligne, `coordonneesBancaires`, relue ici une dernière
   * fois) : l'encadré du virement les met chacun à sa place. Saisis une fois,
   * jamais dans un texte.
   */
  iban: string;
  bic: string;
  /**
   * Gmail (v3.19, 09/12/2026, SPEC §14.6.9) : l'expéditeur est le compte Google
   * connecté. Le nom sous lequel il écrit, et l'adresse où l'on répond ; vides,
   * le nom du compte Google, et pas d'adresse de réponse.
   */
  expediteurNom: string;
  repondreA: string;
  /**
   * Le nom d'expéditeur des SMS chez Brevo (onze lettres ou chiffres au plus).
   * Vide : le canal SMS est en attente, rien ne part.
   */
  smsExpediteur: string;
};

/** Un nom d'expéditeur de SMS : onze signes, des lettres sans accent et des chiffres, au moins une lettre. */
export const SMS_EXPEDITEUR = /^(?=.*[A-Za-z])[A-Za-z0-9]{1,11}$/;

export const MISE_EN_PAGE_DEFAUT: MiseEnPage = {
  couleur: '#613F7F',
  signatureNom: 'Florent Jaouali',
  signatureTitre: 'Thérapeute · Luminose',
  mention: '',
  lienTexte: 'luminose.fr',
  lienAdresse: 'https://www.luminose.fr',
  email: '',
  finSms: '',
  telephone: '',
  iban: '',
  bic: '',
  expediteurNom: '',
  repondreA: '',
  smsExpediteur: '',
};

/**
 * Les couleurs d'accent proposées (maquette ReglagesMiseEnPage) : assez
 * sombres pour un lien sur le fond pâle du pied. Elles vivent ici, avec le
 * gabarit qu'elles colorent, et non dans la console : ce sont des couleurs
 * d'e-mail, pas des couleurs d'interface.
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
const COURRIEL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

/** « FR76 3000 6000 0112 3456 7890 189 » : par quatre, en majuscules. */
export const ibanLisible = (iban: string) =>
  iban.replace(/\s+/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');

/**
 * Un IBAN plausible : sa forme, et sa clé (ISO 13616, modulo 97). Une faute de
 * frappe dans un IBAN envoie l'argent d'une personne nulle part : la console
 * le refuse à la saisie plutôt qu'à la banque.
 */
export const ibanValide = (iban: string) => {
  const brut = iban.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(brut)) return false;
  const chiffres = (brut.slice(4) + brut.slice(0, 4)).replace(/[A-Z]/g, (l) => String(l.charCodeAt(0) - 55));
  let reste = 0;
  for (const c of chiffres) reste = (reste * 10 + Number(c)) % 97;
  return reste === 1;
};

/** Un BIC : huit ou onze signes. */
export const bicValide = (bic: string) => /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic.trim().toUpperCase());

/**
 * L'ancienne ligne unique (« IBAN FR76 … · BIC AGRIFRPP »), relue pour en
 * tirer l'IBAN et le BIC : un réglage saisi avant le 06/12 ne se perd pas.
 */
const depuisLigne = (ligne: string): { iban: string; bic: string } => {
  const iban = /\b([A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?)\b/i.exec(ligne)?.[1] ?? '';
  const bic = /\bBIC\s*:?\s*([A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/i.exec(ligne)?.[1] ?? '';
  return { iban: iban ? ibanLisible(iban) : '', bic: bic.toUpperCase() };
};

/**
 * La mise en page rangée (du JSON, versionné avec les modèles), relue sans
 * confiance : un champ absent ou invalide reprend sa valeur par défaut. Un
 * e-mail doit partir même si le réglage a été abîmé.
 */
export const lireMiseEnPage = (json: string | null | undefined): MiseEnPage => {
  let brut: Record<string, unknown> = {};
  try { brut = json ? JSON.parse(json) : {}; } catch { brut = {}; }
  if (!brut || typeof brut !== 'object') brut = {};
  const texte = (k: keyof MiseEnPage, max: number) =>
    typeof brut[k] === 'string' && (brut[k] as string).length <= max ? (brut[k] as string).trim() : MISE_EN_PAGE_DEFAUT[k];
  const couleur = texte('couleur', 7);
  const lienAdresse = texte('lienAdresse', 300);
  const email = texte('email', 200);
  const ancienne = typeof brut.coordonneesBancaires === 'string' ? depuisLigne(brut.coordonneesBancaires) : { iban: '', bic: '' };
  const iban = texte('iban', 60) || ancienne.iban;
  const bic = (texte('bic', 20) || ancienne.bic).toUpperCase();
  return {
    couleur: COULEUR.test(couleur) ? couleur : MISE_EN_PAGE_DEFAUT.couleur,
    signatureNom: texte('signatureNom', 120),
    signatureTitre: texte('signatureTitre', 200),
    mention: texte('mention', 300),
    lienTexte: texte('lienTexte', 120),
    lienAdresse: lienAdresse === '' || ADRESSE.test(lienAdresse) ? lienAdresse : MISE_EN_PAGE_DEFAUT.lienAdresse,
    email: email === '' || COURRIEL.test(email) ? email : '',
    finSms: texte('finSms', 120),
    telephone: texte('telephone', 40),
    iban: iban ? ibanLisible(iban) : '',
    bic,
    // Un nom d'expéditeur sans retour à la ligne : il entre dans un en-tête.
    expediteurNom: texte('expediteurNom', 80).replace(/[\r\n]+/g, ' '),
    repondreA: COURRIEL.test(texte('repondreA', 200)) ? texte('repondreA', 200) : '',
    smsExpediteur: SMS_EXPEDITEUR.test(texte('smsExpediteur', 11)) ? texte('smsExpediteur', 11) : '',
  };
};

/** Ce que l'étiquette « Coordonnées bancaires » rend en texte : « IBAN … · BIC … », ou rien. */
export const coordonneesBancaires = (m: Pick<MiseEnPage, 'iban' | 'bic'>) =>
  m.iban ? `IBAN ${m.iban}${m.bic ? ` · BIC ${m.bic}` : ''}` : '';

// ─── Les familles de messages ───────────────────────────────────────────────

/**
 * La famille d'un message décide de ses faits et de la ligne du pied qui dit
 * pourquoi on le reçoit. Elle se lit sur la clé du message : un message de
 * plus dans une famille n'a rien à déclarer ici.
 */
export type Famille = 'rendez_vous' | 'inscription' | 'liberation' | 'commande' | 'rendez_vous_annule' | 'inscription_annulee';

export const familleDuMessage = (cle: string | null | undefined): Famille | null => {
  if (!cle) return null;
  if (cle.startsWith('creneau_')) return 'liberation';
  if (cle.startsWith('oracle_')) return 'commande';
  // Annulé : quoi et quand suffisent. Un lieu ou un « reste à payer » dirait le contraire de la phrase.
  if (cle === 'seance_annulation') return 'rendez_vous_annule';
  if (cle === 'inscription_annulation') return 'inscription_annulee';
  if (cle.startsWith('seance_') || cle.startsWith('questionnaire_')) return 'rendez_vous';
  if (cle.startsWith('inscription_') || cle.startsWith('evenement_')) return 'inscription';
  return null;
};

/** Les lignes de l'encadré, par famille : le nom affiché, le champ qui le remplit. Une ligne sans valeur n'apparaît pas. */
const FAITS: Record<Famille, readonly (readonly [string, string])[]> = {
  rendez_vous: [['Rendez-vous', 'seance'], ['Date', 'quand'], ['Lieu', 'lieu'], ['Montant', 'montant']],
  inscription: [['Évènement', 'evenement'], ['Date', 'dates'], ['Lieu', 'lieu'], ['Reste à payer', 'reste_a_payer']],
  liberation: [['Votre rendez-vous', 'rendez_vous_actuel'], ['Créneau libéré', 'creneau_libere']],
  commande: [['Commande', 'commande'], ['Livraison', 'adresse_livraison'], ['Montant réglé', 'montant']],
  rendez_vous_annule: [['Rendez-vous', 'seance'], ['Date', 'quand']],
  inscription_annulee: [['Évènement', 'evenement'], ['Date', 'dates']],
};
/** Les montants ressortent, comme dans la maquette. */
const MONTANTS = new Set(['montant', 'reste_a_payer']);

const RAISONS: Record<Famille, string> = {
  rendez_vous: 'Vous recevez ce message parce que vous avez pris rendez-vous.',
  inscription: 'Vous recevez ce message parce que vous êtes inscrit à cet évènement.',
  liberation: 'Vous recevez ce message parce que vous avez demandé à être prévenu si un créneau se libérait.',
  commande: 'Vous recevez ce message parce que vous avez passé commande sur le site.',
  rendez_vous_annule: 'Vous recevez ce message parce que vous avez pris rendez-vous.',
  inscription_annulee: 'Vous recevez ce message parce que vous étiez inscrit à cet évènement.',
};

const majuscule = (t: string) => t.charAt(0).toLocaleUpperCase('fr-FR') + t.slice(1);

export type Fait = { nom: string; valeur: string; montant?: boolean };

/**
 * Les faits d'un message : « au 2 avenue de Verdun » devient « 2 avenue de
 * Verdun », « lundi 14 décembre » prend sa majuscule — la phrase et la fiche
 * ne se lisent pas de la même façon.
 */
export const faitsDuMessage = (famille: Famille | null, valeurs: Record<string, string>): Fait[] =>
  famille ? FAITS[famille].flatMap(([nom, champ]) => {
    const v = (valeurs[champ] ?? '').trim();
    if (!v) return [];
    const propre = champ === 'lieu' ? v.replace(/^(au|à)\s+/i, '') : v;
    return [{ nom, valeur: majuscule(propre), montant: MONTANTS.has(champ) }];
  }) : [];

// ─── Les boutons ────────────────────────────────────────────────────────────

const URL_DANS = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)»]/;

type Bouton = { libelle: string; note?: string; avant?: string };

/**
 * Les champs de lien. Seul sur sa ligne, le champ devient un bouton ; au
 * milieu d'une phrase, un lien souligné au libellé court. Le libellé du
 * paiement dit le montant dû : c'est ce que la personne vérifie avant de cliquer.
 */
const LIENS: Record<string, { bouton: (v: Record<string, string>, f: Famille | null) => Bouton; court: string }> = {
  lien_paiement: {
    bouton: (v, f) => {
      const du = (f === 'inscription' ? v.reste_a_payer || v.montant : v.montant || v.reste_a_payer)?.trim();
      return { libelle: du ? `Payer ${du} par carte` : 'Payer par carte', note: 'Paiement sécurisé par Stancer.' };
    },
    court: 'payer en ligne',
  },
  lien_deplacement: {
    bouton: () => ({ libelle: 'Voir et prendre ce créneau' }),
    court: 'voir ce créneau',
  },
  /**
   * Le questionnaire arrive en phrase (« Avant la séance, merci de remplir le
   * questionnaire de santé (moins de 5 minutes) : <lien> ») : la version texte
   * la garde ; le bouton en reprend le début, et la durée passe dessous.
   */
  questionnaire: {
    bouton: (v) => ({
      libelle: 'Remplir le questionnaire de santé', note: 'Moins de 5 minutes.',
      avant: (v.questionnaire ?? '').split(URL_DANS)[0].replace(/\s*\(moins de 5 minutes\)/i, '').replace(/\s*:\s*$/, '').trim(),
    }),
    court: 'le questionnaire en ligne',
  },
};

// ─── Composer ───────────────────────────────────────────────────────────────

const POLICE = 'Helvetica, Arial, sans-serif';
const POLICE_NOM = "Georgia, 'Times New Roman', serif";
const POLICE_FIXE = 'Menlo, Consolas, monospace';
const LOGO = 'https://www.luminose.fr/images/luminose-logo-hz@2x.png';

export const echapper = (t: string) =>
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

/** Une adresse, affichée sans `https://` ni barre finale. */
const affichee = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/**
 * Une adresse dans un texte déjà échappé devient un lien, affichée sans
 * `https://`. La ponctuation finale reste hors du lien.
 */
const lier = (html: string, couleur: string) =>
  html.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)»]/g, (url) =>
    `<a href="${url}" style="color:${couleur};text-decoration:underline;word-break:break-word">${affichee(url)}</a>`);

/** Les paragraphes : un par bloc séparé d'une ligne vide, comme Florent les écrit. */
const paragraphes = (corps: string) => corps.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

/** Le champ seul sur sa ligne, s'il y en a un. */
const seul = (ligne: string) => /^\{\{(\w+)\}\}$/.exec(ligne.trim())?.[1] ?? null;

type Contexte = {
  valeurs: Record<string, string>;
  m: MiseEnPage;
  famille: Famille | null;
  faits: Fait[];
  /** Les mêmes valeurs pour le texte brut : voir `valeursDuTexte`. */
  liensDansLaPhrase: Record<string, string>;
};

/**
 * Les espaces qui ne se coupent pas, sur un texte déjà échappé : « 18 h 30 » et
 * « 80 € » ne se replient pas en fin de ligne sur un téléphone (« 18 » puis
 * « h 30 » à la ligne). « 3 heures » n'est pas touché.
 */
const insecable = (html: string) =>
  html.replace(/(\d) (h|€)(?![\p{L}])/gu, '$1&nbsp;$2').replace(/\bh (\d{2})\b/g, 'h&nbsp;$1');

/** Une valeur de plusieurs lignes (une adresse) les garde : sans cela, la messagerie les met bout à bout. */
const enLignes = (html: string) => html.replace(/\n/g, '<br>');

/** Une ligne de texte : le texte de Florent échappé, chaque champ à sa façon. */
const ligneHtml = (ligne: string, x: Contexte) =>
  ligne.split(/(\{\{\w+\}\})/).map((morceau) => {
    const champ = /^\{\{(\w+)\}\}$/.exec(morceau)?.[1];
    if (!champ) return lier(insecable(echapper(morceau)), x.m.couleur);
    if (!(champ in x.valeurs)) return echapper(morceau);
    const v = x.valeurs[champ];
    const lien = LIENS[champ];
    const url = URL_DANS.exec(v)?.[0];
    if (lien && url) {
      const a = `<a href="${echapper(url)}" style="color:${x.m.couleur};text-decoration:underline">${echapper(lien.court)}</a>`;
      // Le questionnaire porte une phrase autour de son lien : elle reste.
      const [avant, apres] = [v.slice(0, v.indexOf(url)), v.slice(v.indexOf(url) + url.length)];
      return `${insecable(echapper(avant))}${a}${insecable(echapper(apres))}`;
    }
    return enLignes(lier(insecable(echapper(v)), x.m.couleur));
  }).join('');

const pStyle = `margin:0 0 16px 0;font-family:${POLICE};font-size:16px;line-height:1.55;color:${C.texte}`;

const blocFaits = (faits: Fait[], couleur: string) => {
  const lignes = faits.map((f, i) => {
    const filet = i > 0 ? `border-top:1px solid ${C.filet};` : '';
    const valeur = enLignes(lier(insecable(echapper(f.valeur)), couleur));
    return `<tr>
<td valign="top" width="118" style="${filet}padding:10px 12px 10px 0;width:118px;font-family:${POLICE};font-size:14px;line-height:1.45;color:${C.second}">${echapper(f.nom)}</td>
<td valign="top" style="${filet}padding:10px 0;font-family:${POLICE};font-size:16px;line-height:1.45;color:${C.encre}">${f.montant ? `<b>${valeur}</b>` : valeur}</td>
</tr>`;
  }).join('\n');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 22px 0;background-color:${C.fiche};border-radius:14px">
<tr><td style="padding:6px 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${lignes}
</table>
</td></tr>
</table>`;
};

const blocBouton = (url: string, b: Bouton) => `${b.avant ? `<p style="${pStyle}">${echapper(b.avant)}.</p>\n` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 10px 0">
<tr><td align="center" bgcolor="${C.encre}" style="background-color:${C.encre};border-radius:28px">
<a href="${echapper(url)}" style="display:block;padding:15px 20px;font-family:${POLICE};font-size:17px;line-height:20px;font-weight:bold;color:#FFFFFF;text-decoration:none;text-align:center;border-radius:28px">${echapper(b.libelle)}</a>
</td></tr>
</table>
${b.note ? `<p style="margin:0 0 20px 0;font-family:${POLICE};font-size:14px;line-height:1.5;color:${C.second};text-align:center">${echapper(b.note)}</p>` : '<div style="height:10px;line-height:10px;font-size:10px">&nbsp;</div>'}`;

/**
 * L'encadré du virement, comme sur la planche validée (07/12) : l'IBAN et le
 * BIC sur une ligne, qui se replie sur téléphone. Placé après le bouton de
 * paiement, il devient l'autre voie : « Ou par virement ».
 */
const blocVirement = (x: Contexte, apresLeBouton: boolean) => {
  const mono = (t: string) => `<span style="font-family:${POLICE_FIXE};font-size:14px;letter-spacing:0.3px;color:${C.encre};white-space:nowrap">${echapper(t)}</span>`;
  const objet = (x.valeurs.objet_virement ?? '').trim();
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px 0;border:1px solid ${C.filet};border-radius:14px">
<tr><td style="padding:14px 18px;font-family:${POLICE};font-size:15px;line-height:1.7;color:${C.texte}">
<b style="color:${C.encre}">${apresLeBouton ? 'Ou par virement' : 'Par virement'}</b><br>
${mono(x.m.iban)}${x.m.bic ? ` · BIC ${mono(x.m.bic)}` : ''}${objet ? `<br>\nObjet du virement : <span style="color:${C.encre}">${echapper(objet)}</span>` : ''}
</td></tr>
</table>`;
};

/** Le corps HTML : des paragraphes, et les blocs que le gabarit sait faire. */
const corpsHtml = (corps: string, x: Contexte): string[] => {
  const blocs: string[] = [];
  let bouton = false;
  for (const p of paragraphes(corps)) {
    let texte: string[] = [];
    const vider = () => { if (texte.length) blocs.push(`<p style="${pStyle}">${texte.join('<br>\n')}</p>`); texte = []; };
    for (const ligne of p.split('\n')) {
      const champ = seul(ligne);
      const url = champ && x.valeurs[champ] ? URL_DANS.exec(x.valeurs[champ])?.[0] : undefined;
      if (champ === 'faits' && 'faits' in x.valeurs) {
        vider();
        if (x.faits.length) blocs.push(blocFaits(x.faits, x.m.couleur));
      } else if (/\{\{coordonnees_bancaires\}\}/.test(ligne) && x.m.iban) {
        vider();
        blocs.push(blocVirement(x, bouton));
      } else if (champ && LIENS[champ] && url) {
        vider();
        blocs.push(blocBouton(url, LIENS[champ].bouton(x.valeurs, x.famille)));
        if (champ === 'lien_paiement') bouton = true;
      } else {
        texte.push(ligneHtml(ligne, x));
      }
    }
    vider();
  }
  return blocs;
};

/** Le corps en texte : tout, à plat — les faits en lignes, les liens en clair sur leur ligne. */
const corpsTexte = (corps: string, x: Contexte) =>
  paragraphes(corps).map((p) => p.split('\n').map((ligne) => {
    const champ = seul(ligne);
    const url = champ && x.valeurs[champ] ? URL_DANS.exec(x.valeurs[champ])?.[0] : undefined;
    if (champ === 'faits' && 'faits' in x.valeurs) return x.faits.map((f) => `${f.nom} : ${f.valeur.replace(/\n/g, ', ')}`).join('\n');
    if (/\{\{coordonnees_bancaires\}\}/.test(ligne) && x.m.iban) {
      const objet = (x.valeurs.objet_virement ?? '').trim();
      return ['Par virement', `IBAN : ${x.m.iban}`, x.m.bic && `BIC : ${x.m.bic}`, objet && `Objet du virement : ${objet}`].filter(Boolean).join('\n');
    }
    if (champ && champ !== 'questionnaire' && LIENS[champ] && url) return `${LIENS[champ].bouton(x.valeurs, x.famille).libelle} : ${url}`;
    return remplir(ligne, x.liensDansLaPhrase);
  }).filter((l) => l !== '').join('\n')).join('\n\n');

/**
 * Les valeurs d'une ligne de texte brut. Un lien collé dans une phrase y garde
 * son libellé court, l'adresse entre parenthèses : « Vous pouvez payer en ligne
 * (https://…) dès maintenant », et non « Vous pouvez https://… » (Florent,
 * 07/12). Le questionnaire porte déjà sa phrase, il reste tel quel.
 */
const valeursDuTexte = (tout: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(tout).map(([k, v]) => {
    const url = LIENS[k] && k !== 'questionnaire' ? URL_DANS.exec(v)?.[0] : undefined;
    return [k, url && v.trim() === url ? `${LIENS[k].court} (${url})` : v];
  }));

/**
 * L'aperçu de la boîte de réception (la ligne grise après l'objet) : la
 * première phrase après « Bonjour… », jamais « Luminose » ni une adresse. Ôter
 * une adresse laisse une espace avant un point ou une virgule, qu'on reprend ;
 * celle d'avant « : », « ; », « ! » ou « ? » est la typographie française, elle reste.
 */
export const entreeDe = (texte: string) => {
  const ps = paragraphes(texte).filter((p) => !/^(bonjour|bonsoir|cher|chère|hello)\b/i.test(p));
  const p = (ps[0] ?? '').replace(/https?:\/\/[^\s<>"]*[^\s<>".,;:!?)»]/g, '').replace(/\s+/g, ' ').replace(/\s+([.,])/g, '$1').trim();
  const phrase = /^.*?[.!?…](?=\s|$)/.exec(p)?.[0] ?? p;
  return phrase.length > 140 ? `${phrase.slice(0, 139).trimEnd()}…` : phrase;
};

const pied = (m: MiseEnPage, famille: Famille | null) => {
  const lien = (href: string, t: string) => `<a href="${echapper(href)}" style="color:${m.couleur};text-decoration:underline">${echapper(t)}</a>`;
  const contact = [
    m.telephone && echapper(m.telephone),
    m.email && lien(`mailto:${m.email}`, m.email),
    m.lienTexte && m.lienAdresse && lien(m.lienAdresse, m.lienTexte),
  ].filter(Boolean).join(' · ');
  return [
    m.signatureNom && `<span style="font-family:${POLICE_NOM};font-style:italic;font-size:18px;line-height:1.6;color:${m.couleur}">${echapper(m.signatureNom)}</span>`,
    m.signatureTitre && echapper(m.signatureTitre),
    m.mention && echapper(m.mention),
    contact,
    famille && RAISONS[famille],
  ].filter(Boolean).join('<br>\n');
};

const piedTexte = (m: MiseEnPage, famille: Famille | null) => [
  '—', m.signatureNom, m.signatureTitre, m.mention,
  [m.telephone, m.email, m.lienTexte && m.lienAdresse ? m.lienAdresse.replace(/^https:\/\//, '') : ''].filter(Boolean).join(' · '),
  famille ? RAISONS[famille] : '',
].filter(Boolean).join('\n');

export type Courriel = { objet: string; texte: string; html: string; entree: string };

/**
 * Le message composé AU DÉPART, depuis le modèle et les valeurs du moment.
 * Toute valeur insérée est échappée dans le HTML ; le texte brut, lui, part
 * tel quel (c'est la version que lisent les clients sans HTML). Un champ
 * inconnu reste visible (`{{nom}}`) plutôt que de disparaître en silence.
 *
 * `famille` (voir `familleDuMessage`) décide des faits et de la ligne du pied ;
 * sans elle, ni l'un ni l'autre.
 */
export const composerCourriel = (
  modele: { objet: string | null; corps: string }, valeurs: Record<string, string>,
  miseEnPage: MiseEnPage = MISE_EN_PAGE_DEFAUT, famille: Famille | null = null,
): Courriel => {
  const m = lireMiseEnPage(JSON.stringify(miseEnPage));
  // Ce que la mise en page sait, tout message peut l'insérer.
  const base = { coordonnees_bancaires: coordonneesBancaires(m), mon_telephone: m.telephone, ...valeurs };
  const faits = faitsDuMessage(famille, base);
  const tout = { ...base, faits: faits.map((f) => `${f.nom} : ${f.valeur.replace(/\n/g, ', ')}`).join('\n') };
  const corps = retirerLignesVides(modele.corps, tout);
  const x: Contexte = { valeurs: tout, m, famille, faits, liensDansLaPhrase: valeursDuTexte(tout) };
  const objet = remplir(modele.objet ?? '', tout).replace(/\s+/g, ' ').trim();
  const texteCorps = corpsTexte(corps, x);
  // L'aperçu se lit comme une phrase : un lien au milieu y garde son libellé court.
  const lisibles = Object.fromEntries(Object.entries(tout).map(([k, v]) => [k, LIENS[k] && k !== 'questionnaire' && URL_DANS.test(v) ? LIENS[k].court : v]));
  const entree = entreeDe(corpsTexte(corps, { ...x, valeurs: lisibles, liensDansLaPhrase: lisibles }));
  return {
    objet,
    texte: `${texteCorps}\n\n${piedTexte(m, famille)}`,
    html: habiller(objet, entree, corpsHtml(corps, x), m, famille),
    entree,
  };
};

const habiller = (objet: string, entree: string, blocs: string[], m: MiseEnPage, famille: Famille | null) => {
  const site = m.lienAdresse || MISE_EN_PAGE_DEFAUT.lienAdresse;
  // Après l'aperçu, des blancs : sans eux, la messagerie complète la ligne grise avec le début du corps.
  const bourrage = '&#8199;&#65279;&#847; '.repeat(40);
  return `<!DOCTYPE html>
<html lang="fr" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${echapper(objet)}</title>
<style>
:root { color-scheme: light; supported-color-schemes: light; }
@media (max-width: 480px) { .carte { padding: 24px 20px 20px 20px !important; } }
</style>
</head>
<body style="margin:0;padding:0;background-color:${C.page};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${C.page}">${echapper(entree)}${bourrage}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background-color:${C.page}">
<tr><td align="center" style="padding:28px 12px 36px 12px">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
<tr><td align="center" style="padding:0 0 22px 0">
<a href="${echapper(site)}" style="text-decoration:none"><img src="${LOGO}" width="150" height="50" alt="Luminose" style="display:block;border:0;width:150px;height:50px;font-family:${POLICE_NOM};font-size:24px;line-height:50px;color:${m.couleur}"></a>
</td></tr>
<tr><td class="carte" bgcolor="${C.carte}" style="background-color:${C.carte};border:1px solid ${C.filet};border-radius:20px;padding:32px 32px 18px 32px">
${blocs.join('\n')}
</td></tr>
<tr><td align="center" style="padding:22px 16px 0 16px;font-family:${POLICE};font-size:13px;line-height:1.6;color:${C.second}">
${pied(m, famille)}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
};
