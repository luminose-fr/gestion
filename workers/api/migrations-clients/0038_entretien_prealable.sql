-- L'entretien préalable dans la confirmation d'un stage de breathwork (Florent, 26/12/2026).
-- La phrase est dans `{{entretien_prealable}}`, seule sur sa ligne : elle tombe pour qui a déjà
-- pratiqué avec lui, et pour un stage sans questionnaire. Elle se place avant « Je vous
-- enverrai les informations pratiques » ; un texte écrit autrement, ou qui la porte déjà,
-- n'est pas touché, et l'ancienne version reste dans l'historique.
INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
  SELECT m.id || '-entretien', m.cle, m.canal, m.cible, m.version + 1, m.objet,
    REPLACE(m.corps, 'Je vous enverrai les informations pratiques',
      '{{entretien_prealable}}' || char(10) || char(10) || 'Je vous enverrai les informations pratiques'),
    1798243200000, 1798243200000
  FROM messages_modeles m
  WHERE m.cle = 'inscription_confirmation' AND m.canal = 'email' AND m.deleted_at IS NULL
    AND instr(m.corps, 'Je vous enverrai les informations pratiques') > 0
    AND instr(m.corps, '{{entretien_prealable}}') = 0
    AND m.version = (SELECT MAX(x.version) FROM messages_modeles x WHERE x.cle = m.cle AND x.canal = m.canal AND x.cible = m.cible);
