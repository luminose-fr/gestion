/**
 * Worker de la porte — api-recette.luminose.fr (SPEC §14.3, §14.5).
 *
 * Ce qu'elle accepte, et rien d'autre :
 *
 *   POST    /v1/questionnaires           → PortePublique.questionnaire
 *   POST    /v1/questionnaires/lien      → PortePublique.lienQuestionnaire
 *   GET     /v1/reservation/creneaux     → PortePublique.creneaux   (phase R1)
 *   POST    /v1/reservation              → PortePublique.reserver   (phase R1)
 *   POST    /v1/newsletter               → PortePublique.newsletter (§14.12)
 *   POST    /v1/inscriptions             → PortePublique.inscrire        (§14.6.6)
 *   POST    /v1/inscriptions/etat        → PortePublique.etatInscription
 *   POST    /v1/paiement-seance          → PortePublique.paiementSeance
 *   POST    /v1/paiement-seance/etat     → PortePublique.etatPaiementSeance
 *   POST    /v1/paiement-seance/adresse  → PortePublique.adressePaiementSeance
 *   OPTIONS sur les deux                 → la réponse de CORS, sans gestion
 *   POST    /service/v1/confirmations    → PorteService.confirmation
 *   POST    /service/v1/stripe           → PorteService.stripe (annonce signée, corps brut)
 *
 * Toute autre adresse ou méthode : 404, corps vide.
 *
 * En recette seulement, l'hôte de la page d'essai (`ORIGINE_ESSAI`,
 * essai-recette) sert cette page sur `GET /`, et rien d'autre — pas même les
 * adresses de la porte : chaque origine a son rôle, et CORS s'essaie entre les
 * deux. Le site de recette (`ORIGINE_SITE`, recette.luminose.fr) est admis aussi.
 *
 * Ce Worker n'importe rien de `workers/api` : il ne connaît de gestion que les
 * interfaces de `packages/contrat`. Il ne journalise jamais le corps, l'adresse
 * IP, l'en-tête `Authorization` ni la référence d'un lien : une panne se dit
 * par un code fixe (reponses.ts).
 */
import type { Env } from './env.ts';
import { introuvable, journaliser, panne } from './reponses.ts';
import { preliminaire, origineARendre, originesAdmises } from './cors.ts';
import {
  porterPublique, QUESTIONNAIRE, LIEN, RESERVATION, CRENEAUX, NEWSLETTER, INSCRIPTION, ETAT_INSCRIPTION, PAIEMENT_SEANCE,
  ETAT_PAIEMENT_SEANCE, ADRESSE_PAIEMENT_SEANCE,
} from './publique.ts';
import { porterService, porterStripe } from './service.ts';
import { pageDEssai, entetesDeLaPage } from './essai/page.ts';

export type { Env } from './env.ts';

const PUBLIQUES = {
  '/v1/questionnaires': QUESTIONNAIRE, '/v1/questionnaires/lien': LIEN, '/v1/reservation': RESERVATION, '/v1/newsletter': NEWSLETTER,
  '/v1/inscriptions': INSCRIPTION, '/v1/inscriptions/etat': ETAT_INSCRIPTION,
  '/v1/paiement-seance': PAIEMENT_SEANCE, '/v1/paiement-seance/etat': ETAT_PAIEMENT_SEANCE,
  '/v1/paiement-seance/adresse': ADRESSE_PAIEMENT_SEANCE,
} as const;

export default {
  async fetch(requete: Request, env: Env): Promise<Response> {
    const { pathname, host } = new URL(requete.url);

    if (env.ORIGINE_ESSAI && host === new URL(env.ORIGINE_ESSAI).host) {
      if (env.ENVIRONNEMENT === 'recette' && env.ORIGINE_PORTE && requete.method === 'GET' && pathname === '/') {
        const cle = /^pk_test_[A-Za-z0-9]+$/.test(env.STRIPE_CLE_PUBLIQUE ?? '') ? env.STRIPE_CLE_PUBLIQUE : undefined;
        return new Response(pageDEssai(env.ORIGINE_PORTE, cle), { status: 200, headers: entetesDeLaPage(env.ORIGINE_PORTE, !!cle) });
      }
      return introuvable();
    }

    const publique = Object.hasOwn(PUBLIQUES, pathname) ? PUBLIQUES[pathname as keyof typeof PUBLIQUES] : null;

    if (publique && requete.method === 'POST') return porterPublique(requete, env, publique);
    // Une lecture : GET, sans corps ni préliminaire (une requête simple au sens de CORS).
    if (pathname === '/v1/reservation/creneaux' && requete.method === 'GET') return porterPublique(requete, env, CRENEAUX);
    if (publique && requete.method === 'OPTIONS') {
      if (!env.ORIGINE_SITE) { journaliser('porte.non_configuree'); return panne(); }
      return preliminaire(origineARendre(requete, originesAdmises(env)));
    }
    if (requete.method === 'POST' && pathname === '/service/v1/confirmations') return porterService(requete, env);
    if (requete.method === 'POST' && pathname === '/service/v1/stripe') return porterStripe(requete, env);
    return introuvable();
  },
};
