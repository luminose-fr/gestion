-- Les appareils de Florent qui reçoivent ses alertes par notification web
-- (SPEC §14.6.4, §14.6.9, v3.19), à la place de l'application Make.
--
-- `id` : l'empreinte de l'adresse (SHA-256, base64url, 22 signes) — l'écran la
-- recalcule pour savoir si « cet appareil » est abonné, sans que l'adresse
-- quitte jamais le Worker. `adresse` vaut un droit d'envoi : ni journalisée,
-- ni rendue. `p256dh` et `auth` : les clés que le navigateur donne pour
-- chiffrer (RFC 8291). Cinq appareils au plus ; le plus ancien s'efface.
CREATE TABLE appareils (
  id          TEXT PRIMARY KEY,
  adresse     TEXT NOT NULL,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  nom         TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
