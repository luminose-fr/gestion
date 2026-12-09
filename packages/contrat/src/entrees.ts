/**
 * Les entrées que gestion ouvrira à la porte (SPEC §14.3) — des types, pas de
 * code. La phase S2b les exposera par des classes `WorkerEntrypoint` ; elles
 * vivent ici pour que la porte n'importe rien de `workers/api`.
 *
 * Une entrée reçoit l'envoi tel qu'il est arrivé (`unknown`) : gestion le
 * revalide (« zod à la frontière » — une liaison de service est une frontière).
 * Une panne n'est pas une réponse : l'entrée lève, la porte sert un 5xx.
 */
import type { Reponse } from './reponses.ts';

/**
 * L'autorisation refusée sur la porte de service : distincte d'un refus du
 * contrat, que Make pourrait prendre pour une réponse à son envoi. La porte la
 * sert en 401.
 */
export type AutorisationRefusee = { autorisation: 'refusee' };

export interface PortePublique {
  /** `POST /v1/questionnaires` (contrat §3.2). Toujours `{ ok: true }` quand il est enregistré ; jamais `lien_invalide`. */
  questionnaire(envoi: unknown): Promise<Reponse>;
  /**
   * `POST /v1/questionnaires/lien` (SPEC §14.5) : le lien vaut-il encore, à
   * l'ouverture de la page ? `{ ok: true }` ou `lien_invalide`. Rien n'est écrit.
   */
  lienQuestionnaire(envoi: unknown): Promise<Reponse>;
  /**
   * `GET /v1/reservation/creneaux` (contrat §3.1) : les paramètres de l'adresse,
   * lus en objet. `{ ok: true, creneaux }`, ou un refus. Rien n'est écrit.
   */
  creneaux(lecture: unknown): Promise<Reponse>;
  /** `POST /v1/reservation` (contrat §3.1) : `{ ok: true, reference, debut, fin }`, ou un refus. */
  reserver(envoi: unknown): Promise<Reponse>;
  /**
   * `POST /v1/newsletter` (SPEC §14.5) : `{ ok: true }` dès que Make a reçu
   * l'adresse, ou un refus. Gestion n'en garde rien.
   */
  newsletter(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/inscriptions` (contrat §3.3) : la place gardée, le montant fixé par gestion, l'adresse du paiement chez Stancer. */
  inscrire(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/inscriptions/code-promo` : le montant après le code, ou `code_invalide`. Rien n'est écrit. */
  codePromo(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/inscriptions/etat` : `recu`, `en_cours` ou `echoue`. */
  etatInscription(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/inscriptions/paiement` : payer une inscription par le lien reçu, sans redonner ses coordonnées. */
  paiementInscription(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/paiement-seance` (contrat §3.4) : le libellé, le montant, l'adresse de Stancer quand elle est prête. */
  paiementSeance(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/paiement-seance/adresse` : l'adresse de facturation d'une fiche qui n'en a pas, puis le paiement se prépare. */
  adressePaiementSeance(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/paiement-seance/etat` : `recu`, `en_cours` ou `echoue`. */
  etatPaiementSeance(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/creneau-libere` : ce que le lien d'un créneau libéré propose. Rien n'est écrit. */
  creneauLibere(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/creneau-libere/confirmer` : avancer le rendez-vous, si le créneau est encore libre. */
  confirmerCreneauLibere(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/oracle/commande` : la commande enregistrée, son montant, l'adresse de Stancer. */
  commanderOracle(envoi: unknown): Promise<Reponse>;
  /** `POST /v1/oracle/etat` : `recu`, `en_cours` ou `echoue`. */
  etatCommandeOracle(envoi: unknown): Promise<Reponse>;
}

export interface PorteService {
  /**
   * `POST /service/v1/confirmations` (contrat §4.2). `autorisation` : l'en-tête
   * `Authorization` tel que reçu, ou `null`.
   */
  confirmation(autorisation: string | null, envoi: unknown): Promise<Reponse | AutorisationRefusee>;
}
