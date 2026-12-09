-- La valeur d'une conversion Google Ads importée par la console (SPEC §14.6.9,
-- v3.19) : 130 €, en centimes. Un réglage, pour qu'elle se change sans code.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at)
VALUES ('conversion_valeur_centimes', 13000, 1796860800000, 1796860800000);
