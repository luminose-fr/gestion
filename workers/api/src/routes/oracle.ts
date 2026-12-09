/**
 * L'Oracle (SPEC §14.6.9, lot 7 ; `clients/oracle.ts`) : les commandes passées
 * sur le site, et ce que Florent en fait — « Marquer expédiée », ou annuler une
 * commande dont le paiement n'est jamais venu.
 */
import { baseClients } from '../clients/base';
import { annulerCommande, etatOracle, lireCommandes, marquerExpediee } from '../clients/oracle';
import { famille } from './clients-commun';

export const oracle = famille();

/** Les commandes, et l'état de la page de commande. Une requête. */
oracle.get('/', async (c) => c.json({ page: etatOracle(c.env), commandes: await lireCommandes(baseClients(c.env)) }));

oracle.post('/:id/expediee', async (c) => {
  await marquerExpediee(baseClients(c.env), c.req.param('id'), Date.now());
  return c.json({ ok: true });
});

oracle.post('/:id/annuler', async (c) => {
  await annulerCommande(baseClients(c.env), c.req.param('id'), Date.now());
  return c.json({ ok: true });
});
