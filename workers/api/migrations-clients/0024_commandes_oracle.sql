-- L'Oracle (SPEC §14.6.9, v3.19, lot 7) : commandé sur le site et payé chez
-- Stancer, à la place du lien Stripe et de l’ancien scénario d’automatisation.
--
-- Une commande n'est pas une fiche : la personne qui achète un jeu de cartes
-- n'est pas une personne accompagnée. Ce qu'il faut pour livrer et facturer
-- vit sur la commande, et nulle part ailleurs.
--
--   en_attente  la commande est enregistrée, le paiement n'est pas arrivé ;
--   payee       Stancer a confirmé le paiement, à ce montant ;
--   expediee    Florent l'a marquée expédiée ;
--   annulee     Florent l'a annulée (un paiement jamais venu).
--
-- `cle` : la clé de la demande, envoyée par la page — la même clé rend la même
-- commande. `reference` : tirée au hasard, la seule chose que la page garde.
-- Le montant est fixé par gestion à l'enregistrement, d'après les réglages.
CREATE TABLE commandes_oracle (
  id                    TEXT PRIMARY KEY,
  cle                   TEXT NOT NULL UNIQUE,
  reference             TEXT NOT NULL UNIQUE,
  statut                TEXT NOT NULL DEFAULT 'en_attente'
                        CHECK (statut IN ('en_attente', 'payee', 'expediee', 'annulee')),
  prenom                TEXT NOT NULL,
  nom                   TEXT NOT NULL,
  email                 TEXT NOT NULL,
  telephone             TEXT,
  adresse               TEXT NOT NULL,
  complement            TEXT,
  code_postal           TEXT NOT NULL,
  ville                 TEXT NOT NULL,
  pays                  TEXT NOT NULL DEFAULT 'FR',
  quantite              INTEGER NOT NULL DEFAULT 1 CHECK (quantite BETWEEN 1 AND 5),
  -- Le prix d'un exemplaire port compris, et la part du port : ceux du jour de la commande.
  prix_centimes         INTEGER NOT NULL CHECK (prix_centimes > 0),
  port_centimes         INTEGER NOT NULL CHECK (port_centimes >= 0),
  montant_centimes      INTEGER NOT NULL CHECK (montant_centimes > 0),
  -- Le paiement chez Stancer : son identifiant, son adresse, son mode.
  stancer_paiement_id   TEXT,
  url_paiement          TEXT,
  test                  INTEGER NOT NULL DEFAULT 0,
  essais                INTEGER NOT NULL DEFAULT 0,
  verifiee_le           INTEGER,
  payee_le              INTEGER,
  expediee_le           INTEGER,
  annulee_le            INTEGER,
  -- La facture brouillon dans Qonto ; `en_cours:<instant>` pendant sa création.
  facture_qonto_id      TEXT,
  facture_qonto_numero  TEXT,
  facture_creee_le      INTEGER,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
);
CREATE INDEX idx_commandes_oracle_statut ON commandes_oracle(statut, created_at);
CREATE INDEX idx_commandes_oracle_stancer ON commandes_oracle(stancer_paiement_id);

-- Le prix (35 € TTC, port de 8 € compris) : des réglages, jamais reçus de la page.
-- L'alerte d'une commande payée : e-mail et iPhone (3), comme les autres.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('oracle_prix_centimes', 3500, 1796860800000, 1796860800000),
  ('oracle_port_centimes', 800, 1796860800000, 1796860800000),
  ('alerte_commande', 3, 1796860800000, 1796860800000);

-- La confirmation à la personne (Réglages › Messages) : un texte de départ,
-- que Florent réécrit à sa guise. Rien de nominatif.
INSERT OR IGNORE INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at) VALUES
  ('email-oracle-confirmation-1', 'oracle_confirmation', 'email', 'commun', 1,
   'Votre commande de l’Oracle est bien reçue',
   'Bonjour {{prenom}},

Merci pour votre commande de l’Oracle de mes ressources. Votre paiement de {{montant}} est bien reçu.

Le jeu part par Colissimo, à cette adresse :
{{adresse_livraison}}

Pour toute question, répondez simplement à ce message.

À bientôt,
Florent Jaouali',
   1796860800000, 1796860800000);
