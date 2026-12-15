-- Florent, 15/12/2026 : « tout créneau pris et bloqué pour disons 15 min jusqu'à
-- finalisation ». Un créneau (type_seance_id, debut, occupe_jusqua) ou une place de
-- stage (evenement_id), gardé le temps que la personne finisse de s'inscrire. Rien
-- de la personne n'y est écrit : un jeton tiré au hasard, et l'heure où il échoit.
-- Échu, il ne garde plus rien ; il s'efface au blocage suivant.
CREATE TABLE blocages (
  id              TEXT PRIMARY KEY,
  jeton           TEXT NOT NULL UNIQUE,
  type_seance_id  TEXT REFERENCES types_seance(id) ON DELETE CASCADE,
  debut           INTEGER,
  occupe_jusqua   INTEGER,
  evenement_id    TEXT REFERENCES evenements(id) ON DELETE CASCADE,
  expire_le       INTEGER NOT NULL,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  CHECK ((evenement_id IS NULL) = (debut IS NOT NULL AND occupe_jusqua IS NOT NULL))
);
CREATE INDEX idx_blocages_expire ON blocages(expire_le);
CREATE INDEX idx_blocages_evenement ON blocages(evenement_id, expire_le);

-- Au plus tant de blocages vivants à la fois, toutes personnes confondues : un robot
-- qui en demanderait sans fin ne peut pas fermer tout l'agenda. Réglable.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('blocages_max_simultanes', 20, 1797292800000, 1797292800000);
