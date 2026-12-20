-- L'Oracle, lot 10 (Florent, 20/12/2026) : une commande expédiée par erreur se remet
-- « à expédier », et l'expédition porte un numéro de suivi facultatif. Le journal de la
-- commande garde les deux gestes avec leur date : la page de la commande les montre.
-- Le numéro de suivi n'est pas une donnée de la personne : il suit l'achat, qui reste
-- quand une fiche s'efface (pièce comptable).
ALTER TABLE achats ADD COLUMN numero_suivi TEXT;

CREATE TABLE achats_mouvements (
  id            TEXT PRIMARY KEY,
  achat_id      TEXT NOT NULL REFERENCES achats(id),
  geste         TEXT NOT NULL CHECK (geste IN ('expediee', 'remise_a_expedier')),
  numero_suivi  TEXT,
  -- Le moment du geste.
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX achats_mouvements_achat ON achats_mouvements (achat_id, created_at);
