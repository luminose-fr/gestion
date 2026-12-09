/**
 * Réglages › Alertes : les appareils qui reçoivent les alertes de Florent par
 * notification web (SPEC §14.6.4, §14.6.9 ; `clients/appareils.ts`).
 *
 * Aucune route ne rend l'adresse d'un appareil : l'écran reçoit des empreintes,
 * et recalcule celle de son propre abonnement pour savoir s'il en est.
 */
import { z } from 'zod';
import { baseClients } from '../clients/base';
import {
  abonner, adresseDeNotificationConnue, clesVapid, desabonner, listerAppareils, notifierLesAppareils,
} from '../clients/appareils';
import { lieuDesAlertes } from '../clients/notifications';
import { Refus } from '../refus';
import { famille, corps, valider } from './clients-commun';

export const appareils = famille();

/** La clé publique (`null` : les notifications sont en attente) et les appareils abonnés. Une requête. */
appareils.get('/', async (c) => c.json({
  clePublique: clesVapid(c.env)?.publique ?? null,
  appareils: await listerAppareils(baseClients(c.env)),
}));

const base64Url = (min: number, max: number) => z.string().regex(/^[A-Za-z0-9_-]+$/).min(min).max(max);
const Abonnement = z.strictObject({
  adresse: z.string().max(1000).refine(adresseDeNotificationConnue, 'Ce service de notifications n’est pas connu.'),
  p256dh: base64Url(80, 100),
  auth: base64Url(16, 32),
  nom: z.string().trim().max(60).regex(/^[^<>\r\n]*$/).default(''),
});

/** S'abonner (ou renouveler ses clés). Un lot de deux instructions. */
appareils.post('/', async (c) => {
  if (!clesVapid(c.env)) throw new Refus('Les notifications ne sont pas encore prêtes : il manque les clés VAPID du Worker.', 409);
  const a = await corps(c, Abonnement);
  return c.json({ id: await abonner(baseClients(c.env), a, Date.now()) });
});

/** Ne plus recevoir sur cet appareil. */
appareils.delete('/:id', async (c) => {
  const { id } = valider(z.strictObject({ id: base64Url(22, 22) }), { id: c.req.param('id') });
  await desabonner(baseClients(c.env), id);
  return c.json({ ok: true });
});

/**
 * Une notification d'essai, à cet appareil seulement. Rend ce qui s'est passé,
 * pour que l'écran le dise : déposée, ou l'abonnement disparu.
 */
appareils.post('/:id/essai', async (c) => {
  const { id } = valider(z.strictObject({ id: base64Url(22, 22) }), { id: c.req.param('id') });
  const cles = clesVapid(c.env);
  if (!cles) throw new Refus('Les notifications ne sont pas encore prêtes : il manque les clés VAPID du Worker.', 409);
  const lieu = lieuDesAlertes(c.env);
  const r = await notifierLesAppareils(baseClients(c.env), cles, {
    titre: `${lieu.recette ? '[Recette] ' : ''}Essai des alertes`,
    texte: 'Cet appareil recevra les alertes de la console.',
    lien: `${lieu.origine}/#reglages/alertes`,
  }, Date.now(), id);
  if (!r.abonnes) throw new Refus('Cet appareil n’est plus abonné.', 404);
  return c.json({ deposee: r.atteints === 1, perime: r.perimes === 1 });
});

