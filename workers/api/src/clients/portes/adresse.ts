/**
 * `POST /v1/adresse/connue` (Florent, 21/12/2026) : le site demande, juste après les
 * coordonnées, s'il doit afficher l'écran « Votre adresse », et la question « Avez-vous déjà
 * fait du breathwork avec moi ? », la date de naissance et la profession, la personne
 * de confiance (26/12/2026). Gestion répond oui ou non,
 * et rien d'autre : ni l'adresse, ni l'existence d'une fiche quand le téléphone ne
 * correspond pas (dejaConnu, fiches.ts). Rien n'est écrit. Deux requêtes : l'interrupteur
 * de la porte, puis la fiche.
 */
import { invalide, refuser, valider, champPiegeRempli, adresseConnue as schema, type Reponse } from '@luminose/contrat';
import type { Env } from '../../env';
import { baseClients, clientsReliee } from '../base';
import { dejaConnu } from '../fiches';

export const adresseADemander = async (env: Env, envoi: unknown, maintenant = Date.now()): Promise<Reponse> => {
  if (champPiegeRempli(envoi)) return invalide();
  const v = valider(schema, envoi);
  if (!v.valide) return v.refus;
  if (!clientsReliee(env)) throw new Error('incident: base_non_reliee');
  const db = baseClients(env);
  const ouverte = await db.prepare("SELECT valeur FROM reglages WHERE cle = 'porte_publique_ouverte'").first<{ valeur: number }>();
  if (Number(ouverte?.valeur ?? 0) !== 1) return refuser('ferme');
  const i = v.donnees.identite;
  const connu = await dejaConnu(db, i, maintenant);
  return { ok: true, a_demander: !connu.adresse, deja_pratique: connu.pratique, profil_connu: connu.profil, confiance_connue: connu.confiance } as Reponse;
};
