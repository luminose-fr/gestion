-- Retours de Florent du 16/12/2026.
--
-- Le motif d'une séance annulée ou manquée : un commentaire libre, saisi à
-- l'annulation ou ensuite, modifiable sur l'écran de la séance. Vide : rien de dit.
ALTER TABLE seances ADD COLUMN motif TEXT;

-- La liste noire d'une fiche. La règle reste celle du 28/11/2026 : une absence
-- restée à payer bloque la réservation en ligne jusqu'au règlement. Florent peut
-- désormais la changer à la main, et dire pourquoi :
--   - `liste_noire_forcee` = 1 : sur la liste, quelle que soit la règle ;
--   - `liste_noire_levee_le` : les absences non réglées d'avant cette date ne
--     comptent plus (une entente, un geste) ; une absence d'après compte de nouveau ;
--   - `liste_noire_motif` : ce qu'il en dit.
-- Les trois à vide : la règle seule (workers/api/src/clients/liste-noire.ts).
ALTER TABLE clients ADD COLUMN liste_noire_forcee INTEGER NOT NULL DEFAULT 0 CHECK (liste_noire_forcee IN (0, 1));
ALTER TABLE clients ADD COLUMN liste_noire_levee_le INTEGER;
ALTER TABLE clients ADD COLUMN liste_noire_motif TEXT;
