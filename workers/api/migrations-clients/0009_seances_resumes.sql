-- SPEC §16 (29/11/2026) : le résumé d'une séance, tiré de son enregistrement.
-- Une donnée de santé : la table est sensible, nommée dans `clients/sensible.ts`
-- seulement (§14.2, règle 3). Ni l'audio ni la transcription ne sont gardés
-- (choix de Florent du 29/11) : seul le résumé, proposé puis gardé.
CREATE TABLE seances_resumes (
  id          TEXT PRIMARY KEY,
  seance_id   TEXT NOT NULL REFERENCES seances(id) ON DELETE CASCADE,
  client_id   TEXT REFERENCES clients(id) ON DELETE CASCADE,
  resume      TEXT NOT NULL,
  etat        TEXT NOT NULL CHECK (etat IN ('propose', 'garde')),
  -- Combien de secondes d'enregistrement, et ce qui a transcrit et résumé.
  duree_s     INTEGER,
  moteur      TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX idx_seances_resumes_seance ON seances_resumes(seance_id);
CREATE INDEX idx_seances_resumes_client ON seances_resumes(client_id, created_at);
