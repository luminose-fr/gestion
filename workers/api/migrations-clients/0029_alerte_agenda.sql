-- Lot 6 du 13/12/2026 : l'alerte d'un rendez-vous que l'agenda Google n'a pas pu
-- suivre (écrit, déplacé, retiré après une annulation). 3 : par e-mail et sur les
-- appareils abonnés, comme les autres alertes.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('alerte_agenda', 3, 1797206400000, 1797206400000);
