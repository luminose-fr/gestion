/**
 * Chaque nouvelle personne dans la liste de la lettre (clients/contacts.ts,
 * retours de Florent du 10/12/2026) : ce que faisaient les anciens scénarios de
 * Calendly et des journées — l'adresse, le prénom, le nom, le portable,
 * `ABONNE_VIA_CLIENT`. Une fois par fiche ; en recette aussi, dans sa propre liste.
 * Brevo est simulé ; identités fictives seulement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, MINUTE } from './helpers/clients';
import { envPortes, executer, nouvelleCle, seanceEssai } from './helpers/portes';
import { simulerServices } from './helpers/services';
import { reserver } from '../src/clients/portes/reservation';
import { creerFiche, modifierFiche } from '../src/clients/fiches';
import { releverLesContacts, inscrireContactBrevo } from '../src/clients/contacts';

let env: any;
let base: TestD1;
let services: ReturnType<typeof simulerServices>;
let reponseBrevo: number;

const LUNDI_ISO = '2027-01-11T09:30:00+01:00';
const reservation = () => ({
  cle: nouvelleCle(), type: 'seance', debut: LUNDI_ISO,
  identite: { prenom: 'Émilie', nom: 'Martin', email: 'emilie.martin@example.org', telephone: '06 39 98 00 01' },
  adresse: { adresse: '12 rue des Tilleuls', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR' },
  conditions: { acceptees: true, version: 1 },
});
const contacts = () => base.query("SELECT * FROM ordres WHERE sorte = 'contact.brevo'") as any[];

beforeEach(() => {
  ({ env, base } = envPortes({ ENVIRONNEMENT: 'production', BREVO_CLE: 'cle-brevo-essai' }));
  executer(base, "UPDATE reglages SET valeur = 5 WHERE cle = 'newsletter_liste_brevo'");
  reponseBrevo = 201;
  services = simulerServices({ 'api.brevo.com': () => new Response('{}', { status: reponseBrevo }) });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('la personne qui prend rendez-vous rejoint la lettre', () => {
  it('une réservation du site : un ordre pour la fiche, un seul même pour un second rendez-vous', async () => {
    expect((await reserver(env, reservation(), MAINTENANT)).reponse).toMatchObject({ ok: true });
    const fiche = base.query('SELECT id FROM clients')[0].id as string;
    seanceEssai(base, 'seconde', fiche, MAINTENANT + 30 * 24 * 60 * MINUTE);
    await inscrireContactBrevo(env.CLIENTS, 'seances', 'seconde', MAINTENANT).run();
    expect(contacts()).toMatchObject([{ objet_type: 'client', objet_id: fiche, etat: 'prevu', cle_unicite: `contact:brevo:client:${fiche}` }]);
  });

  it('remis à Brevo : la liste de la lettre, prénom, nom, portable, ABONNE_VIA_CLIENT', async () => {
    await reserver(env, reservation(), MAINTENANT);
    expect(await releverLesContacts(env, MAINTENANT)).toEqual({ remis: 1, enEchec: 0 });
    const [appel] = services.vers('api.brevo.com');
    expect(appel.url).toBe('https://api.brevo.com/v3/contacts');
    expect(appel.corps).toEqual({
      email: 'emilie.martin@example.org', listIds: [5], updateEnabled: true,
      attributes: { PRENOM: 'Émilie', NOM: 'Martin', ABONNE_VIA_CLIENT: true, SMS: '+33639980001' },
    });
    expect(contacts()[0].etat).toBe('fait');
    expect(await releverLesContacts(env, MAINTENANT + MINUTE)).toEqual({ remis: 0, enEchec: 0 });
  });

  it('sans attendre le passage : la suite de la réservation la remet, et une panne de Brevo la laisse au passage', async () => {
    const r = await reserver(env, reservation(), MAINTENANT);
    reponseBrevo = 503;
    await r.suite();
    expect(contacts()[0]).toMatchObject({ etat: 'prevu', tentatives: 1 });
    reponseBrevo = 201;
    await r.suite();
    expect(contacts()[0]).toMatchObject({ etat: 'fait' });
    expect(services.vers('api.brevo.com').at(-1)!.corps).toMatchObject({ email: 'emilie.martin@example.org', listIds: [5] });
  });

  it('le portable refusé (déjà porté par un autre contact) : l’adresse part sans lui', async () => {
    await reserver(env, reservation(), MAINTENANT);
    let n = 0;
    services = simulerServices({ 'api.brevo.com': () => new Response('{}', { status: ++n === 1 ? 400 : 201 }) });
    expect(await releverLesContacts(env, MAINTENANT)).toEqual({ remis: 1, enEchec: 0 });
    expect(services.vers('api.brevo.com')[1].corps.attributes).toEqual({ PRENOM: 'Émilie', NOM: 'Martin', ABONNE_VIA_CLIENT: true });
  });

  it('sans liste réglée, sans clé : les ordres attendent ; une panne se reprend', async () => {
    await reserver(env, reservation(), MAINTENANT);
    executer(base, "UPDATE reglages SET valeur = 0 WHERE cle = 'newsletter_liste_brevo'");
    expect(await releverLesContacts(env, MAINTENANT)).toMatchObject({ attente: 'sans_liste' });
    executer(base, "UPDATE reglages SET valeur = 5 WHERE cle = 'newsletter_liste_brevo'");
    expect(await releverLesContacts({ ...env, BREVO_CLE: undefined }, MAINTENANT)).toMatchObject({ attente: 'sans_cle' });
    expect(services.appels).toEqual([]);
    reponseBrevo = 503;
    expect(await releverLesContacts(env, MAINTENANT)).toEqual({ remis: 0, enEchec: 0 });
    expect(contacts()[0]).toMatchObject({ etat: 'prevu', tentatives: 1 });
  });

  it('en recette : la personne elle-même, dans la liste de la recette, jamais l’adresse du détournement', async () => {
    ({ env, base } = envPortes({ ENVIRONNEMENT: 'recette', BREVO_CLE: 'cle-brevo-essai', DETOURNEMENT_EMAIL: 'florent@example.org' }));
    executer(base, "UPDATE reglages SET valeur = 7 WHERE cle = 'newsletter_liste_brevo'");
    await reserver(env, reservation(), MAINTENANT);
    expect(await releverLesContacts(env, MAINTENANT)).toEqual({ remis: 1, enEchec: 0 });
    expect(services.vers('api.brevo.com')[0].corps).toEqual({
      email: 'emilie.martin@example.org', listIds: [7], updateEnabled: true,
      attributes: { PRENOM: 'Émilie', NOM: 'Martin', ABONNE_VIA_CLIENT: true, SMS: '+33639980001' },
    });
    expect(contacts()[0]).toMatchObject({ etat: 'fait', motif: null });
  });
});

describe('la personne que Florent ajoute dans la console (24/12/2026)', () => {
  const fiche = { prenom: 'Justine', nom: 'Essai', email: 'justine@example.org' };

  it('avec une adresse : son ordre, remis à Brevo', async () => {
    await creerFiche(env.CLIENTS, 'j', fiche, MAINTENANT);
    expect(await releverLesContacts(env, MAINTENANT)).toEqual({ remis: 1, enEchec: 0 });
    expect(services.vers('api.brevo.com')[0].corps).toMatchObject({ email: 'justine@example.org', listIds: [5] });
  });

  it('sans adresse, rien ; l’adresse ajoutée ensuite la fait entrer, une seule fois', async () => {
    await creerFiche(env.CLIENTS, 'j', { ...fiche, email: null }, MAINTENANT);
    expect(contacts()).toEqual([]);
    await modifierFiche(env.CLIENTS, 'j', { email: 'justine@example.org' }, MAINTENANT);
    await modifierFiche(env.CLIENTS, 'j', { email: 'autre@example.org' }, MAINTENANT);
    expect(contacts()).toHaveLength(1);
  });

  it('une fiche reprise de l’ancienne base n’y entre pas quand on la complète', async () => {
    await creerFiche(env.CLIENTS, 'j', { ...fiche, email: null }, MAINTENANT);
    seanceEssai(base, 'ancienne', 'j', MAINTENANT);
    executer(base, "UPDATE seances SET origine = 'import' WHERE id = 'ancienne'");
    await modifierFiche(env.CLIENTS, 'j', { email: 'justine@example.org' }, MAINTENANT);
    expect(contacts()).toEqual([]);
  });
});
