/**
 * Les alertes de Florent (ordre `notification.florent`, clients/notifications.ts,
 * v3.19) : l'e-mail par Gmail, la notification web sur ses appareils. `fetch`
 * est simulé : aucun appel réseau. Identités fictives seulement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, LUNDI_9H30, HEURE, MINUTE } from './helpers/clients';
import { envPortes, executer, seanceEssai, nouvelleCle, envoiComplet, ficheEssai } from './helpers/portes';
import { reserver } from '../src/clients/portes/reservation';
import { releverLesNotifications, inscrireNotificationReservation, notifierGesteConsole, PEREMPTION_MS } from '../src/clients/notifications';
import { annulerSeance, deplacerSeance } from '../src/clients/decisions';
import { questionnaire } from '../src/clients/portes/publique';
import { inscrireMessagesSeance } from '../src/clients/messages-seances';
import { releverLesOrdres } from '../src/clients/ordres';
import { relierGoogle, simulerServices, clesVapidDeTest, appareilDeTest, COMPTE_GOOGLE } from './helpers/services';
import { abonner } from '../src/clients/appareils';
import { passer } from '../src/clients/passage';

const DETOURNEMENT = 'florent.recette@example.org';
const LUNDI_ISO = '2027-01-11T09:30:00+01:00';

let env: any;
let base: TestD1;
let services: ReturnType<typeof simulerServices>;
let appareil: Awaited<ReturnType<typeof appareilDeTest>>;

beforeEach(async () => {
  ({ env, base } = envPortes({ ENVIRONNEMENT: 'recette', DETOURNEMENT_EMAIL: DETOURNEMENT }));
  const { cle: _cle, ...vapid } = await clesVapidDeTest();
  Object.assign(env, vapid);
  relierGoogle(env);
  appareil = await appareilDeTest();
  await abonner(base as unknown as D1Database, { ...appareil, nom: 'iPhone' }, 0);
  services = simulerServices();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Les e-mails d'alerte remis à Gmail, relus. */
const emails = () => services.emails();
/** Les notifications déposées chez le service de l'appareil. */
const depots = () => services.vers('web.push.apple.com');
/** La dernière alerte, lue sur ses deux canaux : l'objet et le HTML de l'e-mail, la phrase et le lien de la notification. */
const derniere = async () => {
  const e = emails().at(-1)!;
  const n = await appareil.lire(depots().at(-1)!.corps as Uint8Array);
  return { titre: e.objet, html: e.html, texte: n.texte, lien: n.lien, notification: n, email: e };
};

const reservation = (champs: Record<string, unknown> = {}) => ({
  cle: nouvelleCle(), type: 'seance', debut: LUNDI_ISO,
  identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '+33 6 39 98 00 01' },
  adresse: { adresse: '12 rue des Tilleuls', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' },
  conditions: { acceptees: true, version: 1 },
  ...champs,
});
const notifications = () => base.query("SELECT * FROM ordres WHERE sorte = 'notification.florent'") as any[];

describe('une réservation du site prévient Florent', () => {
  it('l’alerte part tout de suite, dans la suite : l’e-mail à Florent, la notification sur l’appareil', async () => {
    const { reponse, suite } = await reserver(env, reservation(), MAINTENANT);
    expect(reponse).toMatchObject({ ok: true });
    await suite();
    const [o] = notifications();
    expect(o).toMatchObject({ etat: 'fait', tentatives: 1, objet_type: 'seance', resultat: '{"identifiant_externe":"gmail-1","appareils":1}' });
    expect(emails()).toHaveLength(1);
    expect(depots()).toHaveLength(1);
    const a = await derniere();
    // Hors production, l'e-mail va au détournement, pas au compte connecté.
    expect(a.email.destinataire.email).toBe(DETOURNEMENT);
    // L'objet porte l'essentiel ; la phrase, qui ; le HTML, le gabarit des alertes (06/12/2026).
    expect(a.titre).toBe('[Recette] Nouvelle réservation : Séance, lun. 11 janv. à 9 h 30');
    expect(a.notification).toEqual({
      titre: '[Recette] Nouvelle réservation : Séance, lun. 11 janv. à 9 h 30',
      texte: 'Émilie Martin a réservé : Séance, lundi 11 janvier à 9 h 30, sur place.',
      lien: `https://gestion-recette.luminose.fr/#agenda/${o.objet_id}`,
    });
    expect(a.html).toContain('Alerte de la console Luminose');
    expect(a.html).toContain('>Nouvelle réservation</span>');
    expect(a.html).toContain('>Émilie Martin a réservé : Séance, lundi 11 janvier à 9 h 30, sur place.</h1>');
    expect(a.html).toContain('>Émilie Martin</div>');
    // Le bouton ouvre la séance, pas l'accueil de la console.
    expect(a.html).toContain(`href="https://gestion-recette.luminose.fr/#agenda/${o.objet_id}"`);
    expect(a.html).toContain('>Ouvrir la séance →</a>');
  });

  it('la notification : chiffrée pour l’appareil, signée par la clé VAPID du Worker', async () => {
    const { suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    const [d] = depots();
    const h = d.init.headers as Record<string, string>;
    expect(h['Content-Encoding']).toBe('aes128gcm');
    expect(h.TTL).toBe('86400');
    const [, jeton, cle] = /^vapid t=([^,]+), k=(.+)$/.exec(h.Authorization)!;
    expect(cle).toBe(env.VAPID_CLE_PUBLIQUE);
    const [tete, charge, signature] = jeton.split('.');
    expect(JSON.parse(Buffer.from(charge, 'base64url').toString())).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'https://gestion.luminose.fr' });
    const publique = await crypto.subtle.importKey('raw', Buffer.from(cle, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publique, Buffer.from(signature, 'base64url'), new TextEncoder().encode(`${tete}.${charge}`))).toBe(true);
    // Le service transporte sans lire : rien du message en clair dans le corps.
    expect(Buffer.from(d.corps as Uint8Array).toString('latin1')).not.toContain('Martin');
  });

  it('en production, l’e-mail au compte Google connecté, et l’objet sans la marque de la recette', async () => {
    env.ENVIRONNEMENT = 'production';
    env.DETOURNEMENT_EMAIL = undefined;
    const { suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    const a = await derniere();
    expect(a.email.destinataire.email).toBe(COMPTE_GOOGLE);
    expect(a.titre).toBe('Nouvelle réservation : Séance, lun. 11 janv. à 9 h 30');
    expect(a.html).toContain('href="https://gestion.luminose.fr/#agenda/');
  });

  it('ni Google, ni clés VAPID : l’ordre est inscrit, rien n’est appelé, la réservation passe', async () => {
    Object.assign(env, { DB: undefined, VAPID_CLE_PRIVEE: undefined });
    const { reponse, suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    expect(reponse).toMatchObject({ ok: true });
    expect(services.appels).toEqual([]);
    expect(notifications()[0]).toMatchObject({ etat: 'prevu', tentatives: 0 });
  });

  it('un service injoignable : la réservation n’en souffre pas, l’alerte repart au passage suivant', async () => {
    services = simulerServices({ 'gmail.googleapis.com': () => { throw new TypeError('réseau'); }, 'web.push.apple.com': 503 });
    const { reponse, suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    expect(reponse).toMatchObject({ ok: true });
    expect(notifications()[0]).toMatchObject({ etat: 'prevu', tentatives: 1, motif: 'reseau_gmail' });
    services = simulerServices();
    // La remise immédiate est datée de l'horloge réelle : le passage suivant aussi.
    await releverLesNotifications(env, Date.now() + 5 * MINUTE);
    expect(notifications()[0]).toMatchObject({ etat: 'fait', tentatives: 2 });
    // La reprise est pour l'e-mail : la notification ne repart pas.
    expect(depots()).toEqual([]);
    expect(emails()).toHaveLength(1);
  });

  it('un appareil désabonné (410) : il s’efface, l’e-mail est parti', async () => {
    services = simulerServices({ 'web.push.apple.com': 410 });
    const { suite } = await reserver(env, reservation(), MAINTENANT);
    await suite();
    expect(base.query('SELECT COUNT(*) AS n FROM appareils')[0].n).toBe(0);
    expect(notifications()[0]).toMatchObject({ etat: 'fait', resultat: '{"identifiant_externe":"gmail-1","appareils":0}' });
  });
});

describe('le passage : une fois, et péremption', () => {
  it('une alerte prévue part au passage ; rejouée, l’inscription ne double rien ; un second passage n’envoie rien', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    await passer(env, MAINTENANT + MINUTE);
    expect(notifications()).toHaveLength(1);
    expect(emails()).toHaveLength(1);
    await passer(env, MAINTENANT + 20 * MINUTE);
    expect(emails()).toHaveLength(1);
    expect(depots()).toHaveLength(1);
  });

  it('deux remises simultanées (la suite et le passage) : une seule alerte', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    await Promise.all([releverLesNotifications(env, MAINTENANT), releverLesNotifications(env, MAINTENANT)]);
    expect(emails()).toHaveLength(1);
    expect(depots()).toHaveLength(1);
  });

  it('prise et jamais écrite (le Worker interrompu) : l’échec, sans renvoi ni alerte sur l’alerte', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    executer(base, `UPDATE ordres SET etat = 'en_cours', tentatives = 1, confie_le = ${MAINTENANT} WHERE sorte = 'notification.florent'`);
    await releverLesNotifications(env, MAINTENANT + 16 * MINUTE);
    expect(services.appels).toEqual([]);
    expect(notifications()[0]).toMatchObject({ etat: 'echec', motif: 'issue_inconnue' });
  });

  it('périmée : annulée, jamais remise — un canal posé plus tard ne déverse pas l’arriéré', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    expect(await releverLesNotifications(env, MAINTENANT + PEREMPTION_MS + MINUTE)).toMatchObject({ remises: 0, annulees: 1 });
    expect(services.vers('gmail')).toEqual([]);
    expect(notifications()[0]).toMatchObject({ etat: 'annule', motif: 'perimee' });
  });

  it('la séance annulée entre-temps : l’alerte tombe', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await inscrireNotificationReservation(base as unknown as D1Database, 's1', MAINTENANT).run();
    executer(base, "UPDATE seances SET statut = 'annulee' WHERE id = 's1'");
    await releverLesNotifications(env, MAINTENANT + HEURE);
    expect(services.vers('gmail')).toEqual([]);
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
    expect([emails().length, depots().length]).toEqual([1, 0]);
    executer(base, "UPDATE reglages SET valeur = 2 WHERE cle = 'alerte_reservation'");
    await inscrireNotificationReservation(base as unknown as D1Database, 's2', MAINTENANT).run();
    await releverLesNotifications(env, MAINTENANT);
    expect([emails().length, depots().length]).toEqual([1, 1]);
    executer(base, "UPDATE reglages SET valeur = 0 WHERE cle = 'alerte_reservation'; UPDATE ordres SET etat = 'prevu' WHERE cle_unicite = 'reservation:s2'");
    executer(base, "DELETE FROM ordres WHERE cle_unicite = 'reservation:s2'");
    await inscrireNotificationReservation(base as unknown as D1Database, 's2', MAINTENANT).run();
    await releverLesNotifications(env, MAINTENANT);
    expect([emails().length, depots().length]).toEqual([1, 1]);
    expect(base.query("SELECT motif FROM ordres WHERE cle_unicite = 'reservation:s2'")[0].motif).toBe('alerte_coupee');
  });

  it('un questionnaire reçu : qui l’a envoyé, rien de ce qu’il dit', async () => {
    await questionnaire(env, envoiComplet(), MAINTENANT);
    await releverLesNotifications(env, MAINTENANT);
    const corps = await derniere();
    expect(corps.titre).toBe('[Recette] Questionnaire de santé reçu : Émilie Martin');
    expect(corps.texte).toMatch(/^Émilie Martin vient de l’envoyer\. Il est à relire/);
    expect(corps.html).toContain('Aucune réponse de santé n’est écrite dans cet e-mail.');
    expect(corps.html).toMatch(/href="https:\/\/gestion-recette\.luminose\.fr\/#clients\/questionnaire\/[^"]+"[^>]*>Ouvrir le questionnaire/);
    // Ni réponse, ni information libre, ni date de naissance.
    const envoi = envoiComplet() as any;
    // Ce qu'on lit : l'objet, la phrase, le texte de l'e-mail (sans ses balises ni ses styles).
    const lu = `${corps.titre} ${corps.texte} ${corps.email.texte} ${String(corps.html).replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, ' ')}`;
    const mot = (t: string) => new RegExp(`(^|[^\\p{L}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu');
    for (const r of envoi.reponses ?? []) expect(lu).not.toMatch(mot(String(r.reponse)));
  });

  it('un message en échec : l’alerte, quel message, pour qui', async () => {
    // Gmail refuse le message de la personne (400) ; il prend ensuite l'alerte de Florent.
    let premier = true;
    services = simulerServices({ 'gmail.googleapis.com': () => {
      if (premier) { premier = false; return new Response('{}', { status: 400 }); }
      return Response.json({ id: 'gmail-alerte' });
    } });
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
    const alerte = await derniere();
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
    await notifierGesteConsole(env, 's1', 'annulation', quandAnnule);
    return derniere();
  };

  it('à plus de 48 h : l’objet dit quoi et quand, le bouton ouvre la fiche', async () => {
    const alerte = await annulerEtAlerter(LUNDI_9H30, MAINTENANT);
    expect(alerte.titre).toBe('[Recette] Annulation : Séance, lun. 11 janv. à 9 h 30');
    expect(alerte.texte).toBe('Zoé Essai a annulé son rendez-vous, le 1er décembre, à plus de 48 h.');
    expect(alerte.html).toContain('href="https://gestion-recette.luminose.fr/#clients/c1"');
    expect(alerte.html).toContain('>Ouvrir la fiche →</a>');
    expect(alerte.html).not.toContain('À décider');
  });

  it('à moins de 48 h : « séance due, sauf force majeure », à décider', async () => {
    const alerte = await annulerEtAlerter(MAINTENANT + 24 * HEURE, MAINTENANT);
    expect(alerte.texte).toContain('à moins de 48 h.');
    expect(alerte.html).toContain('À décider');
  });

  it('une séance qui n’est plus annulée ne dit rien', async () => {
    seanceEssai(base, 's1', null, LUNDI_9H30);
    await notifierGesteConsole(env, 's1', 'annulation', MAINTENANT);
    expect(emails()).toHaveLength(0);
    expect(notifications().map((o) => o.etat)).toEqual(['annule']);
  });
});

describe('les gestes de Florent dans la console le préviennent aussi (17/12/2026)', () => {
  const db = () => base as unknown as D1Database;
  beforeEach(() => {
    ficheEssai(base, 'c1', { prenom: 'Zoé', nom: 'Essai', nom_recherche: 'zoe essai' });
    seanceEssai(base, 's1', 'c1', LUNDI_9H30);
  });

  it('l’adresse réglée pour les alertes passe avant le détournement, en recette comme en production', async () => {
    env.ALERTES_EMAIL = 'alertes.florent@example.org';
    await notifierGesteConsole(env, 's1', 'pose', MAINTENANT);
    expect((await derniere()).email.destinataire.email).toBe('alertes.florent@example.org');
    env.ENVIRONNEMENT = 'production';
    await annulerSeance(db(), 's1', 'florent', MAINTENANT);
    await notifierGesteConsole(env, 's1', 'annulation', MAINTENANT);
    expect((await derniere()).email.destinataire.email).toBe('alertes.florent@example.org');
  });

  it('poser : « Rendez-vous posé »', async () => {
    await notifierGesteConsole(env, 's1', 'pose', MAINTENANT);
    const alerte = await derniere();
    expect(alerte.titre).toBe('[Recette] Rendez-vous posé : Séance, lun. 11 janv. à 9 h 30');
    expect(alerte.texte).toMatch(/^Vous avez posé un rendez-vous pour Zoé Essai : Séance, lundi 11 janvier à 9 h 30/);
  });

  it('déplacer : l’ancienne date et la nouvelle', async () => {
    await deplacerSeance(db(), { seanceId: 's1', nouveauDebut: Date.parse('2027-01-12T14:00:00+01:00'), revisionAttendue: 0 }, 'florent', MAINTENANT);
    await notifierGesteConsole(env, 's1', 'deplacement', MAINTENANT);
    const alerte = await derniere();
    expect(alerte.titre).toBe('[Recette] Rendez-vous déplacé : Zoé Essai, mar. 12 janv. à 14 h 00');
    expect(alerte.texte).toBe('Vous avez déplacé le rendez-vous de Zoé Essai : du lundi 11 janvier à 9 h 30 au mardi 12 janvier à 14 h 00.');
  });

  it('annuler, rétablir, annuler encore : deux alertes, sans « À décider »', async () => {
    const { retablirSeance } = await import('../src/clients/decisions');
    await annulerSeance(db(), 's1', 'florent', MAINTENANT);
    await notifierGesteConsole(env, 's1', 'annulation', MAINTENANT);
    await retablirSeance(db(), 's1', 'florent', MAINTENANT + MINUTE);
    await annulerSeance(db(), 's1', 'florent', MAINTENANT + 2 * MINUTE);
    await notifierGesteConsole(env, 's1', 'annulation', MAINTENANT + 2 * MINUTE);
    expect(emails()).toHaveLength(2);
    const alerte = await derniere();
    expect(alerte.texte).toBe('Vous avez annulé le rendez-vous de Zoé Essai, le 1er décembre.');
    expect(alerte.html).not.toContain('À décider');
  });
});
