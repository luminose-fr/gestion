-- Lot 4 du 13/12/2026 : les ordres de facture d'avant le 02/12/2026 (922a026).
--
-- Avant les factures de stage par inscription, un paiement de stage réussi
-- inscrivait un ordre `facture.qonto.creer` sur le PAIEMENT (`objet_type =
-- 'paiement'`, clé `facture:<paiement>`). Aucun code ne les traite plus : neuf
-- attendaient en recette, `prevu`, pour toujours. Ils deviennent l'ordre de leur
-- inscription — `facture:inscription:<inscription>`, la clé que pose aujourd'hui
-- `clients/paiements.ts` —, qui se traite une fois le stage passé.
--
-- Pas de doublon : la clé d'unicité fait foi. Une inscription qui a déjà son
-- ordre garde le sien ; de plusieurs anciens ordres d'une même inscription, un
-- seul est converti (le plus petit identifiant). Les autres, et ceux dont le
-- paiement n'est pas celui d'une inscription, sont annulés, motif `ancien_ordre`.
UPDATE ordres SET
  objet_type = 'inscription',
  objet_id = (SELECT p.inscription_id FROM paiements p WHERE p.id = ordres.objet_id),
  cle_unicite = 'facture:inscription:' || (SELECT p.inscription_id FROM paiements p WHERE p.id = ordres.objet_id),
  updated_at = 1797206400000
WHERE sorte = 'facture.qonto.creer' AND objet_type = 'paiement' AND etat = 'prevu'
  AND (SELECT p.inscription_id FROM paiements p WHERE p.id = ordres.objet_id) IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM ordres d
    WHERE d.cle_unicite = 'facture:inscription:' || (SELECT p.inscription_id FROM paiements p WHERE p.id = ordres.objet_id))
  AND ordres.id = (
    SELECT MIN(a.id) FROM ordres a JOIN paiements pa ON pa.id = a.objet_id
    WHERE a.sorte = 'facture.qonto.creer' AND a.objet_type = 'paiement' AND a.etat = 'prevu'
      AND pa.inscription_id = (SELECT p.inscription_id FROM paiements p WHERE p.id = ordres.objet_id));

UPDATE ordres SET etat = 'annule', motif = 'ancien_ordre', termine_le = 1797206400000, updated_at = 1797206400000
WHERE sorte = 'facture.qonto.creer' AND objet_type = 'paiement' AND etat = 'prevu';
