/**
 * La notification de Florent à chaque réservation du site (ordre
 * `notification.florent`, clients/notifications.ts). `fetch` est simulé :
 * aucun appel réseau. Identités fictives seulement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, LUNDI_9H30, HEURE, MINUTE } from './helpers/clients';
import { envPortes, executer, seanceEssai, nouvelleCle, envoiComplet, ficheEssai } from './helpers/portes';
import { reserver } from '../src/clients/portes/reservation';
import { releverLesNotifications, inscrireNotificationReservation, inscrireAlerteAnnulation, PEREMPTION_MS } from '../src/clients/notifications';
import { annulerSeance } from '../src/clients/decisions';
import { questionnaire } from '../src/clients/portes/publique';
import { inscrireMessagesSeance } from '../src/clients/messages-seances';
import { releverLesOrdres } from '../src/clients/ordres';
import { EN_TETE_SECRET_MAKE } from '../src/clients/ordres';
import { relierGoogle } from './helpers/services';
import { passer } from '../src/clients/passage';

const WEBHOOK = 'https://hook.example.org/essai-notification';
const LUNDI_ISO = '2027-01-11T09:30:00+01:00';

let env: any;
let base: TestD1;
let appels: { url: string; init: RequestInit; corps: any }[];

beforeEach(() => {
  ({ env, base } = envPortes({ ENVIRONNEMENT: 'recette', MAKE_WEBHOOK_NOTIFICATION_FLORENT: WEBHOOK, MAKE_SECRET: 'secret-make-de-test' }));
  appels = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    appels.push({ url: String(url), init, corps: JSON.parse(String(init.body)) });
    return new Response('Accepted', { status: 200 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const reservation = (champs: Record<string, unknown> = {}) => ({
  cle: nouvelleCle(), type: 'seance', debut: LUNDI_ISO,
  identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '+33 6 39 98 00 01' },
  conditions: { acceptees: true, version: 1 },
  ...champs,
});
const notifications = () => base.query("SELECT * FROM ordres WHERE sorte = 'notification.florent'") as any[];

describe('une réservation du site prévient Florent', () => {
  it('la notification part tout de suite, dans la suite : titre, texte court, secret en en-tête', async () => {
    const { reponse, suite } = await reserver(env, reservation(), MAINTENANT);
    expect(reponse).toMatchObject({ ok: true });
    await suite();
    const [o] = notifications();
    expect(o).toMatchObject({ etat: 'en_cours', tentatives: 1, objet_type: 'seance' });
    const notif = appels.filter((a) => a.url === WEBHOOK);
    expect(notif).toHaveLength(1);
    expect((notif[0].init.headers as Record<string, string>)[EN_TETE_SECRET_MAKE]).toBe('secret-make-de-test');
    // L'objet porte l'essentiel ; la phrase, qui ; le HTML, le gabarit des alertes (06/12/2026).
    expect(notif[0].corps).toEqual({
      ordre: o.id, type: 'notification.florent',
      titre: '[Recette] Nouvelle réservation : Séance, lun. 11 janv. à 9 h 30',
      texte: 'Émilie Martin a réservé : Séance, lundi 11 janvier à 9 h 30, sur place.',
      html: expect.stringContaining('Luminose · console'),
      canaux: { email: true, iphone: true },
    });
    const html = notif[0].corps.html as string;
    expect(html).toContain('>Nouvelle réservation</h1>');
    expect(html).toContain('>Émilie Martin</td>');
    // Le bouton ouvre la séance, pas l'accueil de la console.
    expect(html).toContain(`href="https://gestion-recette.luminose.fr/#agenda/${o.objet_id}"`);
    expect(html).toContain('>Ouvrir la séance</a>');
  });

  it('en production, le titre ne porte pas la marque de la recette', async () => {
    env.ENVIRONNEMENT = 'production';
    const { suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    const corps = appels.find((a) => a.url === WEBHOOK)?.corps;
    expect(corps.titre).toBe('Nouvelle réservation : Séance, lun. 11 janv. à 9 h 30');
    expect(corps.html).toContain('href="https://gestion.luminose.fr/#agenda/');
  });

  it('sans webhook : l’ordre est inscrit, rien n’est appelé, la réservation passe', async () => {
    env.MAKE_WEBHOOK_NOTIFICATION_FLORENT = undefined;
    const { reponse, suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    expect(reponse).toMatchObject({ ok: true });
    expect(appels.filter((a) => a.url === WEBHOOK)).toEqual([]);
    expect(notifications()[0]).toMatchObject({ etat: 'prevu', tentatives: 0 });
  });

  it('Make injoignable : la réservation n’en souffre pas, le passage représentera', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('réseau'); }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { reponse, suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    expect(reponse).toMatchObject({ ok: true });
    expect(notifications()[0]).toMatchObject({ etat: 'en_cours', tentatives: 1 });
  });
});

describe('le passage : filet, relance, péremption', () => {
  it('une notification prévue part au passage ; rejouée, l’inscription ne double rien', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    await passer(env, MAINTENANT + MINUTE);
    expect(notifications()).toHaveLength(1);
    expect(appels.filter((a) => a.url === WEBHOOK)).toHaveLength(1);
    // Une seconde passe, avant le délai de relance : rien de plus.
    await passer(env, MAINTENANT + 2 * MINUTE);
    expect(appels.filter((a) => a.url === WEBHOOK)).toHaveLength(1);
  });

  it('confiée sans confirmation : représentée après le délai, dans la limite des tentatives', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    executer(base, "UPDATE reglages SET valeur = 2 WHERE cle = 'ordre_tentatives_max'");
    await releverLesNotifications(env, MAINTENANT);
    await releverLesNotifications(env, MAINTENANT + 16 * MINUTE);
    await releverLesNotifications(env, MAINTENANT + 32 * MINUTE);
    expect(appels).toHaveLength(2);
    expect(notifications()[0]).toMatchObject({ etat: 'en_cours', tentatives: 2 });
  });

  it('périmée : annulée, jamais remise — le webhook posé plus tard ne déverse pas l’arriéré', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    expect(await releverLesNotifications(env, MAINTENANT + PEREMPTION_MS + MINUTE)).toMatchObject({ remises: 0, annulees: 1 });
    expect(appels).toEqual([]);
    expect(notifications()[0]).toMatchObject({ etat: 'annule', motif: 'perimee' });
  });

  it('la séance annulée entre-temps : la notification tombe', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    executer(base, "UPDATE seances SET statut = 'annulee' WHERE id = 's1'");
    await releverLesNotifications(env, MAINTENANT + HEURE);
    expect(appels).toEqual([]);
    expect(notifications()[0]).toMatchObject({ etat: 'annule', motif: 'seance_changee' });
  });
});

describe('les alertes de Florent, réglables par évènement (§14.6.4)', () => {
  it('le réglage se lit au départ : 1 → e-mail seul ; 0 → l’alerte tombe sans appel', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    seanceEssai(base, 's2', null, LUNDI_9H30 + 2 * HEURE);
    executer(base, "UPDATE reglages SET valeur = 1 WHERE cle = 'alerte_reservation'");
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    await releverLesNotifications(env, MAINTENANT);
    expect(appels[0].corps.canaux).toEqual({ email: true, iphone: false });
    executer(base, "UPDATE reglages SET valeur = 0 WHERE cle = 'alerte_reservation'");
    await inscrireNotificationReservation(base as unknown as D1Database, 's2', MAINTENANT).run();
    await releverLesNotifications(env, MAINTENANT);
    expect(appels).toHaveLength(1);
    expect(base.query("SELECT motif FROM ordres WHERE cle_unicite = 'reservation:s2'")[0].motif).toBe('alerte_coupee');
  });

  it('un questionnaire reçu : qui l’a envoyé, rien de ce qu’il dit', async () => {
    await questionnaire(env, envoiComplet(), MAINTENANT);
    await releverLesNotifications(env, MAINTENANT);
    const corps = appels.find((a) => a.url === WEBHOOK)!.corps;
    expect(corps.titre).toBe('[Recette] Questionnaire de santé reçu : Émilie Martin');
    expect(corps.texte).toMatch(/^Émilie Martin vient de l’envoyer\. Il est à relire/);
    expect(corps.html).toContain('Aucune réponse de santé n’est écrite dans cet e-mail.');
    expect(corps.html).toMatch(/href="https:\/\/gestion-recette\.luminose\.fr\/#clients\/questionnaire\/[^"]+"[^>]*>Ouvrir le questionnaire/);
    // Ni réponse, ni information libre, ni date de naissance.
    const envoi = envoiComplet() as any;
    // Ce qu'on lit : l'objet, la phrase, le texte de l'e-mail (sans ses balises ni ses styles).
    const lu = `${corps.titre} ${corps.texte} ${String(corps.html).replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, ' ')}`;
    const mot = (t: string) => new RegExp(`(^|[^\\p{L}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu');
    for (const r of envoi.reponses ?? []) expect(lu).not.toMatch(mot(String(r.reponse)));
  });

  it('un message en échec : l’alerte, quel message, pour qui', async () => {
    Object.assign(env, { DETOURNEMENT_EMAIL: 'florent@example.org' });
    relierGoogle(env);
    // Gmail refuse : l'e-mail tombe en échec au premier essai.
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      if (String(url).startsWith('https://oauth2.googleapis.com')) return Response.json({ access_token: 'acces' });
      if (String(url).includes('gmail.googleapis.com')) return new Response('{}', { status: 400 });
      appels.push({ url: String(url), init, corps: JSON.parse(String(init.body)) });
      return new Response('Accepted', { status: 200 });
    }));
    executer(base, `INSERT INTO messages_modeles (id, cle, canal, version, objet, corps, created_at, updated_at)
      VALUES ('m1', 'seance_confirmation', 'email', 1, 'Confirmation', 'Bonjour {{prenom}}', 0, 0)`);
    ficheEssai(base, 'c1', { prenom: 'Zoé', nom: 'Essai', nom_recherche: 'zoe essai' });
    seanceEssai(base, 's1', 'c1', LUNDI_9H30);
    executer(base, `UPDATE reglages SET valeur = 1 WHERE cle = 'ordre_tentatives_max';
      UPDATE reglages SET valeur = 0 WHERE cle IN ('rappel_email_avant_h', 'rappel_sms_avant_h')`);
    await inscrireMessagesSeance(base as unknown as D1Database, 's1', MAINTENANT);
    await releverLesOrdres(env, MAINTENANT);
    await releverLesOrdres(env, MAINTENANT + 16 * MINUTE);
    await releverLesNotifications(env, MAINTENANT + 16 * MINUTE);
    const alerte = appels.find((a) => a.url === WEBHOOK)!.corps;
    expect(alerte.titre).toBe('[Recette] Un message n’est pas parti : E-mail « Confirmation », Zoé Essai');
    expect(alerte.texte).toBe('L’e-mail « Confirmation » pour Zoé Essai n’a pas pu partir.');
    expect(alerte.html).toContain('le service a refusé le message (refus_gmail_400)');
    expect(alerte.html).toContain('#agenda/s1"');
  });
});

describe('l’alerte d’une annulation par la personne (textes du 06/12, §9)', () => {
  const annulerEtAlerter = async (debut: number, quandAnnule: number) => {
    ficheEssai(base, 'c1', { prenom: 'Zoé', nom: 'Essai', nom_recherche: 'zoe essai' });
    seanceEssai(base, 's1', 'c1', debut);
    await annulerSeance(base as unknown as D1Database, 's1', 'personne', quandAnnule);
    await inscrireAlerteAnnulation(base as unknown as D1Database, 's1', quandAnnule).run();
    await releverLesNotifications(env, quandAnnule);
    return appels.find((a) => a.url === WEBHOOK)!.corps;
  };

  it('à plus de 48 h : l’objet dit quoi et quand, le bouton ouvre la fiche', async () => {
    const alerte = await annulerEtAlerter(LUNDI_9H30, MAINTENANT);
    expect(alerte.titre).toBe('[Recette] Annulation : Séance, lun. 11 janv. à 9 h 30');
    expect(alerte.texte).toBe('Zoé Essai a annulé son rendez-vous, le 1 décembre, à plus de 48 h.');
    expect(alerte.html).toContain('href="https://gestion-recette.luminose.fr/#clients/c1"');
    expect(alerte.html).toContain('>Ouvrir la fiche</a>');
    expect(alerte.html).not.toContain('À décider');
  });

  it('à moins de 48 h : « séance due, sauf force majeure », à décider', async () => {
    const alerte = await annulerEtAlerter(MAINTENANT + 24 * HEURE, MAINTENANT);
    expect(alerte.texte).toContain('à moins de 48 h.');
    expect(alerte.html).toContain('À décider');
  });

  it('une séance qui n’est pas annulée n’inscrit rien', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireAlerteAnnulation(base as unknown as D1Database, 's1', MAINTENANT).run();
    expect(notifications()).toHaveLength(0);
  });
});
