-- La civilité de l'acheteur (Florent, 20/12/2026) : la commande de l'Oracle la demande,
-- comme toutes les coordonnées du site. Elle passe à la fiche créée ou complétée au paiement.
ALTER TABLE achats ADD COLUMN civilite TEXT;
