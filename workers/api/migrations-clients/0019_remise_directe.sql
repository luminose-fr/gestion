-- Gestion décide et remet (SPEC §14.2, règle 9 ; §14.6 — proposition du 09/12/2026).
--
-- Make quitte le chemin : le Worker appelle lui-même Gmail, Brevo, le service
-- de notifications du navigateur, Google. Il connaît la réponse tout de suite,
-- et l'état `confie_a_make` (remis, en attente d'une confirmation qui viendrait
-- plus tard) n'a plus de sens. Il devient `en_cours` : l'ordre est pris, l'appel
-- est parti, sa réponse n'est pas encore écrite. Un ordre qui reste `en_cours`
-- (le Worker interrompu entre l'appel et l'écriture) passe en échec, sans être
-- renvoyé : un message en double vaut moins qu'un message signalé.
--
-- Les ordres déjà `confie_a_make` le jour de la migration ont été reçus par
-- Make, et la plupart sont partis ; la confirmation ne viendra plus. Ils
-- passent `fait`, motif `remis_a_make` : on ne les renvoie pas, pour ne rien
-- doubler. La console les compte avec les envois.
--
-- SQLite ne modifie pas une contrainte CHECK : la table est reconstruite, comme
-- les commandes (0014) et les alertes (0016). Aucune table ne la référence.
CREATE TABLE ordres_r (
  id                  TEXT PRIMARY KEY,
  sorte               TEXT NOT NULL CHECK (sorte IN (
                        'message.email', 'message.sms', 'conversion.importer', 'conversion.retirer',
                        'contact.brevo', 'client.comptabilite', 'paiement.stancer.creer',
                        'paiement.stancer.verifier', 'facture.qonto.creer', 'notification.florent')),
  modele_cle          TEXT,
  objet_type          TEXT NOT NULL,
  objet_id            TEXT NOT NULL,
  prevu_le            INTEGER NOT NULL,
  etat                TEXT NOT NULL DEFAULT 'prevu'
                      CHECK (etat IN ('prevu', 'en_cours', 'fait', 'echec', 'annule')),
  cle_unicite         TEXT NOT NULL,
  tentatives          INTEGER NOT NULL DEFAULT 0 CHECK (tentatives >= 0),
  premiere_remise_le  INTEGER,
  -- L'instant où l'ordre a été pris pour être remis (l'appel au service).
  confie_le           INTEGER,
  termine_le          INTEGER,
  -- JSON : ce que le service a rendu — un identifiant, jamais un texte.
  resultat            TEXT,
  motif               TEXT,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);
INSERT INTO ordres_r (id, sorte, modele_cle, objet_type, objet_id, prevu_le, etat, cle_unicite, tentatives,
    premiere_remise_le, confie_le, termine_le, resultat, motif, created_at, updated_at)
  SELECT id, sorte, modele_cle, objet_type, objet_id, prevu_le,
    CASE etat WHEN 'confie_a_make' THEN 'fait' ELSE etat END,
    cle_unicite, tentatives, premiere_remise_le, confie_le,
    CASE etat WHEN 'confie_a_make' THEN COALESCE(confie_le, updated_at) ELSE termine_le END,
    resultat,
    CASE etat WHEN 'confie_a_make' THEN 'remis_a_make' ELSE motif END,
    created_at, updated_at
  FROM ordres;
DROP TABLE ordres;
ALTER TABLE ordres_r RENAME TO ordres;
CREATE UNIQUE INDEX idx_ordres_cle_unicite ON ordres(cle_unicite);
CREATE INDEX idx_ordres_etat ON ordres(etat, prevu_le);
CREATE INDEX idx_ordres_premiere_remise ON ordres(sorte, premiere_remise_le);

-- Trois sortes d'alertes de plus :
--   canal_en_attente        un canal ne peut plus rien remettre (connexion Google
--                           expirée ou sans le droit d'envoyer, clé Brevo refusée) ;
--                           objet : le canal (`canal`, `email` | `sms` | `alertes`).
--   conversion_non_importee Google a refusé une conversion (objet : la séance).
--   site_echec              un stage n'a pas pu s'écrire sur le site (objet : le stage).
CREATE TABLE alertes_r (
  id          TEXT PRIMARY KEY,
  sorte       TEXT NOT NULL CHECK (sorte IN (
                'a_rapprocher', 'a_revoir', 'ecart_fiche', 'second_questionnaire', 'message_echec',
                'confirmation_contraire', 'borne_atteinte', 'modele_absent', 'paiement_tardif', 'paiement_ecart',
                'a_contacter', 'canal_en_attente', 'conversion_non_importee', 'site_echec')),
  objet_type  TEXT NOT NULL,
  objet_id    TEXT NOT NULL,
  resolue_le  INTEGER,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
INSERT INTO alertes_r (id, sorte, objet_type, objet_id, resolue_le, created_at, updated_at)
  SELECT id, sorte, objet_type, objet_id, resolue_le, created_at, updated_at FROM alertes;
DROP TABLE alertes;
ALTER TABLE alertes_r RENAME TO alertes;
CREATE UNIQUE INDEX idx_alertes_ouvertes ON alertes(sorte, objet_type, objet_id) WHERE resolue_le IS NULL;
CREATE INDEX idx_alertes_objet ON alertes(objet_type, objet_id);
