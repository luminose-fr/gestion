-- Le règlement choisi d'une séance payante (Florent, 16/12/2026) : par carte, tout de
-- suite ; par virement, dès que possible ; en espèces, le jour de la séance (jamais à
-- distance). Choisi sur le site à la réservation, ou par Florent quand il pose le
-- rendez-vous. Vide : rien n'est choisi — les séances d'avant, les séances offertes.
-- Le choix ne dit pas si c'est payé : `etat_paiement` le dit, comme avant ; les espèces
-- mettent la séance « en attente d'espèces », sans lien ni rappel de paiement.
ALTER TABLE seances ADD COLUMN mode_paiement TEXT CHECK (mode_paiement IN ('carte', 'virement', 'especes'));

-- Le virement : le rappel à la personne à J-4 (96 h, à l'heure des rappels), et
-- l'e-mail à Florent à J-2 pour vérifier qu'il est arrivé (1 : e-mail ; masque des alertes).
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('rappel_virement_avant_h', 96, 1797379200000, 1797379200000),
  ('alerte_virement_attendu', 1, 1797379200000, 1797379200000);

-- La confirmation dit le règlement choisi, et donne de quoi le faire : une nouvelle
-- version de chaque texte qui porte encore la phrase d'avant — un texte que Florent a
-- réécrit autrement n'est pas touché, et l'ancienne version reste dans l'historique.
-- `{{reglement}}` dit la carte, le virement ou les espèces ; les lignes vides tombent
-- (le lien sans carte, les coordonnées sans virement, les espèces à distance).
-- `instr` et non `LIKE` : D1 refuse un motif aussi long (« pattern too complex »).
INSERT INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
  SELECT lower(hex(randomblob(16))), m.cle, m.canal, m.cible, m.version + 1, m.objet,
    REPLACE(REPLACE(m.corps,
      'Le règlement de {{montant}} est à faire au moins 3 jours avant la séance.' || char(10) || '{{lien_paiement}}' || char(10) || '{{reglement_sur_place}}',
      '{{reglement}}' || char(10) || '{{lien_paiement}}' || char(10) || '{{coordonnees_bancaires}}' || char(10) || '{{reglement_sur_place}}'),
      'Le règlement de {{montant}} est à faire au moins 3 jours avant la séance.' || char(10) || '{{lien_paiement}}',
      '{{reglement}}' || char(10) || '{{lien_paiement}}' || char(10) || '{{coordonnees_bancaires}}'),
    1797379200000, 1797379200000
  FROM messages_modeles m
  WHERE m.cle = 'seance_confirmation' AND m.canal = 'email' AND m.deleted_at IS NULL
    AND instr(m.corps, 'Le règlement de {{montant}} est à faire au moins 3 jours avant la séance.' || char(10) || '{{lien_paiement}}') > 0
    AND m.version = (SELECT MAX(x.version) FROM messages_modeles x WHERE x.cle = m.cle AND x.canal = m.canal AND x.cible = m.cible);
