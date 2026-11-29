-- Le second facteur à la connexion : les clés d'accès (SPEC §14.11, phase S4 ;
-- choix de Florent du 29/11/2026 : Touch ID plutôt qu'un code à six chiffres).
--
-- Une clé d'accès (WebAuthn) : le Mac ou l'iPhone garde la clé privée ; la
-- base ne range que la clé publique, qui ne permet pas de se connecter. Une
-- ligne par appareil (ou par clé synchronisée par le trousseau iCloud).
--
-- `compteur` : le compteur de signatures de l'authentificateur, quand il en
-- tient un (une clé synchronisée répond 0). Un compteur qui recule trahit une
-- clé copiée.
--
-- Clé perdue sans autre clé : supprimer les lignes depuis la VM
-- (`wrangler d1 execute … --command "DELETE FROM cles_acces"`), se connecter
-- au mot de passe, puis ajouter une clé dans Réglages › Sécurité.
CREATE TABLE cles_acces (
  id            TEXT PRIMARY KEY,           -- identifiant de la clé, base64url
  cle_publique  TEXT NOT NULL,              -- COSE, base64url
  compteur      INTEGER NOT NULL DEFAULT 0,
  transports    TEXT,                       -- JSON : ["internal", "hybrid"]…
  appareil      TEXT,                       -- ce que l'écran en dit : « Mac », « iPhone »
  created_at    INTEGER NOT NULL,
  utilisee_le   INTEGER
);

-- Le défi d'une cérémonie, à usage unique et court (cinq minutes). Un défi
-- `connexion` n'est créé qu'après un mot de passe juste : le présenter, c'est
-- avoir passé la première étape.
CREATE TABLE defis_cle (
  defi        TEXT PRIMARY KEY,
  sorte       TEXT NOT NULL CHECK (sorte IN ('inscription', 'connexion')),
  expires_at  INTEGER NOT NULL
);
CREATE INDEX idx_defis_cle_expiration ON defis_cle(expires_at);
