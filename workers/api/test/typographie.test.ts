import { describe, expect, it } from 'vitest';
import { typographier, typographierHtml } from '../src/typographie';
import { composerMime } from '../src/clients/gmail';

const F = '\u202F';
const N = '\u00A0';

describe('typographie française des e-mails', () => {
  it('rend insécables les espaces avant ? ! ; :', () => {
    expect(typographier('Envie de comprendre comment tout commence ?')).toBe(`Envie de comprendre comment tout commence${F}?`);
    expect(typographier('Merci ! À bientôt ; Florent')).toBe(`Merci${F}! À bientôt${F}; Florent`);
    expect(typographier('Date : lundi')).toBe(`Date${N}: lundi`);
  });

  it('garde les guillemets, les montants, les milliers et les heures d\'un bloc', () => {
    expect(typographier('« Prendre rendez-vous »')).toBe(`«${N}Prendre rendez-vous${N}»`);
    expect(typographier('35 €, 20 %, 5 000 €')).toBe(`35${N}€, 20${N}%, 5${N}000${N}€`);
    expect(typographier('à 11 h 00')).toBe(`à 11${N}h${N}00`);
  });

  it('écrit « 1er » le premier du mois, et lui seul', () => {
    expect(typographier('Lundi 1 février, le 21 mars, 1er août, 1 h')).toBe(`Lundi 1er février, le 21 mars, 1er août, 1${N}h`);
  });

  it('ne touche ni aux mots, ni à un texte sans espace concerné', () => {
    expect(typographier('https://luminose.fr/a?b=1')).toBe('https://luminose.fr/a?b=1');
    expect(typographier('Bonjour Florent, voici le lien.')).toBe('Bonjour Florent, voici le lien.');
  });

  it('dans un HTML, ne change que le texte, pas les attributs ni le style', () => {
    const html = '<style>a { color : red; }</style><p title="a : b">Heure : <a href="x?y=1">11 h 00</a> !</p>';
    expect(typographierHtml(html)).toBe(`<style>a { color : red; }</style><p title="a : b">Heure${N}: <a href="x?y=1">11${N}h${N}00</a>${F}!</p>`);
  });

  it('s\'applique à l\'objet, au texte et au HTML de l\'e-mail envoyé', () => {
    const mime = composerMime({ a: { nom: 'A', email: 'a@exemple.fr' }, objet: 'Votre séance : lundi', html: '<p>Prêt ?</p>', texte: 'Prêt ?' }, null, 'f');
    const parties = mime.split('\r\n\r\n');
    const decode = (b: string) => decodeURIComponent(b.split('\r\n--')[0]!.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, '%$1'));
    expect(decode(parties[2]!)).toBe(`Prêt${F}?`);
    expect(decode(parties[3]!)).toBe(`<p>Prêt${F}?</p>`);
    expect(mime).not.toContain('Subject: Votre séance : lundi');
  });
});
