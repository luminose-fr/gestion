/**
 * Worker de la porte — api-recette.luminose.fr (SPEC §14.3, §14.5).
 *
 * Ce qu'elle accepte, et rien d'autre :
 *
 *   POST    /v1/questionnaires           → PortePublique.questionnaire
 *   POST    /v1/questionnaires/lien      → PortePublique.lienQuestionnaire
 *   POST    /v1/questionnaires/lien/etat → PortePublique.etatLienQuestionnaire (lot 8)
 *   GET     /v1/reservation/creneaux     → PortePublique.creneaux   (phase R1)
 *   POST    /v1/reservation              → PortePublique.reserver   (phase R1)
 *   POST    /v1/reservation/blocage      → PortePublique.bloquerCreneau (15/12/2026)
 *   POST    /v1/newsletter               → PortePublique.newsletter (§14.12)
 *   POST    /v1/inscriptions             → PortePublique.inscrire        (§14.6.6)
 *   POST    /v1/inscriptions/etat        → PortePublique.etatInscription
 *   POST    /v1/inscriptions/code-promo  → PortePublique.codePromo
 *   POST    /v1/inscriptions/paiement    → PortePublique.paiementInscription
 *   POST    /v1/inscriptions/blocage     → PortePublique.bloquerPlace   (15/12/2026)
 *   POST    /v1/paiement-seance          → PortePublique.paiementSeance
 *   POST    /v1/paiement-seance/etat     → PortePublique.etatPaiementSeance
 *   POST    /v1/paiement-seance/adresse  → PortePublique.adressePaiementSeance
 *   POST    /v1/adresse/connue           → PortePublique.adresseConnue          (21/12/2026)
 *   POST    /v1/paiement-seance/reglement → PortePublique.reglementSeance       (21/12/2026)
 *   POST    /v1/inscriptions/reglement   → PortePublique.reglementInscription  (21/12/2026)
 *   POST    /v1/creneau-libere           → PortePublique.creneauLibere          (§14.6.8)
 *   POST    /v1/creneau-libere/confirmer → PortePublique.confirmerCreneauLibere
 *   GET     /v1/oracle/prix              → PortePublique.prixOracle             (§14.6.9, 22/12/2026)
 *   POST    /v1/oracle/commande          → PortePublique.commanderOracle        (§14.6.9, lot 7)
 *   POST    /v1/oracle/etat              → PortePublique.etatCommandeOracle
 *   OPTIONS sur les deux                 → la réponse de CORS, sans gestion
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
  porterPublique, QUESTIONNAIRE, LIEN, ETAT_LIEN, RESERVATION, CRENEAUX, NEWSLETTER, INSCRIPTION, ETAT_INSCRIPTION, CODE_PROMO, PAIEMENT_SEANCE,
  PAIEMENT_INSCRIPTION,
  ETAT_PAIEMENT_SEANCE, ADRESSE_PAIEMENT_SEANCE, ADRESSE_CONNUE, REGLEMENT_SEANCE, REGLEMENT_INSCRIPTION, CRENEAU_LIBERE, CONFIRMER_CRENEAU, PRIX_ORACLE, COMMANDE_ORACLE, ETAT_COMMANDE_ORACLE,
  BLOCAGE_CRENEAU, BLOCAGE_PLACE,
} from './publique.ts';
import { pageDEssai, entetesDeLaPage } from './essai/page.ts';

export type { Env } from './env.ts';

const PUBLIQUES = {
  '/v1/questionnaires': QUESTIONNAIRE, '/v1/questionnaires/lien': LIEN, '/v1/questionnaires/lien/etat': ETAT_LIEN, '/v1/reservation': RESERVATION, '/v1/newsletter': NEWSLETTER,
  '/v1/inscriptions': INSCRIPTION, '/v1/inscriptions/etat': ETAT_INSCRIPTION,
  '/v1/inscriptions/code-promo': CODE_PROMO, '/v1/inscriptions/paiement': PAIEMENT_INSCRIPTION,
  '/v1/paiement-seance': PAIEMENT_SEANCE, '/v1/paiement-seance/etat': ETAT_PAIEMENT_SEANCE,
  '/v1/paiement-seance/adresse': ADRESSE_PAIEMENT_SEANCE, '/v1/adresse/connue': ADRESSE_CONNUE,
  '/v1/paiement-seance/reglement': REGLEMENT_SEANCE, '/v1/inscriptions/reglement': REGLEMENT_INSCRIPTION,
  '/v1/creneau-libere': CRENEAU_LIBERE, '/v1/creneau-libere/confirmer': CONFIRMER_CRENEAU,
  '/v1/oracle/commande': COMMANDE_ORACLE, '/v1/oracle/etat': ETAT_COMMANDE_ORACLE,
  '/v1/reservation/blocage': BLOCAGE_CRENEAU, '/v1/inscriptions/blocage': BLOCAGE_PLACE,
} as const;

export default {
  async fetch(requete: Request, env: Env): Promise<Response> {
    const { pathname, host } = new URL(requete.url);

    if (env.ORIGINE_ESSAI && host === new URL(env.ORIGINE_ESSAI).host) {
      if (env.ENVIRONNEMENT === 'recette' && env.ORIGINE_PORTE && requete.method === 'GET' && pathname === '/') {
        return new Response(pageDEssai(env.ORIGINE_PORTE), { status: 200, headers: entetesDeLaPage(env.ORIGINE_PORTE) });
      }
      return introuvable();
    }

    const publique = Object.hasOwn(PUBLIQUES, pathname) ? PUBLIQUES[pathname as keyof typeof PUBLIQUES] : null;

    if (publique && requete.method === 'POST') return porterPublique(requete, env, publique);
    // Les lectures : GET, sans corps ni préliminaire (des requêtes simples au sens de CORS).
    if (pathname === '/v1/reservation/creneaux' && requete.method === 'GET') return porterPublique(requete, env, CRENEAUX);
    if (pathname === '/v1/oracle/prix' && requete.method === 'GET') return porterPublique(requete, env, PRIX_ORACLE);
    if (publique && requete.method === 'OPTIONS') {
      if (!env.ORIGINE_SITE) { journaliser('porte.non_configuree'); return panne(); }
      return preliminaire(origineARendre(requete, originesAdmises(env)));
    }
    return introuvable();
  },
};
