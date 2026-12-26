/**
 * @luminose/pratique — les règles de la pratique (SPEC §14.3).
 *
 * Des fonctions pures : ni base, ni réseau, ni API Workers, aucune dépendance.
 * Ce paquet est au domaine des clients ce que `editorial` est aux contenus.
 * Il porte la désignation d'un client (S1), le temps de Paris, le calcul des
 * créneaux et de la fenêtre de réservation, et la liste d'attente (K1) — et ces
 * règles ne vivent nulle part ailleurs.
 */
export { normaliserEmail, normaliserNom, nomRecherche, cleClient } from './client.ts';
export { instantDeParis, isoDeParis, jourDeParis, jourDeLaSemaine, jourSuivant, instantDepuisIso, instantDuRappel } from './temps.ts';
export { heureLue, heurePleine, dateLue, lignesAdresse } from './ecriture.ts';
export type { Adresse } from './ecriture.ts';
export { segmentsSms, telephoneInternational, composerSms, signesHorsSms } from './sms.ts';
export { creneauxLibres, verifierCreneau } from './creneaux.ts';
export type { TypeDeSeance, Plage, Horaires, Occupation, DemandeDeCreneaux, VerdictDeCreneau } from './creneaux.ts';
export { quiPrevenir } from './attente.ts';
export type { CreneauLibere, SeanceEnAttente, ReglagesAttente } from './attente.ts';
export {
  composerCourriel, lireMiseEnPage, SMS_EXPEDITEUR, retirerLignesVides, MISE_EN_PAGE_DEFAUT, COULEURS_ACCENT, COULEURS_COURRIEL,
  familleDuMessage, faitsDuMessage, coordonneesBancaires, ibanLisible, ibanValide, bicValide, entreeDe,
} from './courriel.ts';
export type { MiseEnPage, Famille, Fait, Courriel } from './courriel.ts';
export { composerAlerte } from './alerte.ts';
export type { Alerte, FaitAlerte, TonAlerte } from './alerte.ts';
export {
  FLUX, TYPOLOGIES, NATURES, QUI, ALERTES_FLUX, CANAUX_ALERTE, DELAIS_FLUX, LIMITES_FLUX, REGLAGES_DES_RAPPELS, effetsDuFlux, declencheursDuFlux,
  causesDeBlocage, modulesBloques,
} from './flux.ts';
export type {
  TypologieFlux, QuiDeclenche, NatureEffet, CanalFlux, SelonLeType, SorteSignalement, EffetFlux, DeclencheurFlux, PartieFlux,
  EtatBloquant, CauseBlocage,
} from './flux.ts';
export { ACTEURS, ETAPES_PARCOURS, FAMILLES_PARCOURS, tousLesParcours, parcoursDuRendezVous, effetsDuParcours } from './parcours.ts';
export type { Acteur, Suite, Noeud, Branche, Regle, Phase, Parcours, TypeDuParcours, ReglagesDuParcours } from './parcours.ts';
