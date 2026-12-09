/**
 * Un créneau s'est libéré (SPEC §14.6.8 ; parcours de Florent du 06/12/2026) :
 * l'envoi groupé, la page qui lit sans rien changer, la confirmation au premier
 * arrivé, la cascade, l'alerte « Rendez-vous avancé ». À travers la porte de
 * workers/porte et les entrées nommées de gestion. Make est simulé ; identités
 * fictives seulement.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestD1 } from './helpers/d1';
import { MAINTENANT, LUNDI_9H30, MINUTE, HEURE, TYPES, compter } from './helpers/clients';
import { envPortes, executer, ficheEssai, nouvelleCle } from './helpers/portes';
import { PortePublique, PorteService } from '../src/index';
import porte from '../../porte/src/index';
import { annulerSeance, deplacerSeance } from '../src/clients/decisions';
import { libererApresMouvement } from '../src/clients/liberation';
import { releverLesOrdres } from '../src/clients/ordres';
import { relierGoogle, simulerServices, lireMime, brancherBrevo } from './helpers/services';
import { isoDeParis } from '@luminose/pratique';

const SITE = 'https://recette.luminose.fr';
const PAGE = 'https://recette.luminose.fr/rendez-vous/avancer.html';
const JOUR = 24 * HEURE;

let env: any;
let base: TestD1;
let attentes: Promise<unknown>[];
/** Ce que Make a reçu : les e-mails, les SMS, les alertes. */
let services: ReturnType<typeof simulerServices>;
let depuis = 0;
/** Ce qui est parti : les e-mails relus de Gmail (sous « /email »), et les crochets encore tenus par Make. */
const remis = (): { url: string; corps: any }[] => services.appels.slice(depuis).flatMap((a) =>
  a.url.includes('gmail.googleapis.com') ? [{ url: '/email', corps: lireMime(a.corps.raw) }]
    : a.url.includes('api.brevo.com/v3/transactionalSMS') ? [{ url: '/sms', corps: { texte: a.corps.content } }]
    : a.url.startsWith('https://hook.example.org') ? [{ url: a.url, corps: a.corps }] : []);

const ctx = () => ({ waitUntil: (p: Promise<unknown>) => { attentes.push(p); }, passThroughOnException: () => {} }) as unknown as ExecutionContext;
const libre = { limit: async () => ({ success: true }) };
const envPorte = () => ({
  ENVIRONNEMENT: 'recette', ORIGINE_SITE: SITE,
  GESTION_PUBLIQUE: new PortePublique(ctx(), env), GESTION_SERVICE: new PorteService(ctx(), env), LIMITE_LIENS: libre,
});

const envoyer = async (chemin: string, envoi: unknown) => {
  const r = await porte.fetch(new Request(`https://api-recette.luminose.fr${chemin}`, {
    method: 'POST', body: JSON.stringify(envoi), headers: { Origin: SITE, 'Content-Type': 'application/json' },
  }), envPorte());
  const corps = r.status === 200 ? await r.json() as any : null;
  // La suite (agenda, messages, alerte, cascade) se joue avant de regarder.
  while (attentes.length) await Promise.all(attentes.splice(0));
  return { statut: r.status, corps };
};
const lire = (jeton: string) => envoyer('/v1/creneau-libere', { jeton });
const confirmer = (jeton: string, cle = nouvelleCle()) => envoyer('/v1/creneau-libere/confirmer', { cle, jeton });

/** Une séance d'une heure trente, marge comprise dans `occupe_jusqua` comme l'écrit la console. */
const seance = (id: string, clientId: string, debut: number, champs: Record<string, unknown> = {}) => {
  const l = {
    id, client_id: clientId, type_seance_id: TYPES.seance, debut, duree_min: 90, occupe_jusqua: debut + 105 * MINUTE,
    statut: 'prevue', etat_paiement: 'a_payer', montant_centimes: 8000, origine: 'site', mode: 'sur_place',
    liste_attente: 1, created_at: 0, updated_at: 0, ...champs,
  };
  base.query(`INSERT INTO seances (${Object.keys(l).join(', ')}) VALUES (${Object.keys(l).map(() => '?').join(', ')})`, ...Object.values(l));
};

const partir = async () => { await releverLesOrdres(env, Date.now(), 50); };

beforeEach(() => {
  ({ env, base } = envPortes({
    ENVIRONNEMENT: 'recette', PAGE_CRENEAU: PAGE, PAGE_PAIEMENT: 'https://recette.luminose.fr/paiement/',
    MAKE_WEBHOOK_NOTIFICATION_FLORENT: 'https://hook.example.org/florent', MAKE_SECRET: 'secret-make-essai',
    DETOURNEMENT_EMAIL: 'florent@example.org', DETOURNEMENT_SMS: '+33600000000', ORIGINE_CONSOLE: 'https://gestion-recette.luminose.fr',
  }));
  ficheEssai(base, 'c0', { prenom: 'Zoé' });
  ficheEssai(base, 'ca', { prenom: 'Alice', email: 'alice@example.org', telephone: '+33 6 39 98 00 01' });
  ficheEssai(base, 'cb', { prenom: 'Bruno', email: 'bruno@example.org' });
  ficheEssai(base, 'cc', { prenom: 'Chloé', email: 'chloe@example.org' });
  ficheEssai(base, 'cd', { prenom: 'Denis', email: 'denis@example.org' });
  // Le créneau qui va se libérer, et quatre rendez-vous plus tard.
  seance('src', 'c0', LUNDI_9H30, { liste_attente: 0 });
  seance('a', 'ca', LUNDI_9H30 + 2 * JOUR);
  seance('b', 'cb', LUNDI_9H30 + 3 * JOUR);
  seance('c', 'cc', LUNDI_9H30 + 4 * JOUR, { liste_attente: 0 });
  // Liste d'attente cochée, mais une autre durée : pas pour ce créneau.
  seance('d', 'cd', LUNDI_9H30 + 5 * JOUR, { duree_min: 60, occupe_jusqua: LUNDI_9H30 + 5 * JOUR + 75 * MINUTE });
  attentes = [];
  relierGoogle(env);
  brancherBrevo(env, base);
  services = simulerServices();
  depuis = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MAINTENANT);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const annulerLaSource = async () => {
  expect((await annulerSeance(base as unknown as D1Database, 'src', 'florent', MAINTENANT, false)).faite).toBe(true);
  return libererApresMouvement(base as unknown as D1Database, 'src', MAINTENANT);
};

const propositions = () => base.query(
  "SELECT objet_id, cle_unicite, etat FROM ordres WHERE modele_cle = 'creneau_libere' ORDER BY objet_id") as { objet_id: string; cle_unicite: string; etat: string }[];

/** Le jeton du lien d'une séance, tel que l'e-mail l'a porté. */
const jetonPour = (prenom: string) => {
  const r = remis().find((x) => x.url.endsWith('/email') && x.corps.objet?.includes('créneau') && x.corps.texte?.includes(`Bonjour ${prenom},`));
  const m = r ? /#creneau=([^\s)"<]+)/.exec(r.corps.texte) : null;
  if (!m) throw new Error(`pas de lien pour ${prenom}`);
  return m[1];
};

describe('l’envoi groupé', () => {
  it('tous en même temps : liste d’attente cochée, même type, même durée, rendez-vous plus tard ; rejoué, rien de plus', async () => {
    expect(await annulerLaSource()).toBe(2);
    expect(propositions().map((p) => p.objet_id)).toEqual(['a', 'b']);
    const creneau = base.query('SELECT debut, fin, duree_min, source_seance_id, pris_par FROM creneaux_liberes')[0] as any;
    expect(creneau).toEqual({ debut: LUNDI_9H30, fin: LUNDI_9H30 + 105 * MINUTE, duree_min: 90, source_seance_id: 'src', pris_par: null });
    // Une proposition par créneau et par personne.
    expect(await libererApresMouvement(base as unknown as D1Database, 'src', MAINTENANT)).toBe(0);
    expect(propositions()).toHaveLength(2);
  });

  it('l’e-mail : « Un créneau s’est libéré plus tôt », les deux dates, le bouton vers la page ; pas de SMS', async () => {
    await annulerLaSource();
    await partir();
    const emails = remis().filter((r) => r.url.endsWith('/email'));
    expect(emails).toHaveLength(2);
    expect(remis().filter((r) => r.url.endsWith('/sms'))).toHaveLength(0);
    expect(emails[0].corps.objet).toBe('[Recette] Un créneau s’est libéré plus tôt');
    expect(emails[0].corps.texte).toContain(`${PAGE}#creneau=`);
    expect(emails[0].corps.html).toContain('Voir et prendre ce créneau');
    expect(emails[0].corps.html).toContain('Créneau libéré');
  });

  it('un créneau trop proche (moins que le délai de la console) n’est proposé à personne', async () => {
    executer(base, "UPDATE reglages SET valeur = 2000 WHERE cle = 'liste_attente_creneau_min_h'");
    expect(await annulerLaSource()).toBe(0);
    expect(compter(base, 'creneaux_liberes')).toBe(0);
  });

  it('la console : annuler un rendez-vous prévient la liste d’attente', async () => {
    // Le chemin de la console passe par la même fonction : il suffit qu'elle soit appelée.
    await annulerLaSource();
    expect(compter(base, 'ordres', "modele_cle = 'creneau_libere' AND etat = 'prevu'")).toBe(2);
  });
});

describe('la page : ouvrir ne change rien', () => {
  beforeEach(async () => { await annulerLaSource(); await partir(); });

  it('propose : aujourd’hui et le nouveau créneau, le type, la durée, le lieu ; rien n’est écrit', async () => {
    const avant = base.query('SELECT debut, revision FROM seances WHERE id = ?', 'a');
    const { statut, corps } = await lire(jetonPour('Alice'));
    expect(statut).toBe(200);
    expect(corps).toEqual({
      ok: true, etat: 'propose', actuel: isoDeParis(LUNDI_9H30 + 2 * JOUR), propose: isoDeParis(LUNDI_9H30),
      seance: expect.any(String), duree_min: 90, lieu: '2 avenue de Verdun, 31290 Villefranche-de-Lauragais',
    });
    expect(base.query('SELECT debut, revision FROM seances WHERE id = ?', 'a')).toEqual(avant);
    expect(compter(base, 'commandes')).toBe(0);
  });

  it('pas réglée, et le nouveau créneau à moins de trois jours : le lien de paiement', async () => {
    executer(base, `UPDATE reglages SET valeur = 1 WHERE cle = 'liste_attente_creneau_min_h'`);
    vi.setSystemTime(LUNDI_9H30 - 2 * JOUR);
    const { corps } = await lire(jetonPour('Alice'));
    expect(corps.etat).toBe('propose');
    expect(corps.paiement_url).toMatch(/^https:\/\/recette\.luminose\.fr\/paiement\/#/);
  });

  it('un lien abîmé : lien_invalide', async () => {
    expect((await lire('abime.abime')).corps).toEqual({ ok: false, motif: 'lien_invalide' });
  });
});

describe('confirmer : premier arrivé, premier servi', () => {
  let ja: string;
  let jb: string;
  beforeEach(async () => { await annulerLaSource(); await partir(); [ja, jb] = [jetonPour('Alice'), jetonPour('Bruno')]; depuis = services.appels.length; });

  it('le premier déplace son rendez-vous ; le second lit « vient d’être pris », et garde le sien', async () => {
    const cle = nouvelleCle();
    const premier = await confirmer(ja, cle);
    expect(premier.corps).toMatchObject({ ok: true, etat: 'deplace', nouveau: isoDeParis(LUNDI_9H30), duree_min: 90 });
    expect(base.query('SELECT debut, occupe_jusqua, revision, agenda_etat FROM seances WHERE id = ?', 'a')).toEqual([
      { debut: LUNDI_9H30, occupe_jusqua: LUNDI_9H30 + 105 * MINUTE, revision: 1, agenda_etat: 'ecrit' }]);
    expect(base.query("SELECT nature, par, ancien_debut, nouveau_debut FROM seances_mouvements WHERE seance_id = 'a'")).toEqual([
      { nature: 'deplacee', par: 'personne', ancien_debut: LUNDI_9H30 + 2 * JOUR, nouveau_debut: LUNDI_9H30 }]);
    expect(base.query('SELECT pris_par FROM creneaux_liberes WHERE debut = ?', LUNDI_9H30)).toEqual([{ pris_par: 'a' }]);

    // Le second, trop tard : rien ne bouge pour lui.
    const second = await confirmer(jb);
    expect(second.corps).toEqual({ ok: true, etat: 'pris', actuel: isoDeParis(LUNDI_9H30 + 3 * JOUR) });
    expect((await lire(jb)).corps).toEqual({ ok: true, etat: 'pris', actuel: isoDeParis(LUNDI_9H30 + 3 * JOUR) });

    // Un double clic : le même reçu, rien de rejoué ; la page rouverte dit que c'est fait.
    expect((await confirmer(ja, cle)).corps).toEqual(premier.corps);
    expect(compter(base, 'seances_mouvements', "seance_id = 'a'")).toBe(1);
    expect((await lire(ja)).corps).toMatchObject({ ok: true, etat: 'deplace', nouveau: isoDeParis(LUNDI_9H30) });
  });

  it('deux clics au même instant : un seul gagne', async () => {
    const [x, y] = await Promise.all([confirmer(ja), confirmer(jb)]);
    expect([x.corps.etat, y.corps.etat].sort()).toEqual(['deplace', 'pris']);
    expect(compter(base, 'seances', 'debut = ?', LUNDI_9H30)).toBe(2); // la source annulée, et le gagnant
    expect(compter(base, 'seances', "debut = ? AND statut = 'prevue'", LUNDI_9H30)).toBe(1);
  });

  it('après : l’e-mail et le SMS « déplacé », l’alerte « Rendez-vous avancé » ; les autres ne reçoivent rien de plus', async () => {
    await confirmer(ja);
    // L'alerte part aussitôt, comme une réservation.
    const alertes = remis().filter((r) => r.url.endsWith('/florent'));
    expect(alertes).toHaveLength(1);
    expect(JSON.stringify(alertes[0].corps)).toContain('Rendez-vous avancé');
    depuis = services.appels.length;
    await partir();
    const emails = remis().filter((r) => r.url.endsWith('/email'));
    const sms = remis().filter((r) => r.url.endsWith('/sms'));
    expect(emails.map((e) => e.corps.objet)).toContain(`[Recette] Votre rendez-vous est déplacé au ${isoQuand(LUNDI_9H30)}`);
    expect(emails.find((e) => e.corps.objet.includes('déplacé'))!.corps.texte).toContain('Votre rendez-vous est bien déplacé au');
    expect(sms.some((x) => x.corps.texte.includes('votre rendez-vous est bien déplacé au'))).toBe(true);
    // Rien pour Bruno, sinon la proposition du créneau qu'Alice vient de rendre (la cascade).
    expect(emails.filter((e) => e.corps.texte.includes('Bonjour Bruno,')).map((e) => e.corps.objet)).toEqual(['[Recette] Un créneau s’est libéré plus tôt']);
  });

  it('la cascade : le créneau rendu par Alice est proposé à Bruno, une fois', async () => {
    await confirmer(ja);
    const cascade = base.query('SELECT id, debut, source_seance_id FROM creneaux_liberes WHERE source_seance_id = ?', 'a') as any[];
    expect(cascade).toHaveLength(1);
    expect(cascade[0].debut).toBe(LUNDI_9H30 + 2 * JOUR);
    expect(propositions().filter((p) => p.cle_unicite.includes(cascade[0].id)).map((p) => p.objet_id)).toEqual(['b']);
    await partir();
    const jb2 = jetonPour('Bruno');
    expect((await lire(jb2)).corps).toMatchObject({ etat: 'propose', propose: isoDeParis(LUNDI_9H30 + 2 * JOUR) });
    // L'ancien lien de Bruno, lui, dit toujours « pris » : il visait l'autre créneau.
    expect((await lire(jb)).corps.etat).toBe('pris');
  });

  it('le rendez-vous a changé depuis l’envoi : « ce lien ne correspond plus »', async () => {
    expect((await deplacerSeance(base as unknown as D1Database, {
      seanceId: 'b', nouveauDebut: LUNDI_9H30 + 6 * JOUR, revisionAttendue: 0, prevenir: false }, 'florent', MAINTENANT)).faite).toBe(true);
    expect((await lire(jb)).corps).toEqual({ ok: true, etat: 'change' });
    expect((await confirmer(jb)).corps).toEqual({ ok: true, etat: 'change' });
    expect(base.query('SELECT debut FROM seances WHERE id = ?', 'b')).toEqual([{ debut: LUNDI_9H30 + 6 * JOUR }]);
  });

  it('le créneau est devenu trop proche : « n’est plus proposé », rien ne bouge', async () => {
    executer(base, "UPDATE reglages SET valeur = 2000 WHERE cle = 'liste_attente_creneau_min_h'");
    expect((await lire(ja)).corps).toEqual({ ok: true, etat: 'expire', actuel: isoDeParis(LUNDI_9H30 + 2 * JOUR) });
    expect((await confirmer(ja)).corps.etat).toBe('expire');
    expect(compter(base, 'creneaux_liberes', 'pris_par IS NOT NULL')).toBe(0);
  });

  it('un autre rendez-vous a pris la place entre-temps : « pris »', async () => {
    seance('e', 'c0', LUNDI_9H30 + 30 * MINUTE, { liste_attente: 0 });
    expect((await lire(ja)).corps.etat).toBe('pris');
    expect((await confirmer(ja)).corps.etat).toBe('pris');
  });

  it('une proposition pas encore partie s’annule quand le créneau est pris', async () => {
    // L'e-mail de Bruno n'est pas encore parti quand Alice confirme.
    const premier = base.query("SELECT cle_unicite FROM ordres WHERE objet_id = 'b' AND modele_cle = 'creneau_libere'")[0] as any;
    base.query("UPDATE ordres SET etat = 'prevu' WHERE cle_unicite = ?", premier.cle_unicite);
    await confirmer(ja);
    await partir();
    expect(base.query('SELECT etat FROM ordres WHERE cle_unicite = ?', premier.cle_unicite)).toEqual([{ etat: 'annule' }]);
  });
});

/** « lundi 11 janvier à 9 h 30 » : la date comme la dit le message. */
import { quand as isoQuand } from '../src/clients/messages-seances';
