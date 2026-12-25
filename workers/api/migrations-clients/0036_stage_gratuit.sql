-- Un stage gratuit disait « J’ai bien reçu votre paiement » (essais du 25/12/2026).
-- La phrase passe dans `{{paiement_recu}}`, seule sur sa ligne : elle tombe quand rien
-- n'a été payé. Une nouvelle version de chaque texte qui porte encore la phrase d'avant —
-- un texte que Florent a réécrit autrement n'est pas touché, et l'ancienne version reste
-- dans l'historique.
INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
  SELECT m.id || '-gratuit', m.cle, m.canal, m.cible, m.version + 1, m.objet,
    REPLACE(m.corps, 'J’ai bien reçu votre paiement : votre inscription',
      '{{paiement_recu}}' || char(10) || char(10) || 'Votre inscription'),
    1798156800000, 1798156800000
  FROM messages_modeles m
  WHERE m.cle = 'inscription_confirmation' AND m.canal = 'email' AND m.deleted_at IS NULL
    AND instr(m.corps, 'J’ai bien reçu votre paiement : votre inscription') > 0
    AND m.version = (SELECT MAX(x.version) FROM messages_modeles x WHERE x.cle = m.cle AND x.canal = m.canal AND x.cible = m.cible);
