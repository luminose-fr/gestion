-- Le 28/11/2026 : Florent encaisse aussi par carte, sur son terminal Zettle
-- (« Encaisser › Par carte », retours du 28/11, §4). Le prestataire `zettle`
-- s'ajoute à la liste. SQLite ne change pas la contrainte d'une colonne : la
-- table est refaite, à l'identique sauf cette liste, et ses lignes recopiées.

CREATE TABLE paiements_z (
  id                TEXT PRIMARY KEY,
  seance_id         TEXT REFERENCES seances(id) ON DELETE SET NULL,
  inscription_id    TEXT REFERENCES inscriptions(id) ON DELETE SET NULL,
  prestataire       TEXT NOT NULL CHECK (prestataire IN ('stancer', 'stripe', 'virement', 'especes', 'zettle')),
  reference         TEXT NOT NULL,
  montant_centimes  INTEGER NOT NULL CHECK (montant_centimes >= 0),
  devise            TEXT NOT NULL DEFAULT 'EUR',
  statut            TEXT NOT NULL CHECK (statut IN ('cree', 'reussi', 'echoue', 'rembourse')),
  test              INTEGER NOT NULL DEFAULT 0 CHECK (test IN (0, 1)),
  facture_qonto_id  TEXT,
  reussi_le         INTEGER,
  rembourse_le      INTEGER,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);
INSERT INTO paiements_z (id, seance_id, inscription_id, prestataire, reference, montant_centimes, devise, statut, test,
  facture_qonto_id, reussi_le, rembourse_le, created_at, updated_at)
  SELECT id, seance_id, inscription_id, prestataire, reference, montant_centimes, devise, statut, test,
    facture_qonto_id, reussi_le, rembourse_le, created_at, updated_at FROM paiements;
DROP TABLE paiements;
ALTER TABLE paiements_z RENAME TO paiements;
CREATE UNIQUE INDEX idx_paiements_reference ON paiements(prestataire, reference);
CREATE INDEX idx_paiements_seance ON paiements(seance_id);
CREATE INDEX idx_paiements_inscription ON paiements(inscription_id);
