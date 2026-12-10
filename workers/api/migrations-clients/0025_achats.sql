-- Les achats (retours de Florent, 10/12/2026) : la commande de l'Oracle devient
-- un achat parmi d'autres, rattaché à une fiche — gestion tient aussi lieu de
-- fichier des clients, et des personnes accompagnées ont acheté l'Oracle.
--
-- `produit` : 'oracle' pour l'instant ; un autre ouvrage s'y ajoutera.
-- `client_id` : la fiche de l'acheteur, retrouvée par sa clé (prénom, nom,
-- adresse e-mail) ou créée au paiement. Vide : plusieurs fiches portent la clé,
-- Florent rapproche.
-- `facturation_*` : l'adresse de facturation quand elle n'est pas celle de la
-- livraison ; vides, la facture porte l'adresse de livraison.
-- `origine`, `externe_id` : 'site' pour une commande d'ici ; 'stripe' pour une
-- vente reprise de Stripe, avec l'identifiant du paiement — la reprise ne
-- l'écrit qu'une fois.
ALTER TABLE commandes_oracle RENAME TO achats;
ALTER TABLE achats ADD COLUMN produit TEXT NOT NULL DEFAULT 'oracle';
ALTER TABLE achats ADD COLUMN client_id TEXT REFERENCES clients(id);
ALTER TABLE achats ADD COLUMN facturation_nom TEXT;
ALTER TABLE achats ADD COLUMN facturation_adresse TEXT;
ALTER TABLE achats ADD COLUMN facturation_complement TEXT;
ALTER TABLE achats ADD COLUMN facturation_code_postal TEXT;
ALTER TABLE achats ADD COLUMN facturation_ville TEXT;
ALTER TABLE achats ADD COLUMN facturation_pays TEXT;
ALTER TABLE achats ADD COLUMN origine TEXT NOT NULL DEFAULT 'site';
ALTER TABLE achats ADD COLUMN externe_id TEXT;
CREATE INDEX idx_achats_client ON achats(client_id);
CREATE UNIQUE INDEX idx_achats_externe ON achats(origine, externe_id) WHERE externe_id IS NOT NULL;

-- Le chemin du fichier qu'un stage a sur le site : un stage dépublié, supprimé
-- ou renommé retire celui-là. `site_retire_le` : le fichier a été retiré.
ALTER TABLE evenements ADD COLUMN site_chemin TEXT;
ALTER TABLE evenements ADD COLUMN site_retire_le INTEGER;
