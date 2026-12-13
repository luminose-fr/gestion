-- Lot 5 du 13/12/2026 : le rappel du questionnaire de santé.
--
-- Un e-mail à la personne, J-3 par défaut (72 h, lus en jours entiers, à l'heure
-- des rappels), seulement si le questionnaire demandé n'est pas arrivé, une seule
-- fois pour la séance. 0 : pas de rappel.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('rappel_questionnaire_avant_h', 72, 1797206400000, 1797206400000);

-- Le texte du brief. Le champ `questionnaire`, seul sur sa ligne, devient le bouton
-- « Remplir le questionnaire de santé ».
INSERT OR IGNORE INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at) VALUES
  ('email-questionnaire-rappel-1', 'questionnaire_rappel', 'email', 'commun', 1,
   'Votre questionnaire de santé avant le {{jour}}',
   'Bonjour {{prenom}},

Votre questionnaire de santé n’est pas encore arrivé. Il est nécessaire avant votre séance du {{quand}}.

{{questionnaire}}

À bientôt,
Florent', 1797206400000, 1797206400000);
