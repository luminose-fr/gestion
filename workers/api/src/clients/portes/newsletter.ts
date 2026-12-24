/**
 * La lettre d'information, côté gestion (SPEC §14.5, §14.12 point 2, §14.6.9) :
 * `POST /v1/newsletter` inscrit l'adresse dans Brevo, directement (v3.19).
 *
 * **Gestion n'en garde rien.** Une personne qui s'inscrit à la lettre n'est pas
 * une personne accompagnée : son adresse ne touche pas la base des clients, qui
 * n'est lue que pour l'interrupteur de la porte et le numéro de la liste. Pas
 * d'ordre non plus : un ordre se compose au départ depuis une fiche (§14.6), et
 * il n'y en a pas. L'inscription se fait donc tout de suite, dans la réponse ;
 * si Brevo ne la prend pas, c'est une panne, et la page le dit — la personne
 * peut réessayer.
 *
 * **Aucun détournement hors production** (Florent, 24/12/2026) : la recette a sa
 * propre liste Brevo, et Brevo n'écrit pas à la personne en l'y ajoutant.
 */
import { OK, invalide, refuser, valider, inscriptionNewsletter, type Reponse } from '@luminose/contrat';
import type { Env } from '../../env';
import { baseClients, clientsReliee } from '../base';
import { cleBrevo, inscrireContact } from '../brevo';

const LECTURE = "SELECT cle, valeur FROM reglages WHERE cle IN ('porte_publique_ouverte', 'newsletter_liste_brevo')";

/**
 * Inscrire une adresse. Requêtes : une lecture (l'interrupteur et la liste),
 * la clé Brevo (une lecture de la base éditoriale), puis un appel à Brevo. Le
 * champ piège a déjà été vu par la porte ; gestion revalide le reste, et
 * refuse un envoi qui le remplirait (`invalide`, sans champ nommé).
 *
 * Sans clé ou sans liste réglée : la panne (`incident: newsletter_en_attente`) —
 * la page dit de réessayer et donne le téléphone ; Réglages montre ce qui manque.
 */
export const inscrireNewsletter = async (env: Env, envoi: unknown): Promise<Reponse> => {
  const v = valider(inscriptionNewsletter, envoi);
  if (!v.valide) return v.refus;
  if (v.donnees.site_web) return invalide();
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');

  const lus = await baseClients(env).prepare(LECTURE).all<{ cle: string; valeur: number }>();
  const reglage = (cle: string) => Number(lus.results.find((r) => r.cle === cle)?.valeur ?? 0);
  if (reglage('porte_publique_ouverte') !== 1) return refuser('ferme');

  const liste = reglage('newsletter_liste_brevo');
  const cle = await cleBrevo(env);
  if (!liste || !cle) throw new Error('incident: newsletter_en_attente');

  const issue = await inscrireContact(cle, { email: v.donnees.email, liste });
  // Ni l'adresse, ni la réponse de Brevo ne sortent : un motif court, que la porte réduit à son code.
  if (issue.issue !== 'fait') throw new Error(`incident: brevo_${issue.issue}`);
  return OK;
};
