-- Lot 06 (§5.2) : « Ne saisir que l'âge ». Quand la date de naissance n'est
-- pas connue, l'année se déduit de l'âge donné (année courante − âge), et
-- l'affichage dit « environ 34 ans ». L'âge lui-même ne se stocke jamais :
-- il se calcule à l'affichage.
ALTER TABLE clients ADD COLUMN annee_naissance_estimee INTEGER CHECK (annee_naissance_estimee BETWEEN 1880 AND 2100);
ALTER TABLE clients ADD COLUMN naissance_approx INTEGER NOT NULL DEFAULT 0 CHECK (naissance_approx IN (0, 1));
