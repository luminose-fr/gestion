-- Un geste, une alerte (Florent, 16/12/2026) : une inscription à un stage faite sur le
-- site a désormais son alerte, qui dit le règlement et le questionnaire joint — comme
-- celle d'une réservation. Le masque habituel : 1 e-mail, 2 appareils, 3 les deux.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('alerte_inscription', 3, 1797379200000, 1797379200000);
