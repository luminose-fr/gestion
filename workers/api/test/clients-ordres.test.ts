/**
 * Les ordres, leur remise directe (Gmail, v3.19 — SPEC §14.6, §14.6.9) et le
 * passage planifié (§14.7 ; règle 9). `fetch` est simulé : aucun appel réseau.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestD1 } from './helpers/d1';
import { compter, MAINTENANT, MINUTE, HEURE } from './helpers/clients';
import { envPortes, executer, ficheEssai, seanceEssai, jetonDe, envoiComplet } from './helpers/portes';
import { relierGoogle, simulerServices, brancherBrevo, COMPTE_GOOGLE, CLE_BREVO } from './helpers/services';
import { envoyerSms } from '../src/clients/brevo';
import { inscrireMessagesSeance } from '../src/clients/messages-seances';
import { questionnaire } from '../src/clients/portes/publique';
import { releverLesOrdres, composer } from '../src/clients/ordres';
import { composerMime, enTete } from '../src/clients/gmail';
import { confirmation } from '../src/clients/portes/service';
import { passer } from '../src/clients/passage';
import { DECLENCHEURS } from '../src/declencheurs';
import { resoudre } from '../scripts/configuration';
import worker from '../src/index';

const DETOURNEMENT = 'detournement.recette@example.org';
const JETON_MAKE = 'jeton-de-service-de-test';
const empreinte = async (t: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((o) => o.toString(16).padStart(2, '0')).join('');

let env: any;
let base: TestD1;
let services: ReturnType<typeof simulerServices>;
const gmail = () => services.vers('gmail.googleapis.com');

beforeEach(async () => {
  ({ env, base } = envPortes({
    ENVIRONNEMENT: 'recette', DETOURNEMENT_EMAIL: DETOURNEMENT, SERVICE_JETON_EMPREINTE: await empreinte(JETON_MAKE),
  }));
  relierGoogle(env);
  executer(base, `INSERT INTO messages_modeles (id, cle, canal, version, objet, corps, created_at, updated_at)
    VALUES ('m1', 'questionnaire_accuse', 'email', 1, 'Accusé d''essai pour {{prenom}}', 'Texte d''essai — accusé de réception, {{prenom}}.

Second paragraphe <d''essai>.', 0, 0)`);
  services = simulerServices();
});
afterEach(() => vi.unstubAllGlobals());

/** Un questionnaire reçu : un ordre `prevu`. Rend l'identifiant de l'ordre. */
const unOrdre = async (identite?: Record<string, unknown>) => {
  await questionnaire(env, envoiComplet(identite ? { identite } : {}), MAINTENANT);
  return String(base.query("SELECT id FROM ordres WHERE sorte = 'message.email' ORDER BY created_at DESC, rowid DESC")[0].id);
};
const ordre = (id: string) => base.query('SELECT * FROM ordres WHERE id = ?', id)[0] as any;
const alertes = (sorte: string) => compter(base, 'alertes', 'sorte = ?', sorte);
const relever = (e = env, maintenant = MAINTENANT, limite?: number) => releverLesOrdres(e, maintenant, limite);

describe('remettre : ce qu’il faut avant tout appel', () => {
  it.each([
    ['sans connexion Google', (e: any) => ({ ...e, DB: undefined }), 'google_non_relie'],
    ['hors production sans détournement', (e: any) => ({ ...e, DETOURNEMENT_EMAIL: undefined }), 'detournement_absent'],
    ['détournement qui n’est pas une adresse', (e: any) => ({ ...e, DETOURNEMENT_EMAIL: 'florent' }), 'detournement_absent'],
    ['détournement qui n’est pas unique', (e: any) => ({ ...e, DETOURNEMENT_EMAIL: `${DETOURNEMENT}, autre@example.org` }), 'detournement_absent'],
  ])('%s : l’ordre reste prévu, rien n’est appelé', async (_nom, changer, raison) => {
    const id = await unOrdre();
    expect(await relever(changer(env))).toMatchObject({ examines: 0, remis: 0, attente: raison });
    expect(services.appels).toEqual([]);
    expect(ordre(id)).toMatchObject({ etat: 'prevu', tentatives: 0 });
  });

  it('une connexion Google d’avant le 09/12, sans le droit d’envoyer : en attente, rien n’est appelé', async () => {
    relierGoogle(env, { gmail: false });
    const id = await unOrdre();
    expect(await relever()).toMatchObject({ remis: 0, attente: 'gmail_droit_absent' });
    expect(services.appels).toEqual([]);
    expect(ordre(id).etat).toBe('prevu');
  });
});

describe('remettre : le message composé au départ, et détourné hors production', () => {
  it('recette : le destinataire est celui du détournement, l’objet préfixé, et l’ordre fait', async () => {
    const id = await unOrdre({ prenom: 'Zoé', nom: 'Essai', email: 'zoe.essai@example.org' });
    expect(await relever()).toMatchObject({ examines: 1, remis: 1 });
    expect(gmail()).toHaveLength(1);
    expect(gmail()[0].url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    expect((gmail()[0].init.headers as Record<string, string>).Authorization).toBe('Bearer acces-de-test');
    const [m] = services.emails();
    expect(m.destinataire).toEqual({ nom: 'Zoé Essai', email: DETOURNEMENT });
    expect(m.objet).toBe("[Recette] Accusé d'essai pour Zoé");
    // Le texte, à plat, puis le pied : qui écrit, et pourquoi on reçoit ce message.
    expect(m.texte).toMatch(/^Texte d'essai — accusé de réception, Zoé\.\n\nSecond paragraphe <d'essai>\.\n\n—\nFlorent Jaouali\n[\s\S]*parce que vous avez pris rendez-vous\.$/);
    expect(m.html).toContain('<!DOCTYPE html>');
    // Le gabarit commun habille les paragraphes de Florent, échappés.
    expect(m.html).toContain(">Texte d&#39;essai — accusé de réception, Zoé.</p>");
    expect(m.html).toContain('>Second paragraphe &lt;d&#39;essai&gt;.</p>');
    expect(m.mime).not.toContain('zoe.essai@example.org');
    // Sans nom d'expéditeur réglé : pas de From, Gmail écrit sous le nom du compte.
    expect(m.de).toBeNull();
    expect(m.repondreA).toBeNull();
    expect(ordre(id)).toMatchObject({ etat: 'fait', tentatives: 1, confie_le: MAINTENANT, termine_le: MAINTENANT, premiere_remise_le: MAINTENANT, resultat: '{"identifiant_externe":"gmail-1"}' });
  });

  it('ENVIRONNEMENT absent : on détourne', async () => {
    await unOrdre();
    await relever({ ...env, ENVIRONNEMENT: undefined });
    expect(services.emails()[0].destinataire.email).toBe(DETOURNEMENT);
  });

  it('production : le vrai destinataire, sans préfixe', async () => {
    await unOrdre();
    await relever({ ...env, ENVIRONNEMENT: 'production', DETOURNEMENT_EMAIL: undefined });
    expect(services.emails()[0].destinataire).toEqual({ nom: 'Émilie Martin', email: 'emilie.martin@example.org' });
    expect(services.emails()[0].objet).not.toMatch(/Recette/);
  });

  it('la mise en page réglée habille le message, et donne l’expéditeur et l’adresse de réponse', async () => {
    executer(base, `INSERT INTO messages_modeles (id, cle, canal, version, objet, corps, created_at, updated_at)
      VALUES ('p1', 'mise_en_page', 'email', 1, NULL, '{"couleur":"#335B3E","signatureNom":"Florent","signatureTitre":"Titre réglé","mention":"","lienTexte":"luminose.fr","lienAdresse":"https://www.luminose.fr","expediteurNom":"Florent Jaouali · Luminose","repondreA":"reponses@example.org"}', 0, 0)`);
    await unOrdre();
    await relever();
    const [m] = services.emails();
    expect(m.html).toContain('Titre réglé');
    expect(m.html).toMatch(/font-style:italic;[^"]*color:#335B3E">Florent</);
    expect(m.de).toBe(`Florent Jaouali · Luminose <${COMPTE_GOOGLE}>`);
    expect(m.repondreA).toBe('reponses@example.org');
  });

  it('une valeur insérée est échappée dans le HTML', () => {
    const { html } = composer({ objet: 'O', corps: 'Bonjour {{prenom}}' }, { prenom: '<b>Zoé</b>' });
    expect(html).toContain('>Bonjour &lt;b&gt;Zoé&lt;/b&gt;</p>');
    expect(html).not.toContain('<b>Zoé');
  });

  it('le message MIME : en-têtes encodés, texte puis HTML, rien sur une ligne de plus de 76 signes', () => {
    const mime = composerMime({
      a: { nom: 'Zoé Été', email: 'zoe@example.org' }, objet: 'Votre rendez-vous de lundi — à très bientôt, et merci pour votre confiance',
      texte: 'Texte é'.repeat(40), html: '<p>é</p>'.repeat(40),
    }, COMPTE_GOOGLE, 'frontiere');
    expect(mime).toMatch(/^To: =\?UTF-8\?B\?[^?]+\?= <zoe@example.org>\r\n/);
    expect(mime).not.toMatch(/^From:/m);
    expect(mime.indexOf('text/plain')).toBeLessThan(mime.indexOf('text/html'));
    for (const ligne of mime.split('\r\n')) expect(ligne.length).toBeLessThanOrEqual(80);
    expect(enTete('Simple')).toBe('Simple');
    expect(enTete('a\r\nBcc: x@example.org')).toBe('a Bcc: x@example.org');
  });

  it('sans modèle : l’ordre reste prévu, une alerte modele_absent, une seule', async () => {
    executer(base, 'DELETE FROM messages_modeles');
    const id = await unOrdre();
    await relever();
    await relever();
    expect(gmail()).toEqual([]);
    expect(ordre(id).etat).toBe('prevu');
    expect(base.query("SELECT objet_type, objet_id FROM alertes WHERE sorte = 'modele_absent'")).toEqual([{ objet_type: 'modele', objet_id: 'questionnaire_accuse' }]);
  });

  it('l’objet a disparu : l’ordre est annulé, rien n’est appelé', async () => {
    const id = await unOrdre();
    executer(base, 'DELETE FROM questionnaires');
    await relever();
    expect(services.appels).toEqual([]);
    expect(ordre(id)).toMatchObject({ etat: 'annule', motif: 'objet_absent' });
  });
});

describe('remettre : une fois, et l’issue de la réponse', () => {
  it('fait : jamais renvoyé, ni par un second passage, ni plus tard', async () => {
    const id = await unOrdre();
    await relever();
    await relever(env, MAINTENANT + 15 * MINUTE);
    await relever(env, MAINTENANT + 2 * HEURE);
    expect(gmail()).toHaveLength(1);
    expect(ordre(id).etat).toBe('fait');
  });

  it('deux passages simultanés : un seul appel', async () => {
    const id = await unOrdre();
    await Promise.all([relever(), relever()]);
    expect(gmail()).toHaveLength(1);
    expect(ordre(id)).toMatchObject({ etat: 'fait', tentatives: 1 });
    expect(alertes('borne_atteinte')).toBe(0);
  });

  it('passagère (429, 5xx) : de nouveau prévu, réessayé au passage suivant ; à la borne, l’échec et son alerte', async () => {
    services = simulerServices({ 'gmail.googleapis.com': 503 });
    const id = await unOrdre();
    await relever();
    expect(ordre(id)).toMatchObject({ etat: 'prevu', tentatives: 1, motif: 'passagere_gmail_503' });
    for (let i = 2; i <= 4; i++) {
      await relever(env, MAINTENANT + i * MINUTE);
      expect(ordre(id)).toMatchObject({ etat: 'prevu', tentatives: i });
    }
    await relever(env, MAINTENANT + 5 * MINUTE);
    expect(gmail()).toHaveLength(5);
    expect(ordre(id)).toMatchObject({ etat: 'echec', motif: 'trop_de_tentatives', premiere_remise_le: MAINTENANT });
    expect(alertes('message_echec')).toBe(1);
  });

  it('un réseau coupé avant toute réponse : passager ; rien dans les journaux', async () => {
    const journal = vi.spyOn(console, 'warn').mockImplementation(() => {});
    services = simulerServices({ 'gmail.googleapis.com': () => { throw new TypeError('réseau coupé vers zoe@example.org'); } });
    const id = await unOrdre();
    await relever();
    expect(ordre(id)).toMatchObject({ etat: 'prevu', motif: 'reseau_gmail' });
    expect(journal).not.toHaveBeenCalled();
    journal.mockRestore();
  });

  it('un délai dépassé : on ne sait pas s’il est parti — l’échec, jamais renvoyé', async () => {
    services = simulerServices({ 'gmail.googleapis.com': () => { throw new DOMException('délai', 'TimeoutError'); } });
    const id = await unOrdre();
    await relever();
    await relever(env, MAINTENANT + HEURE);
    expect(gmail()).toHaveLength(1);
    expect(ordre(id)).toMatchObject({ etat: 'echec', motif: 'delai_gmail' });
    expect(alertes('message_echec')).toBe(1);
  });

  it('un refus (400) : l’échec, son motif, son alerte', async () => {
    services = simulerServices({ 'gmail.googleapis.com': 400 });
    const id = await unOrdre();
    await relever();
    expect(ordre(id)).toMatchObject({ etat: 'echec', motif: 'refus_gmail_400' });
    expect(alertes('message_echec')).toBe(1);
  });

  it('l’accès refusé (403, ou la connexion expirée) : le canal attend, l’ordre repart intact, l’alerte s’ouvre puis se résout', async () => {
    services = simulerServices({ 'oauth2.googleapis.com': 400 });
    const [a, b] = [await unOrdre(), await unOrdre()];
    const bilan = await relever();
    expect(bilan).toMatchObject({ remis: 0, canaux: { email: 'acces_refuse' } });
    // Un seul essai : le canal en attente, le second ordre n'est pas tenté.
    expect(services.vers('oauth2')).toHaveLength(1);
    for (const id of [a, b]) expect(ordre(id)).toMatchObject({ etat: 'prevu', tentatives: 0, premiere_remise_le: null });
    expect(base.query("SELECT objet_type, objet_id FROM alertes WHERE sorte = 'canal_en_attente' AND resolue_le IS NULL")).toEqual([{ objet_type: 'canal', objet_id: 'email' }]);
    services = simulerServices({ 'gmail.googleapis.com': 403 });
    await relever(env, MAINTENANT + MINUTE);
    expect([ordre(a), ordre(b)].map((o) => [o.etat, o.tentatives, o.motif]).sort()).toEqual([['prevu', 0, null], ['prevu', 0, 'acces_gmail_403']].sort());
    // Florent s'est reconnecté.
    services = simulerServices();
    await relever(env, MAINTENANT + 2 * MINUTE);
    for (const id of [a, b]) expect(ordre(id).etat).toBe('fait');
    expect(compter(base, 'alertes', "sorte = 'canal_en_attente' AND resolue_le IS NULL")).toBe(0);
  });

  it('pris et jamais écrit (le Worker interrompu) : l’échec après le délai, jamais renvoyé', async () => {
    const id = await unOrdre();
    executer(base, `UPDATE ordres SET etat = 'en_cours', tentatives = 1, confie_le = ${MAINTENANT} WHERE id = '${id}'`);
    await relever(env, MAINTENANT + 14 * MINUTE);
    expect(ordre(id).etat).toBe('en_cours');
    await relever(env, MAINTENANT + 15 * MINUTE);
    expect(ordre(id)).toMatchObject({ etat: 'echec', motif: 'issue_inconnue' });
    expect(gmail()).toEqual([]);
    expect(alertes('message_echec')).toBe(1);
  });

  it('la limite d’un passage est tenue', async () => {
    for (let i = 0; i < 4; i++) await unOrdre();
    expect(await relever(env, MAINTENANT, 3)).toMatchObject({ examines: 3, remis: 3 });
    expect(await relever(env, MAINTENANT, 3)).toMatchObject({ examines: 1, remis: 1 });
  });
});

describe('les SMS, par Brevo (§14.6.9)', () => {
  const smsDe = () => base.query("SELECT * FROM ordres WHERE sorte = 'message.sms' AND modele_cle = 'seance_confirmation'")[0] as any;
  const brevo = () => services.vers('api.brevo.com/v3/transactionalSMS/send');
  beforeEach(async () => {
    env.DETOURNEMENT_SMS = '+33639980099';
    ficheEssai(base, 'c-sms', { prenom: 'Zoé', nom: 'Essai', nom_recherche: 'zoe essai', telephone: '06 39 98 00 01' });
    seanceEssai(base, 's-sms', 'c-sms', MAINTENANT + 4 * 24 * HEURE);
    await inscrireMessagesSeance(base as unknown as D1Database, 's-sms', MAINTENANT);
  });

  it('sans clé Brevo : les SMS attendent, rien n’est appelé, les e-mails partent', async () => {
    await unOrdre();
    expect(await relever()).toMatchObject({ canaux: { sms: 'brevo_cle_absente' } });
    expect(brevo()).toEqual([]);
    expect(smsDe().etat).toBe('prevu');
    expect(gmail()).toHaveLength(1);
  });

  it('sans nom d’expéditeur dans la mise en page : en attente aussi', async () => {
    brancherBrevo(env, base, '');
    expect(await relever()).toMatchObject({ canaux: { sms: 'sms_expediteur_absent' } });
    expect(brevo()).toEqual([]);
  });

  it('hors production sans numéro de détournement : en attente', async () => {
    brancherBrevo(env, base);
    env.DETOURNEMENT_SMS = undefined;
    expect(await relever()).toMatchObject({ canaux: { sms: 'detournement_absent' } });
    expect(brevo()).toEqual([]);
  });

  it('recette : le numéro du détournement, le texte préfixé ; l’ordre fait, l’identifiant de Brevo gardé', async () => {
    brancherBrevo(env, base);
    await relever();
    expect(brevo()).toHaveLength(1);
    expect(brevo()[0].corps).toMatchObject({ sender: 'Luminose', recipient: '33639980099', type: 'transactional', unicodeEnabled: false });
    expect(brevo()[0].corps.content).toMatch(/^\[Recette\] Bonjour Zoé/);
    expect(JSON.stringify(brevo()[0].corps)).not.toContain('33639980001');
    expect(smsDe()).toMatchObject({ etat: 'fait', resultat: expect.stringMatching(/"identifiant_externe":"\d+"/) });
  });

  it('production : le vrai numéro, sans préfixe', async () => {
    brancherBrevo(env, base);
    await relever({ ...env, ENVIRONNEMENT: 'production', DETOURNEMENT_EMAIL: undefined, DETOURNEMENT_SMS: undefined });
    expect(brevo()[0].corps.recipient).toBe('33639980001');
    expect(brevo()[0].corps.content).toMatch(/^Bonjour Zoé/);
  });

  it('un texte hors de l’alphabet GSM part en Unicode, sans perdre ses accents', async () => {
    await envoyerSms(CLE_BREVO, { expediteur: 'Luminose', telephone: '+33600000000', texte: 'Cœur à cœur' });
    expect(brevo()[0].corps).toMatchObject({ content: 'Cœur à cœur', unicodeEnabled: true });
  });

  it('la clé refusée (401) : le canal SMS attend, l’ordre repart intact ; les e-mails, eux, partent', async () => {
    brancherBrevo(env, base);
    services = simulerServices({ 'api.brevo.com': 401 });
    await unOrdre();
    expect(await relever()).toMatchObject({ canaux: { sms: 'acces_refuse' } });
    expect(smsDe()).toMatchObject({ etat: 'prevu', tentatives: 0, motif: 'acces_brevo_401' });
    expect(base.query("SELECT objet_id FROM alertes WHERE sorte = 'canal_en_attente' AND resolue_le IS NULL")).toEqual([{ objet_id: 'sms' }]);
    expect(gmail()).toHaveLength(1);
  });

  it('deux passages simultanés : un seul SMS', async () => {
    brancherBrevo(env, base);
    await Promise.all([relever(), relever()]);
    expect(brevo()).toHaveLength(1);
  });
});

describe('la borne des e-mails du jour', () => {
  beforeEach(() => executer(base, `UPDATE reglages SET valeur = 2 WHERE cle = 'emails_max_jour'`));

  it('compte les premières remises ; au-delà, l’ordre attend avec une alerte, et part vingt-quatre heures plus tard', async () => {
    const ids = [await unOrdre(), await unOrdre(), await unOrdre()];
    await relever();
    expect(gmail()).toHaveLength(2);
    const [c] = ids.filter((id) => ordre(id).etat === 'prevu');
    expect(ordre(c)).toMatchObject({ etat: 'prevu', tentatives: 0 });
    expect(alertes('borne_atteinte')).toBe(1);
    await relever(env, MAINTENANT + 15 * MINUTE);
    expect(ordre(c).etat).toBe('prevu');
    await relever(env, MAINTENANT + 24 * HEURE + MINUTE);
    expect(ordre(c).etat).toBe('fait');
  });

  it('sa dernière place ne se prend pas à deux', async () => {
    executer(base, `UPDATE reglages SET valeur = 1 WHERE cle = 'emails_max_jour'`);
    await unOrdre();
    await unOrdre();
    await Promise.all([relever(), relever()]);
    expect(gmail()).toHaveLength(1);
    expect(compter(base, 'ordres', 'premiere_remise_le IS NOT NULL')).toBe(1);
  });
});

describe('confirmer (contrat §4.2)', () => {
  const confirmer = (envoi: unknown, autorisation: string | null = `Bearer ${JETON_MAKE}`) => confirmation(env, autorisation, envoi, MAINTENANT + MINUTE);
  // Un ordre remis à Make, qui attendait sa confirmation (la porte de service vit jusqu'au lot 8).
  const confie = async () => { const id = await unOrdre(); executer(base, `UPDATE ordres SET etat = 'en_cours', tentatives = 1, confie_le = ${MAINTENANT} WHERE id = '${id}'`); return id; };

  it('fait → fait, le résultat gardé, la commande de service écrite', async () => {
    const id = await confie();
    expect(await confirmer({ ordre: id, issue: 'fait', resultat: { identifiant_externe: 'essai-envoi-1' } })).toEqual({ ok: true });
    expect(ordre(id)).toMatchObject({ etat: 'fait', termine_le: MAINTENANT + MINUTE, resultat: '{"identifiant_externe":"essai-envoi-1"}' });
    expect(base.query("SELECT porte, cle, sorte, objet_id FROM commandes WHERE porte = 'service'")).toEqual([
      { porte: 'service', cle: id, sorte: 'confirmation', objet_id: id },
    ]);
  });

  it('en double : sans effet', async () => {
    const id = await confie();
    await confirmer({ ordre: id, issue: 'fait' });
    const avant = ordre(id);
    expect(await confirmer({ ordre: id, issue: 'fait' })).toEqual({ ok: true });
    expect(ordre(id)).toEqual(avant);
    expect(compter(base, 'commandes', "porte = 'service'")).toBe(1);
    expect(compter(base, 'alertes')).toBe(1); // le questionnaire à rapprocher, et lui seul
  });

  it('contraire : une alerte, l’ordre inchangé, { ok: true }', async () => {
    const id = await confie();
    await confirmer({ ordre: id, issue: 'fait' });
    expect(await confirmer({ ordre: id, issue: 'echec', motif: 'adresse_refusee' })).toEqual({ ok: true });
    expect(ordre(id).etat).toBe('fait');
    expect(alertes('confirmation_contraire')).toBe(1);
  });

  it('un échec : l’ordre en échec, son motif, son alerte', async () => {
    const id = await confie();
    expect(await confirmer({ ordre: id, issue: 'echec', motif: 'adresse_refusee' })).toEqual({ ok: true });
    expect(ordre(id)).toMatchObject({ etat: 'echec', motif: 'adresse_refusee' });
    expect(alertes('message_echec')).toBe(1);
  });

  it('un échec sans motif : invalide', async () => {
    const id = await confie();
    expect(await confirmer({ ordre: id, issue: 'echec' })).toEqual({ ok: false, motif: 'invalide', champs: ['motif'] });
    expect(ordre(id).etat).toBe('en_cours');
  });

  it('un ordre jamais confié, ou annulé : invalide, et sa clé n’est pas consommée', async () => {
    const id = await unOrdre();
    expect(await confirmer({ ordre: id, issue: 'fait' })).toEqual({ ok: false, motif: 'invalide', champs: ['ordre'] });
    expect(compter(base, 'commandes', "porte = 'service'")).toBe(0);
    executer(base, `UPDATE ordres SET etat = 'en_cours', tentatives = 1 WHERE id = '${id}'`);
    expect(await confirmer({ ordre: id, issue: 'fait' })).toEqual({ ok: true });
    executer(base, `UPDATE ordres SET etat = 'annule' WHERE id = '${id}'`);
    const autre = await unOrdre();
    executer(base, `UPDATE ordres SET etat = 'annule' WHERE id = '${autre}'`);
    expect(await confirmer({ ordre: autre, issue: 'fait' })).toEqual({ ok: false, motif: 'invalide', champs: ['ordre'] });
    expect(await confirmer({ ordre: 'ordre-inconnu', issue: 'fait' })).toEqual({ ok: false, motif: 'invalide', champs: ['ordre'] });
  });

  it('le jeton de service : absent, faux, sans empreinte posée → refusé, et rien n’est lu', async () => {
    const id = await confie();
    const avant = ordre(id);
    expect(await confirmer({ ordre: id, issue: 'fait' }, null)).toEqual({ autorisation: 'refusee' });
    expect(await confirmer({ ordre: id, issue: 'fait' }, 'Bearer faux')).toEqual({ autorisation: 'refusee' });
    expect(await confirmer({ ordre: id, issue: 'fait' }, JETON_MAKE)).toEqual({ autorisation: 'refusee' });
    expect(await confirmation({ ...env, SERVICE_JETON_EMPREINTE: undefined }, `Bearer ${JETON_MAKE}`, { ordre: id, issue: 'fait' }, MAINTENANT))
      .toEqual({ autorisation: 'refusee' });
    expect(ordre(id)).toEqual(avant);
  });
});

describe('le passage planifié', () => {
  it('sans CLIENTS : ne fait rien, ne lève rien', async () => {
    expect(await passer({ PORTES_SECRET: 'x' } as any, MAINTENANT)).toBeNull();
  });

  it('relève les ordres, reprend une fiche jamais complétée, purge les vieux reçus', async () => {
    ficheEssai(base, 'c1');
    seanceEssai(base, 's1', 'c1');
    // `suite` n'est jamais jouée : le Worker s'est arrêté.
    await questionnaire(env, envoiComplet({ reference: await jetonDe('s1') }), MAINTENANT);
    expect(base.query('SELECT ville FROM clients')[0].ville).toBeNull();
    const bilan = await passer(env, MAINTENANT + 721 * HEURE);
    expect(bilan).toMatchObject({ ordres: { remis: 1 }, fiches: 1, purgees: 1 });
    expect(base.query('SELECT ville FROM clients')[0].ville).toBe('Toulouse');
    expect(await passer(env, MAINTENANT + 722 * HEURE)).toMatchObject({ fiches: 0, purgees: 0 });
  });

  it('le gestionnaire scheduled distingue ses déclencheurs : la veille ne relève pas les ordres', async () => {
    await unOrdre();
    const attente: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => attente.push(p) } as any;
    // Le gestionnaire lit l'horloge : la mettre à l'heure des ordres.
    vi.useFakeTimers({ now: MAINTENANT + MINUTE, toFake: ['Date'] });
    worker.scheduled({ cron: DECLENCHEURS.veille } as any, { ...env, DB: undefined }, { waitUntil: (p: Promise<unknown>) => p.catch(() => {}) } as any);
    expect(gmail()).toHaveLength(0);
    worker.scheduled({ cron: DECLENCHEURS.passage } as any, env, ctx);
    await Promise.all(attente);
    vi.useRealTimers();
    // L'accusé à la personne ; l'alerte de Florent part aussi, par le même passage.
    expect(services.emails().map((m) => m.objet).sort()).toEqual(["[Recette] Accusé d'essai pour Émilie", '[Recette] Questionnaire de santé reçu : Émilie Martin']);
  });

  it('wrangler.toml ne déclare que des déclencheurs nommés ; la production garde la seule veille', () => {
    const source = readFileSync(join(import.meta.dirname, '..', 'wrangler.toml'), 'utf8');
    const connus = Object.values(DECLENCHEURS) as string[];
    for (const nom of [null, 'recette', 'local']) {
      for (const cron of resoudre(source, nom).crons) expect(connus, `${nom} : ${cron}`).toContain(cron);
    }
    expect(resoudre(source, null).crons).toEqual([DECLENCHEURS.veille]);
    expect(resoudre(source, 'recette').crons).toEqual([DECLENCHEURS.passage]);
  });
});
