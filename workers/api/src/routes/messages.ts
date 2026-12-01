/**
 * Les modèles des e-mails et des SMS automatiques — `/api/messages` (Réglages › Pratique
 * › Messages, retours du 28/11/2026). Lire la version courante de chacun ;
 * en écrire une nouvelle, sous la condition de la version lue.
 */
import { z } from 'zod';
import { baseClients } from '../clients/base';
import { CLES_MESSAGES, MESSAGES_SMS, ecrireMessage, ecrireMiseEnPage, lireMessages } from '../clients/messages';
import { Refus } from '../refus';
import { famille, corps, valider } from './clients-commun';

export const messages = famille();

messages.get('/', async (c) => c.json(await lireMessages(baseClients(c.env))));

const PERIMEE = 'Ce message a été modifié entre-temps : rechargez la page pour voir la version enregistrée.';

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
 * Le texte d'un SMS (§14.6.3). Vide : le SMS de ce moment ne part plus. Quatre
 * SMS au plus, comme le contrat ; le compte exact (GSM ou Unicode) est à
 * l'écran (`segmentsSms`). Déclarée avant `/:cle`, pour la même raison.
 */
const EcritureSms = z.strictObject({
  corps: z.string().trim().max(600),
  version: z.number().int().min(0),
});

messages.put('/sms/:cle', async (c) => {
  const { cle } = valider(z.strictObject({ cle: z.enum(MESSAGES_SMS) }), { cle: c.req.param('cle') });
  const { corps: texte, version } = await corps(c, EcritureSms);
  const nouvelle = await ecrireMessage(baseClients(c.env), cle, null, texte, version, Date.now(), 'sms');
  if (nouvelle === null) throw new Refus(PERIMEE, 409);
  return c.json({ cle, canal: 'sms', version: nouvelle });
});

const Ecriture = z.strictObject({
  objet: z.string().trim().min(1).max(200),
  corps: z.string().trim().min(1).max(10_000),
  version: z.number().int().min(0),
});

messages.put('/:cle', async (c) => {
  const { cle } = valider(z.strictObject({ cle: z.enum(CLES_MESSAGES) }), { cle: c.req.param('cle') });
  const { objet, corps: texte, version } = await corps(c, Ecriture);
  const nouvelle = await ecrireMessage(baseClients(c.env), cle, objet, texte, version, Date.now());
  if (nouvelle === null) throw new Refus(PERIMEE, 409);
  return c.json({ cle, version: nouvelle });
});
