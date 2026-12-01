/**
 * La lettre d'information, côté gestion (SPEC §14.5, §14.12 point 2) :
 * `POST /v1/newsletter` remet l'adresse à Make, qui l'inscrit dans Brevo.
 *
 * **Gestion n'en garde rien.** Une personne qui s'inscrit à la lettre n'est pas
 * une personne accompagnée : son adresse ne touche pas la base des clients, qui
 * n'est lue que pour l'interrupteur de la porte. Pas d'ordre non plus : un
 * ordre se compose au départ depuis une fiche (§14.6), et il n'y en a pas. La
 * remise se fait donc tout de suite, dans la réponse ; si Make ne la prend pas,
 * c'est une panne, et la page le dit — la personne peut réessayer.
 *
 * **Hors production, l'adresse est détournée** vers `DETOURNEMENT_EMAIL`, comme
 * les e-mails (§14.6) : une recette ne doit jamais faire d'une vraie adresse un
 * contact Brevo. Sans adresse de détournement valide, rien ne part.
 */
import { OK, invalide, refuser, valider, inscriptionNewsletter, type ContactBrevo, type Reponse } from '@luminose/contrat';
import type { Env } from '../../env';
import { baseClients, clientsReliee } from '../base';
import { EN_TETE_SECRET_MAKE } from '../ordres';

const INTERRUPTEUR = "SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'";

/** Le délai donné à Make pour prendre l'adresse ; la porte attend dix secondes au plus. */
const DELAI_MS = 8_000;

/** Une adresse, et une seule : ni liste, ni nom, ni espace. */
const ADRESSE_UNIQUE = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/;

type Configuration = { webhook: string; secret: string; detournement: string | null };

/**
 * Le webhook, le secret, et hors production l'adresse de détournement — ou
 * `null` : rien ne peut partir. C'est `ENVIRONNEMENT === 'production'`, et lui
 * seul, qui autorise l'adresse reçue.
 */
export const configurationNewsletter = (env: Env): Configuration | null => {
  const webhook = env.MAKE_WEBHOOK_CONTACT_BREVO?.trim();
  const secret = env.MAKE_SECRET?.trim();
  if (!webhook || !/^https:\/\//.test(webhook) || !secret) return null;
  if (env.ENVIRONNEMENT === 'production') return { webhook, secret, detournement: null };
  const detournement = env.DETOURNEMENT_EMAIL?.trim() ?? '';
  return ADRESSE_UNIQUE.test(detournement) ? { webhook, secret, detournement } : null;
};

/**
 * Inscrire une adresse. Requêtes : une lecture (l'interrupteur), puis un appel
 * à Make. Le champ piège a déjà été vu par la porte ; gestion revalide le
 * reste, et refuse un envoi qui le remplirait (`invalide`, sans champ nommé).
 */
export const inscrireNewsletter = async (env: Env, envoi: unknown): Promise<Reponse> => {
  const v = valider(inscriptionNewsletter, envoi);
  if (!v.valide) return v.refus;
  if (v.donnees.site_web) return invalide();
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');

  const reglage = await baseClients(env).prepare(INTERRUPTEUR).first<{ valeur: number }>();
  if (Number(reglage?.valeur ?? 0) !== 1) return refuser('ferme');

  // Sans webhook : la porte n'a nulle part où remettre l'adresse. Un refus, pas une panne —
  // c'est un état voulu tant que le scénario n'existe pas, et la page dit de réessayer plus tard.
  const configuration = configurationNewsletter(env);
  if (!configuration) return refuser('ferme');

  const contact: ContactBrevo = {
    type: 'contact.brevo',
    email: configuration.detournement ?? v.donnees.email,
    recette: configuration.detournement !== null,
  };
  // L'adresse d'un webhook vaut un droit d'envoi : l'erreur levée ne la porte pas.
  let reponse: Response;
  try {
    reponse = await fetch(configuration.webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [EN_TETE_SECRET_MAKE]: configuration.secret },
      body: JSON.stringify(contact),
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch {
    throw new Error('incident: make_injoignable');
  }
  if (!reponse.ok) throw new Error('incident: make_refuse');
  return OK;
};
