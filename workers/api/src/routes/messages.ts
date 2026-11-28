/**
 * Les modèles des e-mails automatiques — `/api/messages` (Réglages › Pratique
 * › Messages, retours du 28/11/2026). Lire la version courante de chacun ;
 * en écrire une nouvelle, sous la condition de la version lue.
 */
import { z } from 'zod';
import { baseClients } from '../clients/base';
import { CLES_MESSAGES, ecrireMessage, lireMessages } from '../clients/messages';
import { Refus } from '../refus';
import { famille, corps, valider } from './clients-commun';

export const messages = famille();

messages.get('/', async (c) => c.json({ messages: await lireMessages(baseClients(c.env)) }));

const Ecriture = z.strictObject({
  objet: z.string().trim().min(1).max(200),
  corps: z.string().trim().min(1).max(10_000),
  version: z.number().int().min(0),
});

messages.put('/:cle', async (c) => {
  const { cle } = valider(z.strictObject({ cle: z.enum(CLES_MESSAGES) }), { cle: c.req.param('cle') });
  const { objet, corps: texte, version } = await corps(c, Ecriture);
  const nouvelle = await ecrireMessage(baseClients(c.env), cle, objet, texte, version, Date.now());
  if (nouvelle === null) throw new Refus('Ce message a été modifié entre-temps : rechargez la page pour voir la version enregistrée.', 409);
  return c.json({ cle, version: nouvelle });
});
