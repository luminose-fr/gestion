-- Le 29/11/2026 : la facture brouillon d'une séance se crée dans Qonto depuis
-- la console (SPEC §15.3). Une séance payée à la main n'a pas de ligne de
-- `paiements` : la facture se range donc sur la séance elle-même. Celles que
-- la reprise de Notion a rattachées à un paiement y restent (`facture_qonto_id`
-- de `paiements`), et comptent aussi comme « déjà facturée ».
--
-- `facture_qonto_id` vaut `en_cours:<instant>` le temps de l'appel à Qonto :
-- c'est la prise qui empêche un double clic de créer deux factures.

ALTER TABLE seances ADD COLUMN facture_qonto_id TEXT;
ALTER TABLE seances ADD COLUMN facture_qonto_numero TEXT;
ALTER TABLE seances ADD COLUMN facture_creee_le INTEGER;
