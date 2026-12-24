/**
 * Les messages qui partent seuls — `/api/messages` (Réglages › Messages ; lot 07
 * de la refonte, 01/12/2026). Lire les textes et leurs états ; écrire une
 * version d'un texte commun ou adapté, sous la condition de la version lue ;
 * changer l'état d'un message pour un type ; relire les versions.
 */
import { z } from 'zod';
import { ibanValide, bicValide, SMS_EXPEDITEUR } from '@luminose/pratique';
import { baseClients } from '../clients/base';
import {
  CIBLE, CLES_MESSAGES, changerEtat, ecrireMessage, ecrireMiseEnPage, lireMessages, lireVersions, messageDe,
} from '../clients/messages';
import { etatDuFlux, marquerVu } from '../clients/flux';
import { Refus } from '../refus';
import { famille, corps, valider } from './clients-commun';

export const messages = famille();

messages.get('/', async (c) => c.json(await lireMessages(baseClients(c.env))));

/**
 * L'état du Flux (15/12/2026) : ce qui bloque un envoi, et les signalements
 * encore ouverts (`clients/flux.ts`). Déclaré avant `/:cle`.
 */
messages.get('/flux', async (c) => c.json(await etatDuFlux(c.env, baseClients(c.env), Date.now())));

/** « Marquer comme vu » un signalement du Flux. Une instruction. */
messages.post('/signalements/:id/vu', async (c) => {
  const { id } = valider(z.strictObject({ id: z.string().regex(/^[\w-]{1,64}$/) }), { id: c.req.param('id') });
  if (!(await marquerVu(baseClients(c.env), id, Date.now()))) throw new Refus('Ce signalement est déjà vu, ou n’existe pas.', 404);
  return c.json({ id });
});

const PERIMEE = 'Ce message a été modifié entre-temps : rechargez la page pour voir la version enregistrée.';

const cible = z.string().regex(CIBLE, 'Cible inconnue.');
const canal = z.enum(['email', 'sms']);

/**
 * Les textes et les états propres à une cible — un évènement, que la lecture
 * générale ne porte pas (onglet Messages d'un stage). Une lecture groupée.
 */
messages.get('/cible/:cible', async (c) => {
  const { cible: v } = valider(z.strictObject({ cible }), { cible: c.req.param('cible') });
  const db = baseClients(c.env);
  const [textes, etats] = await db.batch([
    db.prepare(`
      SELECT m.cle, m.canal, m.version, m.objet, m.corps, m.updated_at FROM messages_modeles m
      WHERE m.cible = ?1 AND m.deleted_at IS NULL
        AND m.version = (SELECT MAX(x.version) FROM messages_modeles x WHERE x.cle = m.cle AND x.canal = m.canal AND x.cible = ?1 AND x.deleted_at IS NULL)`).bind(v),
    db.prepare('SELECT cle, etat FROM messages_etats WHERE cible = ?1').bind(v),
  ]);
  return c.json({
    textes: (textes.results as Record<string, unknown>[]).map((t) => ({
      cle: t.cle, canal: t.canal, cible: v, version: Number(t.version), objet: t.objet ?? '', corps: t.corps, modifieLe: Number(t.updated_at),
    })),
    etats: (etats.results as { cle: string; etat: string }[]).map((e) => ({ ...e, cible: v })),
  });
});

/** Les versions d'un texte : « Versions », en haut de l'éditeur. */
messages.get('/:cle/versions', async (c) => {
  const q = valider(z.strictObject({ cle: z.enum(CLES_MESSAGES), canal, cible }), {
    cle: c.req.param('cle'), canal: c.req.query('canal') ?? 'email', cible: c.req.query('cible') ?? 'commun',
  });
  return c.json({ versions: await lireVersions(baseClients(c.env), q.cle, q.canal, q.cible) });
});

/**
 * La mise en page commune. Déclarée avant `/:cle` : sinon `mise-en-page` y
 * serait lu comme une clé de message, et refusé.
 */
const MiseEnPage = z.strictObject({
  miseEnPage: z.strictObject({
    couleur: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'La couleur s’écrit #RRVVBB.'),
    signatureNom: z.string().trim().max(120),
    signatureTitre: z.string().trim().max(200),
    mention: z.string().trim().max(300),
    lienTexte: z.string().trim().max(120),
    lienAdresse: z.union([z.literal(''), z.string().trim().max(300).regex(/^https:\/\/[^\s"'<>]+$/, 'L’adresse du lien commence par https://.')]),
    email: z.union([z.literal(''), z.string().trim().max(200).regex(/^[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}$/, 'L’adresse e-mail du pied n’est pas lisible.')]),
    finSms: z.string().trim().max(120),
    telephone: z.string().trim().max(40),
    // L'IBAN et le BIC, séparés depuis le 06/12/2026 : vérifiés ici, parce qu'une faute
    // de frappe enverrait l'argent d'une personne nulle part.
    iban: z.union([z.literal(''), z.string().trim().max(60).refine(ibanValide, 'Cet IBAN n’est pas valide : vérifiez-le, un signe à la fois.')]),
    bic: z.union([z.literal(''), z.string().trim().max(20).refine(bicValide, 'Le BIC s’écrit en 8 ou 11 signes.')]),
    // Gmail et Brevo (v3.19) : facultatifs, pour qu'une console d'avant puisse encore écrire.
    expediteurNom: z.string().trim().max(80).regex(/^[^\r\n<>"]*$/, 'Le nom d’expéditeur ne peut contenir ni guillemets ni chevrons.').optional().default(''),
    repondreA: z.union([z.literal(''), z.string().trim().max(200).regex(/^[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}$/, 'L’adresse de réponse n’est pas lisible.')]).optional().default(''),
    smsExpediteur: z.union([z.literal(''), z.string().trim().regex(SMS_EXPEDITEUR, 'L’expéditeur des SMS s’écrit en 11 lettres ou chiffres au plus, sans espace ni accent.')]).optional().default(''),
  }),
  version: z.number().int().min(0),
});

messages.put('/mise-en-page', async (c) => {
  const { miseEnPage, version } = await corps(c, MiseEnPage);
  const nouvelle = await ecrireMiseEnPage(baseClients(c.env), miseEnPage, version, Date.now());
  if (nouvelle === null) throw new Refus(PERIMEE, 409);
  return c.json({ version: nouvelle });
});

/**
 * Un texte : commun ou adapté (`cible`), par canal. Un e-mail a un objet et un
 * texte ; un SMS n'a pas d'objet, et un texte vide coupe le SMS de ce moment
 * (§14.6.3). Écrire un texte adapté rend le type `adapte`.
 */
const Ecriture = z.strictObject({
  canal: canal.default('email'),
  cible: cible.default('commun'),
  objet: z.string().trim().max(200).nullable().optional(),
  corps: z.string().trim().max(10_000),
  version: z.number().int().min(0),
});

messages.put('/:cle', async (c) => {
  const { cle } = valider(z.strictObject({ cle: z.enum(CLES_MESSAGES) }), { cle: c.req.param('cle') });
  const e = await corps(c, Ecriture);
  const m = messageDe(cle)!;
  if (!(m.canaux as readonly string[]).includes(e.canal)) throw new Refus('Ce message ne part pas par SMS.', 400);
  if (e.canal === 'email' && (!e.objet || !e.corps)) throw new Refus('L’objet et le texte sont obligatoires.', 400);
  if (e.canal === 'sms' && e.corps.length > 600) throw new Refus('Un SMS tient en 600 caractères au plus.', 400);
  const nouvelle = await ecrireMessage(baseClients(c.env), cle, e.canal === 'sms' ? null : e.objet!, e.corps, e.version, Date.now(), e.canal, e.cible);
  if (nouvelle === null) throw new Refus(PERIMEE, 409);
  return c.json({ cle, canal: e.canal, cible: e.cible, version: nouvelle });
});

/**
 * L'état d'un message pour un type, un type de stage ou un évènement :
 * `commun` (dont « Supprimer ce texte adapté »), `adapte`, `off`. Le texte
 * commun n'a pas d'état.
 */
messages.put('/:cle/etat', async (c) => {
  const { cle } = valider(z.strictObject({ cle: z.enum(CLES_MESSAGES) }), { cle: c.req.param('cle') });
  const e = await corps(c, z.strictObject({ cible, etat: z.enum(['commun', 'adapte', 'off']) }));
  // Les rendez-vous se coupent type par type ; les stages, qui n'ont qu'une colonne, se coupent sur le texte commun.
  if (e.cible === 'commun' && messageDe(cle)!.groupe !== 'stage') throw new Refus('Le texte commun n’a pas d’état : coupez le message type par type.', 400);
  await changerEtat(baseClients(c.env), cle, e.cible, e.etat, Date.now());
  return c.json({ cle, cible: e.cible, etat: e.etat });
});
