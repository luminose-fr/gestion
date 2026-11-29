-- L'effacement d'une personne (SPEC §14.2, règle 8 ; §14.11, phase S4 ; Annexe C).
--
-- La trace d'un effacement garde les IDENTIFIANTS retirés, jamais l'identité :
-- ni nom, ni e-mail, ni téléphone. Elle sert à une chose : après une
-- restauration, rejouer les effacements faits depuis la sauvegarde, pour qu'une
-- personne effacée ne revienne pas (SPEC §14.11, « Ce qu'un effacement ne peut pas »).
--
-- `retires` : JSON — { seances: [...], inscriptions: [...], sante: [...] } (les questionnaires),
-- les lignes « à rapprocher » retirées avec la fiche (aucune cascade ne les atteint).
CREATE TABLE effacements (
  id          TEXT PRIMARY KEY,
  client_id   TEXT NOT NULL,          -- l'identifiant de la fiche, plus rien ne le porte
  retires     TEXT NOT NULL,
  created_at  INTEGER NOT NULL,       -- l'instant de l'effacement
  updated_at  INTEGER NOT NULL
);
CREATE INDEX idx_effacements_date ON effacements(created_at);
