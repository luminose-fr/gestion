/**
 * Le gabarit des e-mails : ce que la personne reçoit, et ce que l'aperçu de la
 * console montre — la même fonction, donc les mêmes garanties.
 */
import { describe, it, expect } from 'vitest';
import { composerCourriel, lireMiseEnPage, MISE_EN_PAGE_DEFAUT } from '../src/courriel.ts';

const modele = {
  objet: 'Votre rendez-vous du {{quand}}',
  corps: 'Bonjour {{prenom}},\n\nVotre séance est confirmée pour le {{quand}}.\nÀ bientôt.\n\n{{questionnaire}}',
};
const valeurs = { prenom: 'Camille', quand: 'lundi 7 décembre à 9 h 30', questionnaire: 'Le questionnaire : https://luminose.fr/#r=abc.' };

describe('composerCourriel', () => {
  it('habille le texte : un document complet, le logo, la signature', () => {
    const { html } = composerCourriel(modele, valeurs);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('luminose-logo-hz@2x.png');
    expect(html).toContain('Psychopraticien transpersonnel');
    expect(html).not.toMatch(/hypnoth[ée]rapeute/i);
  });

  it('un paragraphe par bloc, un retour à la ligne dans un bloc', () => {
    const { html } = composerCourriel(modele, valeurs);
    expect(html.match(/<p style=/g)).toHaveLength(3);
    expect(html).toContain('lundi 7 décembre à 9 h 30.<br>À bientôt.');
  });

  it('remplit l’objet et le texte brut sans rien échapper', () => {
    const r = composerCourriel({ objet: 'Pour {{prenom}}', corps: 'Bonjour {{prenom}}' }, { prenom: 'Zoé & Léa' });
    expect(r.objet).toBe('Pour Zoé & Léa');
    expect(r.texte).toBe('Bonjour Zoé & Léa');
  });

  it('échappe toute valeur insérée dans le HTML, et le texte de Florent aussi', () => {
    const { html } = composerCourriel({ objet: '<i>', corps: '<script>x</script> {{prenom}}' }, { prenom: '<b>Zoé</b>' });
    expect(html).not.toContain('<b>Zoé');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;b&gt;Zoé&lt;/b&gt;');
  });

  it('une adresse devient un lien, sans la ponctuation qui la suit', () => {
    const { html } = composerCourriel(modele, valeurs);
    expect(html).toContain('<a href="https://luminose.fr/#r=abc"');
    expect(html).toContain('https://luminose.fr/#r=abc</a>.');
  });

  it('un champ inconnu reste visible plutôt que de disparaître', () => {
    expect(composerCourriel({ objet: 'O', corps: 'Bonjour {{inconnu}}' }, {}).html).toContain('Bonjour {{inconnu}}');
  });

  it('l’aperçu de la boîte de réception est la première phrase', () => {
    expect(composerCourriel(modele, valeurs).html).toMatch(/display:none[^>]*>Bonjour Camille,<\/div>/);
  });

  it('la mise en page réglée remplace la signature et l’accent ; une ligne vide disparaît', () => {
    const { html } = composerCourriel(modele, valeurs, { ...MISE_EN_PAGE_DEFAUT, signatureTitre: 'Titre <réglé>', couleur: '#335B3E', mention: '' });
    expect(html).toContain('Titre &lt;réglé&gt;');
    expect(html).toContain('border-top:4px solid #335B3E');
    expect(html).not.toContain('Psychopraticien');
  });
});

describe('lireMiseEnPage', () => {
  it('rien, ou du JSON abîmé : la mise en page par défaut', () => {
    expect(lireMiseEnPage(null)).toEqual(MISE_EN_PAGE_DEFAUT);
    expect(lireMiseEnPage('{pas du json')).toEqual(MISE_EN_PAGE_DEFAUT);
  });

  it('un champ invalide reprend sa valeur par défaut, les autres restent', () => {
    const lue = lireMiseEnPage(JSON.stringify({ couleur: 'red', lienAdresse: 'javascript:x', signatureNom: 'Florent' }));
    expect(lue).toEqual({ ...MISE_EN_PAGE_DEFAUT, signatureNom: 'Florent' });
  });
});
