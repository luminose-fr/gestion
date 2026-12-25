-- La suite de la 0036, qui cherchait « J’ai » avec l'apostrophe courbe : un texte
-- enregistré depuis Gestion porte l'apostrophe droite, et n'avait pas été changé
-- (recette, 25/12/2026). Même règle : une nouvelle version, l'ancienne reste.
INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
  SELECT m.id || '-gratuit', m.cle, m.canal, m.cible, m.version + 1, m.objet,
    REPLACE(m.corps, 'J''ai bien reçu votre paiement : votre inscription',
      '{{paiement_recu}}' || char(10) || char(10) || 'Votre inscription'),
    1798156800000, 1798156800000
  FROM messages_modeles m
  WHERE m.cle = 'inscription_confirmation' AND m.canal = 'email' AND m.deleted_at IS NULL
    AND instr(m.corps, 'J''ai bien reçu votre paiement : votre inscription') > 0
    AND m.version = (SELECT MAX(x.version) FROM messages_modeles x WHERE x.cle = m.cle AND x.canal = m.canal AND x.cible = m.cible);
