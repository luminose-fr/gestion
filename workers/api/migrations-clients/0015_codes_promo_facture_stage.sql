-- Avant la bascule (Florent, 02/12/2026) : les codes promo des stages, la
-- facture brouillon d'un stage dans Qonto, le questionnaire rattaché à
-- l'inscription (SPEC §14.6.6).
--
-- ─── Les codes promo ────────────────────────────────────────────────────────
-- Pour les stages seulement. Une réduction en pourcentage OU en euros, jamais
-- les deux. `evenement_id` vide : tous les stages. `fin_le` : le dernier
-- instant où le code s'applique (la fin du jour choisi, à Paris), vide : sans
-- fin. `utilisations_max` vide : sans limite ; une place gardée compte, une
-- place rendue ne compte plus. Le code s'écrit en capitales : la personne le
-- tape comme elle veut, il se compare en capitales.
-- Un code ne s'efface pas : il se désactive. Une inscription garde le texte du
-- code qu'elle a utilisé (`inscriptions.code_promo`, 0001).
CREATE TABLE codes_promo (
  id                  TEXT PRIMARY KEY,
  code                TEXT NOT NULL CHECK (code = UPPER(code) AND length(code) BETWEEN 2 AND 40),
  reduction_pourcent  INTEGER CHECK (reduction_pourcent BETWEEN 1 AND 100),
  reduction_centimes  INTEGER CHECK (reduction_centimes >= 1),
  evenement_id        TEXT REFERENCES evenements(id),
  fin_le              INTEGER,
  utilisations_max    INTEGER CHECK (utilisations_max >= 1),
  actif               INTEGER NOT NULL DEFAULT 1 CHECK (actif IN (0, 1)),
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  CHECK ((reduction_pourcent IS NULL) <> (reduction_centimes IS NULL))
);
CREATE UNIQUE INDEX idx_codes_promo_code ON codes_promo(code);
CREATE INDEX idx_inscriptions_code_promo ON inscriptions(code_promo);

-- ─── La facture d'un stage ──────────────────────────────────────────────────
-- Comme celle d'une séance (0010) : l'identifiant Qonto de la facture
-- brouillon, `en_cours:<instant>` le temps de l'appel, son numéro, sa date.
ALTER TABLE inscriptions ADD COLUMN facture_qonto_id TEXT;
ALTER TABLE inscriptions ADD COLUMN facture_qonto_numero TEXT;
ALTER TABLE inscriptions ADD COLUMN facture_creee_le INTEGER;
