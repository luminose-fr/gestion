-- La lettre d'information inscrit l'adresse dans Brevo elle-même (SPEC §14.5,
-- §14.6.9, v3.19) : la liste vient d'un réglage, propre à chaque base — la
-- production inscrit dans « Actualités de Luminose », la recette dans « Testeurs ».
-- 0 : pas encore réglée ; la route répond alors la panne, comme sans clé Brevo.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at)
VALUES ('newsletter_liste_brevo', 0, 1796860800000, 1796860800000);
