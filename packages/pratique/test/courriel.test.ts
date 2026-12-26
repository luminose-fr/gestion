/**
 * Le gabarit des e-mails : ce que la personne reçoit, et ce que l'aperçu de la
 * console montre — la même fonction, donc les mêmes garanties.
 */
import { describe, it, expect } from 'vitest';
import {
  composerCourriel, lireMiseEnPage, familleDuMessage, coordonneesBancaires, ibanValide, bicValide, entreeDe,
  MISE_EN_PAGE_DEFAUT, COULEURS_ACCENT, COULEURS_COURRIEL, type MiseEnPage,
} from '../src/courriel.ts';

/** Un IBAN factice, mais à la clé juste (l'exemple de la norme) : rien de réel ici. */
const IBAN = 'FR76 3000 6000 0112 3456 7890 189';
const PAGE: MiseEnPage = { ...MISE_EN_PAGE_DEFAUT, iban: IBAN, bic: 'AGRIFRPP', telephone: '06 00 00 00 00', email: 'contact@exemple.fr' };

const modele = {
  objet: 'Votre rendez-vous du {{quand}}',
  corps: 'Bonjour {{prenom}},\n\nVotre séance est confirmée pour le {{quand}}.\nÀ bientôt.\n\n{{questionnaire}}',
};
const valeurs = { prenom: 'Camille', quand: 'lundi 7 décembre à 9 h 30', questionnaire: 'Le questionnaire : https://luminose.fr/#r=abc.' };

describe('composerCourriel', () => {
  it('habille le texte : un document complet, le logo à 150 px, la signature', () => {
    const { html } = composerCourriel(modele, valeurs);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="fr"');
    expect(html).toContain('luminose-logo-hz@2x.png');
    expect(html).toMatch(/<img[^>]+width="150"[^>]+alt="Luminose"/);
    expect(html).toContain('Thérapeute · Luminose');
    expect(html).not.toMatch(/hypnoth[ée]rapeute/i);
  });

  it('un e-mail, pas une page : des tableaux de mise en page, ni script ni feuille externe, une seule image', () => {
    const { html } = composerCourriel(modele, valeurs, PAGE, 'rendez_vous');
    expect([...html.matchAll(/<table\b[^>]*>/g)].every(([t]) => t.includes('role="presentation"'))).toBe(true);
    expect(html).not.toMatch(/<script|<link\b/i);
    expect(html.match(/<img\b/g)).toHaveLength(1);
    expect(html).toContain('<meta name="color-scheme" content="light">');
    expect(html).toContain('max-width:600px');
  });

  it('un paragraphe par bloc, un retour à la ligne dans un bloc', () => {
    const { html } = composerCourriel({ objet: 'O', corps: 'Bonjour,\n\nUne ligne.\nUne autre.' }, {});
    expect(html.match(/<p style=/g)).toHaveLength(2);
    expect(html).toContain('Une ligne.<br>\nUne autre.');
  });

  it('remplit l’objet et le texte brut sans rien échapper', () => {
    const r = composerCourriel({ objet: 'Pour {{prenom}}', corps: 'Bonjour {{prenom}}' }, { prenom: 'Zoé & Léa' });
    expect(r.objet).toBe('Pour Zoé & Léa');
    expect(r.texte.startsWith('Bonjour Zoé & Léa\n\n—\nFlorent Jaouali')).toBe(true);
  });

  it('échappe toute valeur insérée dans le HTML, et le texte de Florent aussi', () => {
    const { html } = composerCourriel({ objet: '<i>', corps: '<script>x</script> {{prenom}}' }, { prenom: '<b>Zoé</b>' });
    expect(html).not.toContain('<b>Zoé');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;b&gt;Zoé&lt;/b&gt;');
  });

  it('une adresse écrite en clair devient un lien, affichée sans https://, sans la ponctuation qui la suit', () => {
    const { html } = composerCourriel({ objet: 'O', corps: 'La vidéo : https://www.luminose.fr/video/.' }, {});
    expect(html).toContain('<a href="https://www.luminose.fr/video/"');
    expect(html).toContain('>www.luminose.fr/video</a>.');
  });

  it('un champ inconnu reste visible plutôt que de disparaître', () => {
    expect(composerCourriel({ objet: 'O', corps: 'Bonjour {{inconnu}}' }, {}).html).toContain('Bonjour {{inconnu}}');
  });

  it('l’aperçu de la boîte de réception : la première phrase après « Bonjour… », jamais une adresse', () => {
    const c = composerCourriel(modele, valeurs);
    expect(c.entree).toBe('Votre séance est confirmée pour le lundi 7 décembre à 9 h 30.');
    expect(c.html).toMatch(/display:none[^>]*>Votre séance est confirmée/);
    expect(entreeDe('Bonjour Léa,\n\nPayez ici https://x.fr/y. Merci.')).toBe('Payez ici.');
  });

  it('la mise en page réglée remplace la signature et l’accent ; une ligne vide du pied disparaît', () => {
    const { html } = composerCourriel(modele, valeurs, { ...MISE_EN_PAGE_DEFAUT, signatureTitre: 'Titre <réglé>', couleur: '#335B3E', mention: '' });
    expect(html).toContain('Titre &lt;réglé&gt;');
    expect(html).toMatch(/font-style:italic;[^"]*color:#335B3E">Florent Jaouali/);
    expect(html).not.toContain('Thérapeute · Luminose');
  });

  it('le pied dit pourquoi on reçoit le message, selon sa famille', () => {
    expect(composerCourriel(modele, valeurs, PAGE, 'rendez_vous').html).toContain('parce que vous avez pris rendez-vous');
    expect(composerCourriel(modele, valeurs, PAGE, 'inscription').html).toContain('parce que vous êtes inscrit à cet évènement');
    expect(composerCourriel(modele, valeurs, PAGE, null).html).not.toContain('Vous recevez ce message');
    const pied = composerCourriel(modele, valeurs, PAGE, 'rendez_vous');
    expect(pied.html).toContain('06 00 00 00 00 · <a href="mailto:contact@exemple.fr"');
    expect(pied.texte).toContain('06 00 00 00 00 · contact@exemple.fr · www.luminose.fr');
  });
});

describe('le bloc des faits', () => {
  const corps = 'Bonjour {{prenom}},\n\nVotre rendez-vous est confirmé.\n\n{{faits}}\n\nÀ bientôt.';
  const rdv = { prenom: 'Camille', seance: 'Séance individuelle', quand: 'lundi 14 décembre à 9 h 30', lieu: 'au 2 avenue de Verdun, 31290 Villefranche', montant: '80 €' };

  it('rend un encadré : une ligne par fait, dans l’ordre de la famille, la valeur sans sa préposition', () => {
    const { html, texte } = composerCourriel({ objet: 'O', corps }, rdv, PAGE, 'rendez_vous');
    expect(html).toContain(`background-color:${COULEURS_COURRIEL.fiche};border-radius:14px`);
    const noms = [...html.matchAll(/width="118"[^>]*>([^<]+)<\/td>/g)].map((m) => m[1]);
    expect(noms).toEqual(['Rendez-vous', 'Date', 'Lieu', 'Montant']);
    expect(html).toContain('>2 avenue de Verdun, 31290 Villefranche</td>');
    expect(html).toContain('>Lundi 14 décembre à 9&nbsp;h&nbsp;30</td>');
    expect(html).toContain('<b>80&nbsp;€</b>');
    expect(texte).toContain('Rendez-vous : Séance individuelle\nDate : Lundi 14 décembre à 9 h 30\nLieu : 2 avenue de Verdun, 31290 Villefranche\nMontant : 80 €');
  });

  it('une ligne sans valeur n’apparaît pas : séance offerte, pas de montant ; pas de lieu', () => {
    const { html } = composerCourriel({ objet: 'O', corps }, { ...rdv, montant: '', lieu: '' }, PAGE, 'rendez_vous');
    expect([...html.matchAll(/width="118"[^>]*>([^<]+)<\/td>/g)].map((m) => m[1])).toEqual(['Rendez-vous', 'Date']);
  });

  it('sans famille, ou sans aucune valeur, pas de bloc — et sa ligne disparaît', () => {
    const sans = composerCourriel({ objet: 'O', corps }, rdv, PAGE, null);
    expect(sans.html).not.toContain('width="118"');
    expect(sans.html).not.toContain('{{faits}}');
    expect(sans.texte).not.toContain('{{faits}}');
  });

  it('une commande de l’Oracle : le jeu, l’adresse ligne à ligne, le montant', () => {
    const v = { commande: 'Oracle de mes ressources, 1 exemplaire', montant: '43 €', adresse_livraison: '2 avenue de Verdun\nBâtiment B\n31290 Villefranche-de-Lauragais' };
    const { html, texte } = composerCourriel({ objet: 'O', corps: '{{faits}}' }, v, PAGE, familleDuMessage('oracle_confirmation'));
    expect(html).toContain('2 avenue de Verdun<br>Bâtiment B<br>31290 Villefranche-de-Lauragais');
    expect(html).toContain('Montant réglé');
    expect(texte).toContain('Livraison : 2 avenue de Verdun, Bâtiment B, 31290 Villefranche-de-Lauragais');
    // Dans une phrase aussi, l'adresse garde ses lignes.
    expect(composerCourriel({ objet: 'O', corps: 'À :\n{{adresse_livraison}}' }, v, PAGE).html).toContain('Verdun<br>Bâtiment B<br>');
  });

  it('une annulation : quoi et quand, jamais un lieu ni un reste à payer', () => {
    const rdv = composerCourriel({ objet: 'O', corps: '{{faits}}' }, { seance: 'Séance', quand: 'lundi 14 décembre à 9 h 30', lieu: 'au 2 avenue de Verdun', montant: '80 €' }, PAGE, familleDuMessage('seance_annulation'));
    expect(rdv.texte).toContain('Date : Lundi 14 décembre à 9 h 30');
    expect(rdv.texte).not.toMatch(/Lieu|Montant/);
    const stage = composerCourriel({ objet: 'O', corps: '{{faits}}' }, { evenement: 'Stage', dates: 'samedi 5 juin', lieu: 'à Montesquieu', reste_a_payer: '240 €' }, PAGE, familleDuMessage('inscription_annulation'));
    expect(stage.texte).toContain('Évènement : Stage');
    expect(stage.texte).not.toMatch(/Lieu|Reste/);
  });

  it('sans {{faits}} dans le texte, pas de bloc', () => {
    expect(composerCourriel({ objet: 'O', corps: 'Bonjour.' }, rdv, PAGE, 'rendez_vous').html).not.toContain('width="118"');
  });

  it('une inscription : l’évènement, la date, le lieu, le reste à payer', () => {
    const { texte } = composerCourriel({ objet: 'O', corps: '{{faits}}' }, {
      evenement: 'Journée de breathwork', dates: 'samedi 12 décembre', lieu: 'à Montesquieu-Lauragais', reste_a_payer: '90 €', montant: '90 €',
    }, PAGE, 'inscription');
    expect(texte.split('\n\n')[0]).toBe('Évènement : Journée de breathwork\nDate : Samedi 12 décembre\nLieu : Montesquieu-Lauragais\nReste à payer : 90 €');
  });
});

describe('les liens d’action', () => {
  const lien = 'https://www.luminose.fr/inscription/#paiement=a.b.c';

  it('seul sur sa ligne, le lien de paiement devient un bouton qui dit le montant ; l’adresse n’est jamais affichée', () => {
    const { html, texte } = composerCourriel({ objet: 'O', corps: 'Pour régler :\n{{lien_paiement}}' }, { lien_paiement: lien, reste_a_payer: '90 €' }, PAGE, 'inscription');
    expect(html).toContain(`<a href="${lien}" style="display:block;padding:15px 20px`);
    expect(html).toContain('>Payer 90 € par carte</a>');
    expect(html).toContain('Paiement sécurisé par Stancer.');
    expect(html).not.toContain(`>${lien}<`);
    expect(html.replace(/href="[^"]*"/g, '')).not.toContain('luminose.fr/inscription');
    expect(html).toContain(`bgcolor="${COULEURS_COURRIEL.encre}"`);
    expect(texte).toContain(`Payer 90 € par carte : ${lien}`);
  });

  it('au milieu d’une phrase, un lien souligné au libellé court', () => {
    const { html, texte } = composerCourriel({ objet: 'O', corps: 'Vous pouvez {{lien_paiement}} quand vous voulez.' }, { lien_paiement: lien }, PAGE, 'inscription');
    expect(html).toContain(`<a href="${lien}" style="color:#613F7F;text-decoration:underline">payer en ligne</a> quand vous voulez.`);
    // En texte brut, le libellé reste et l'adresse suit entre parenthèses (Florent, 07/12).
    expect(texte).toContain(`Vous pouvez payer en ligne (${lien}) quand vous voulez.`);
    expect(html).not.toContain('display:block;padding:15px');
  });

  it('le questionnaire seul sur sa ligne : sa phrase, puis le bouton, et la durée dessous', () => {
    const q = 'Avant la séance, merci de remplir le questionnaire de santé (moins de 5 minutes) : https://www.luminose.fr/#r=x.y';
    const { html, texte } = composerCourriel({ objet: 'O', corps: '{{questionnaire}}' }, { questionnaire: q }, PAGE, 'rendez_vous');
    expect(html).toContain('>Avant la séance, merci de remplir le questionnaire de santé.</p>');
    expect(html).toContain('>Remplir le questionnaire de santé</a>');
    expect(html).toContain('Moins de 5 minutes.');
    expect(texte.startsWith(q)).toBe(true);
  });

  it('le créneau libéré : « Voir et prendre ce créneau »', () => {
    const { html } = composerCourriel({ objet: 'O', corps: '{{lien_deplacement}}' }, { lien_deplacement: 'https://www.luminose.fr/#d=1' }, PAGE, 'liberation');
    expect(html).toContain('>Voir et prendre ce créneau</a>');
  });
});

describe('les heures et les montants ne se coupent pas', () => {
  it('« 18 h 30 » et « 80 € » portent des espaces insécables ; « 3 heures » non', () => {
    const { html, texte } = composerCourriel({ objet: 'O', corps: 'Le {{quand}}, {{montant}}, 3 heures.' }, { quand: 'mercredi 30 décembre à 18 h 30', montant: '80 €' }, PAGE, 'rendez_vous');
    expect(html).toContain('à 18&nbsp;h&nbsp;30, 80&nbsp;€, 3 heures.');
    expect(texte).toContain('à 18 h 30, 80 €, 3 heures.');
  });
});

describe('l’aperçu garde la typographie française', () => {
  it('l’espace avant « : » reste', () => {
    const { entree } = composerCourriel({ objet: 'O', corps: 'Bonjour,\n\nJ’ai bien reçu votre paiement : merci.' }, {}, PAGE, 'inscription');
    expect(entree).toBe('J’ai bien reçu votre paiement : merci.');
  });
});

describe('les coordonnées bancaires', () => {
  const corps = 'Bonjour,\n\nOu par virement : {{coordonnees_bancaires}}\n\nMerci.';

  it('la ligne devient un encadré : IBAN et BIC en chasse fixe, l’objet du virement', () => {
    const { html, texte } = composerCourriel({ objet: 'O', corps }, { objet_virement: 'Camille Martin, 12 décembre' }, PAGE, 'inscription');
    expect(html).toContain('Par virement</b>');
    // Comme sur la planche validée : l'IBAN, puis « · BIC » sur la même ligne.
    expect(html).toMatch(/<br>\n<span style="font-family:Menlo[^"]*">FR76 3000 6000 0112 3456 7890 189<\/span> · BIC <span[^>]*>AGRIFRPP<\/span>/);
    expect(html).toContain('Objet du virement : <span');
    expect(html).toContain('Camille Martin, 12 décembre');
    expect(html).not.toContain('Ou par virement :');
    expect(texte).toContain('Par virement\nIBAN : FR76 3000 6000 0112 3456 7890 189\nBIC : AGRIFRPP\nObjet du virement : Camille Martin, 12 décembre');
  });

  it('après le bouton de paiement, l’encadré devient l’autre voie : « Ou par virement »', () => {
    const { html } = composerCourriel({ objet: 'O', corps: '{{lien_paiement}}\n{{coordonnees_bancaires}}' }, { lien_paiement: 'https://www.luminose.fr/#p=1', montant_du: '90 €' }, PAGE, 'inscription');
    expect(html).toContain('>Ou par virement</b>');
  });

  it('vides : la ligne disparaît, en HTML comme en texte', () => {
    const c = composerCourriel({ objet: 'O', corps }, {}, MISE_EN_PAGE_DEFAUT, 'inscription');
    expect(c.html).not.toContain('virement');
    expect(c.texte).not.toContain('virement');
  });

  it('l’étiquette rend « IBAN … · BIC … » ; le téléphone vient aussi de la mise en page', () => {
    expect(coordonneesBancaires(PAGE)).toBe('IBAN FR76 3000 6000 0112 3456 7890 189 · BIC AGRIFRPP');
    const c = composerCourriel({ objet: 'Objet', corps: 'Bonjour,\n\nEspèces : {{reglement_sur_place}}\nAppelez le {{mon_telephone}}' }, { reglement_sur_place: '' }, PAGE);
    expect(c.texte.split('\n\n—')[0]).toBe('Bonjour,\n\nAppelez le 06 00 00 00 00');
  });
});

describe('lireMiseEnPage', () => {
  it('rien, ou du JSON abîmé : la mise en page par défaut', () => {
    expect(lireMiseEnPage(null)).toEqual(MISE_EN_PAGE_DEFAUT);
    expect(lireMiseEnPage('{pas du json')).toEqual(MISE_EN_PAGE_DEFAUT);
  });

  it('un champ invalide reprend sa valeur par défaut, les autres restent', () => {
    const lue = lireMiseEnPage(JSON.stringify({ couleur: 'red', lienAdresse: 'javascript:x', signatureNom: 'Florent', email: 'pas une adresse' }));
    expect(lue).toEqual({ ...MISE_EN_PAGE_DEFAUT, signatureNom: 'Florent' });
  });

  it('l’ancienne ligne unique des coordonnées se relit en IBAN et BIC séparés', () => {
    const lue = lireMiseEnPage(JSON.stringify({ coordonneesBancaires: 'IBAN FR7630006000011234567890189 · BIC AGRIFRPP' }));
    expect(lue.iban).toBe(IBAN);
    expect(lue.bic).toBe('AGRIFRPP');
    expect('coordonneesBancaires' in lue).toBe(false);
  });

  it('un IBAN saisi avant tout le reste l’emporte sur l’ancienne ligne', () => {
    expect(lireMiseEnPage(JSON.stringify({ iban: 'fr7630006000011234567890189', coordonneesBancaires: 'IBAN DE00' })).iban).toBe(IBAN);
  });
});

describe('IBAN et BIC', () => {
  it('la clé d’un IBAN se vérifie ; une faute de frappe est refusée', () => {
    expect(ibanValide(IBAN)).toBe(true);
    expect(ibanValide('FR76 3000 6000 0112 3456 7890 188')).toBe(false);
    expect(ibanValide('FR76')).toBe(false);
  });
  it('un BIC a 8 ou 11 signes', () => {
    expect(bicValide('AGRIFRPP')).toBe(true);
    expect(bicValide('AGRIFRPP882')).toBe(true);
    expect(bicValide('AGRI')).toBe(false);
  });
});

describe('les familles', () => {
  it('se lisent sur la clé du message', () => {
    expect(familleDuMessage('seance_confirmation')).toBe('rendez_vous');
    expect(familleDuMessage('questionnaire_accuse')).toBe('rendez_vous');
    expect(familleDuMessage('inscription_paiement_attente')).toBe('inscription');
    expect(familleDuMessage('evenement_infos')).toBe('inscription');
    expect(familleDuMessage('creneau_libere')).toBe('liberation');
    expect(familleDuMessage('autre')).toBeNull();
  });
});

describe('les contrastes (4,5:1 au moins)', () => {
  const lum = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const rapport = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort(); return (y + 0.05) / (x + 0.05); };

  it('le gris des noms et du pied, le texte, le bouton', () => {
    expect(rapport(COULEURS_COURRIEL.second, COULEURS_COURRIEL.page)).toBeGreaterThanOrEqual(4.5);
    expect(rapport(COULEURS_COURRIEL.second, COULEURS_COURRIEL.fiche)).toBeGreaterThanOrEqual(4.5);
    expect(rapport(COULEURS_COURRIEL.texte, COULEURS_COURRIEL.carte)).toBeGreaterThanOrEqual(4.5);
    expect(rapport('#FFFFFF', COULEURS_COURRIEL.encre)).toBeGreaterThanOrEqual(4.5);
  });

  it('chaque accent proposé, sur le fond pâle du pied', () => {
    for (const c of COULEURS_ACCENT) expect(rapport(c.valeur, COULEURS_COURRIEL.page), c.nom).toBeGreaterThanOrEqual(4.5);
  });
});

describe('la règle des valeurs vides (lot 07)', () => {
  it('une ligne qui porte un champ vide disparaît tout entière ; un champ inconnu reste visible', async () => {
    const { retirerLignesVides } = await import('../src/courriel.ts');
    const gabarit = 'Montant : {{montant}}.\nPar carte : {{lien_paiement}}\nPar virement : {{coordonnees_bancaires}}\n{{reglement_sur_place}}\n{{inconnu}}';
    expect(retirerLignesVides(gabarit, { montant: '80 €', lien_paiement: '', coordonnees_bancaires: 'IBAN', reglement_sur_place: '' }))
      .toBe('Montant : {{montant}}.\nPar virement : {{coordonnees_bancaires}}\n{{inconnu}}');
  });
});
