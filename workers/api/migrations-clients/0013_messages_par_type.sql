-- Les messages par type (lot 07 de la refonte, 01/12/2026) : un texte commun,
-- des textes adaptés à un type de rendez-vous, à un type de stage ou à un
-- évènement ; le rappel de paiement ; les messages des stages ; la case
-- « Prévenir la personne » d'un déplacement et d'une annulation.

-- ─── À qui un texte s'adresse ───────────────────────────────────────────────
-- `cible` : `commun`, `type:<type de séance>`, `format:<type d'évènement>`,
-- `evenement:<évènement>`. Les textes d'avant sont des textes communs.
-- Chaque cible a ses versions : un texte adapté ne s'écrase pas plus qu'un
-- texte commun.
ALTER TABLE messages_modeles ADD COLUMN cible TEXT NOT NULL DEFAULT 'commun';
DROP INDEX idx_messages_modeles_version;
CREATE UNIQUE INDEX idx_messages_modeles_version ON messages_modeles(cle, canal, cible, version);

-- L'état d'un message pour une cible : `commun` (il reçoit le texte commun),
-- `adapte` (il reçoit le sien), `off` (rien ne part). Sans ligne : `commun`.
-- Supprimer un texte adapté remet l'état à `commun` et laisse ses versions :
-- c'est l'état, et lui seul, que lit l'envoi.
CREATE TABLE messages_etats (
  cle         TEXT NOT NULL,
  cible       TEXT NOT NULL,
  etat        TEXT NOT NULL CHECK (etat IN ('commun', 'adapte', 'off')),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (cle, cible)
);

-- ─── Prévenir la personne ───────────────────────────────────────────────────
-- Un déplacement ou une annulation faits dans la console portent la case
-- « Prévenir la personne (e-mail et SMS) », cochée par défaut. Décochée :
-- rien ne part, et les rappels se reprogramment quand même.
ALTER TABLE seances_mouvements ADD COLUMN prevenir INTEGER NOT NULL DEFAULT 1 CHECK (prevenir IN (0, 1));

-- ─── Le délai du rappel de paiement ─────────────────────────────────────────
-- J-7 (168 h, lus en jours entiers), à l'heure des rappels. 0 : pas de rappel.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('rappel_paiement_avant_h', 168, 1796169600000, 1796169600000);

-- Le rappel de paiement ne part pas pour un rendez-vous offert : la Rencontre,
-- la Rencontre breathwork, le Suivi d'intégration (maquette du 01/12).
INSERT OR IGNORE INTO messages_etats (cle, cible, etat, created_at, updated_at)
  SELECT 'seance_paiement_rappel', 'type:' || id, 'off', 1796169600000, 1796169600000
  FROM types_seance WHERE montant_centimes = 0 OR etat_paiement_defaut = 'offerte';

-- ─── Les premiers textes ────────────────────────────────────────────────────
-- Ceux que Florent relira : une ligne qui ne porte qu'un champ vide disparaît
-- à l'envoi (« Règlement sur place » pour une séance à distance, « Lien de
-- paiement » tant que le paiement en ligne n'existe pas).
INSERT OR IGNORE INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at) VALUES
  ('email-seance-paiement-rappel-1', 'seance_paiement_rappel', 'email', 'commun', 1,
   'Rappel : paiement de votre séance du {{jour}}',
   'Bonjour {{prenom}},

Je vous rappelle que votre séance du {{quand}} doit être réglée au moins 3 jours avant. Montant : {{montant}}.

Par carte, en ligne : {{lien_paiement}}
Par virement : {{coordonnees_bancaires}}
{{reglement_sur_place}}

Je vous souhaite une belle journée,
Florent', 1796169600000, 1796169600000),
  ('email-seance-deplacement-1', 'seance_deplacement', 'email', 'commun', 1,
   'Votre rendez-vous est déplacé au {{quand}}',
   'Bonjour {{prenom}},

Comme convenu, notre rendez-vous ({{seance}}) est déplacé au {{quand}}, {{lieu}}.

Si cette date ne vous convient pas, répondez simplement à ce message.

À bientôt,
Florent', 1796169600000, 1796169600000),
  ('sms-seance-deplacement-1', 'seance_deplacement', 'sms', 'commun', 1, NULL,
   'Bonjour {{prenom}}, notre rendez-vous est déplacé au {{quand}}. Florent, Luminose', 1796169600000, 1796169600000),
  ('email-inscription-confirmation-1', 'inscription_confirmation', 'email', 'commun', 1,
   'Votre inscription : {{evenement}}',
   'Bonjour {{prenom}},

J’ai bien reçu votre paiement : votre inscription à « {{evenement}} » ({{dates}}, {{lieu}}) est confirmée.

Je vous enverrai les informations pratiques une semaine avant.

À très bientôt,
Florent', 1796169600000, 1796169600000),
  ('email-inscription-paiement-attente-1', 'inscription_paiement_attente', 'email', 'commun', 1,
   'Votre place est retenue : {{evenement}}',
   'Bonjour {{prenom}},

Votre place à « {{evenement}} » ({{dates}}) est retenue pendant 7 jours, le temps de votre virement de {{reste_a_payer}}.

Coordonnées bancaires : {{coordonnees_bancaires}}

Dès réception, je vous confirme votre inscription.

Florent', 1796169600000, 1796169600000),
  ('email-inscription-annulation-1', 'inscription_annulation', 'email', 'commun', 1,
   'Annulation : {{evenement}}',
   'Bonjour {{prenom}},

Votre inscription à « {{evenement}} » ({{dates}}) est annulée.

Pour toute question, répondez simplement à ce message.

Florent', 1796169600000, 1796169600000);
