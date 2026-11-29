-- Le 29/11/2026, Florent : « il me faudra un autre type de séance pour le
-- breathwork, c'est la séance de suivi d'intégration : 30 min en visio ou tel
-- ou présence ». Posée depuis la console seulement ; le mode (sur place, visio,
-- téléphone) se choisit au moment de poser. Le montant se règle dans
-- Réglages › Types de rendez-vous.
INSERT INTO types_seance (
  id, cle, libelle, nature, duree_min, marge_apres_min, pas_min, lieu,
  montant_centimes, etat_paiement_defaut, questionnaire_requis, conditions_annulation,
  liste_attente_proposee, fenetre_debut_h, fenetre_fin_h, questions,
  reservable_en_ligne, actif, ordre, created_at, updated_at
) VALUES
  ('3c1f8e52-7a4d-4b9e-9f2a-5d6e8b1c0a47', 'suivi_integration', 'Séance de suivi d’intégration', 'seance',
   30, 0, 30, 'visio_ou_appel', 0, 'a_payer', 0, 1, 0, 24, 4392, '[]', 0, 1, 7, 1795910400000, 1795910400000);
