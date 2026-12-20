/**
 * L'Oracle (SPEC §14.6.9, lot 7 ; lot 10 du 20/12/2026 ; `clients/oracle.ts`) : la liste
 * des commandes passées sur le site, la page de chacune, et ce que Florent en fait —
 * « Marquer expédiée », la remettre « à expédier », ou annuler une commande dont le
 * paiement n'est jamais venu.
 */
import { z } from 'zod';
import { baseClients } from '../clients/base';
import {
  annulerCommande, etatOracle, lireCommande, lireCommandes, lireComptes, marquerExpediee, remettreAExpedier,
} from '../clients/oracle';
import { corps, famille, Invalide, valider } from './clients-commun';
import { Refus } from '../refus';
import { lireFactureQonto } from '../qonto';

export const oracle = famille();

/** L'état de la page de commande, et les nombres de la navigation. Une requête. */
oracle.get('/', async (c) => c.json({ page: etatOracle(c.env), comptes: await lireComptes(baseClients(c.env)) }));

/**
 * La liste : en POST, pour que la recherche — un nom, une adresse e-mail — ne passe
 * jamais dans une adresse (§15.2, règle 3).
 */
const Liste = z.strictObject({
  onglet: z.enum(['a_expedier', 'expediees', 'toutes']).optional(),
  q: z.string().max(120).optional(),
  tri: z.enum(['date', 'personne', 'ville', 'qte', 'montant', 'etat']).optional(),
  sens: z.enum(['asc', 'desc']).optional(),
  page: z.number().int().min(0).max(10_000).optional(),
});
oracle.post('/liste', async (c) => {
  const f = await corps(c, Liste);
  return c.json({ page: etatOracle(c.env), ...(await lireCommandes(baseClients(c.env), f, Date.now())) });
});

/**
 * Une commande. La facture se relit chez Qonto (brouillon ou finalisée) ; Qonto
 * injoignable, la page s'affiche quand même et le dit.
 */
oracle.get('/:id', async (c) => {
  const commande = await lireCommande(baseClients(c.env), c.req.param('id'));
  if (!commande) throw new Refus('Cette commande n’existe pas, ou plus.', 404);
  const qonto = commande.facture ? await lireFactureQonto(c.env, commande.facture.id) : null;
  return c.json({ ...commande, facture: commande.facture ? { ...commande.facture, qonto } : null });
});

const Expedition = z.strictObject({ numeroSuivi: z.string().trim().max(80).nullable().optional() });
oracle.post('/:id/expediee', async (c) => {
  // Un corps vide reste accepté : « Marquer expédiée » sans numéro de suivi.
  const texte = await c.req.text();
  let envoi: unknown;
  try { envoi = texte.trim() ? JSON.parse(texte) : {}; } catch { throw new Invalide(['corps']); }
  const { numeroSuivi } = valider(Expedition, envoi);
  await marquerExpediee(baseClients(c.env), c.req.param('id'), Date.now(), numeroSuivi || null);
  return c.json({ ok: true });
});

oracle.post('/:id/a-expedier', async (c) => {
  await remettreAExpedier(baseClients(c.env), c.req.param('id'), Date.now());
  return c.json({ ok: true });
});

oracle.post('/:id/annuler', async (c) => {
  await annulerCommande(baseClients(c.env), c.req.param('id'), Date.now());
  return c.json({ ok: true });
});
