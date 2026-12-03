-- Une inscription à un stage vaut sans paiement (Florent, 03/12/2026) : la
-- place reste gardée, quel que soit le mode choisi ; plus aucune retenue ne
-- s'échoit. Gestion relance la personne, puis signale à Florent qui contacter
-- (SPEC §14.6.6).
--
-- ─── Les délais, réglables dans Réglages → Règles ─────────────────────────
-- En heures (§14.7). Le plus tôt des deux délais compte : celui qui court
-- depuis l'inscription, et celui qui précède le stage. 0 : jamais.
--   relance_inscription_h        le rappel par e-mail, après l'inscription (J+3) ;
--   relance_avant_stage_h        …ou avant le stage, s'il est plus proche (J-7) ;
--   a_contacter_inscription_h    « À contacter » dans la console (J+7) ;
--   a_contacter_avant_stage_h    …ou avant le stage (J-5).
-- `retenue_carte_h` garde sa valeur et change de sens : le délai après lequel
-- un paiement par carte commencé et non abouti reçoit son e-mail (lien + RIB).
-- `retenues_site_max_evenement` : au plus tant d'inscriptions non payées venues
-- du site sur un même stage — une place se garde sans payer, un plaisantin ne
-- doit pas pouvoir remplir un stage. Au-delà : `trop_de_demandes`, une alerte.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('relance_inscription_h', 72, 1796342400000, 1796342400000),
  ('relance_avant_stage_h', 168, 1796342400000, 1796342400000),
  ('a_contacter_inscription_h', 168, 1796342400000, 1796342400000),
  ('a_contacter_avant_stage_h', 120, 1796342400000, 1796342400000),
  ('retenues_site_max_evenement', 8, 1796342400000, 1796342400000);

-- ─── « À contacter » ────────────────────────────────────────────────────────
-- Une inscription restée sans paiement au-delà du délai : Florent appelle ou
-- écrit, puis marque « Contactée » (l'alerte se résout et ne se rouvre pas).
CREATE TABLE alertes_p (
  id          TEXT PRIMARY KEY,
  sorte       TEXT NOT NULL CHECK (sorte IN (
                'a_rapprocher', 'a_revoir', 'ecart_fiche', 'second_questionnaire', 'message_echec',
                'confirmation_contraire', 'borne_atteinte', 'modele_absent', 'paiement_tardif', 'paiement_ecart',
                'a_contacter')),
  objet_type  TEXT NOT NULL,
  objet_id    TEXT NOT NULL,
  resolue_le  INTEGER,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
INSERT INTO alertes_p (id, sorte, objet_type, objet_id, resolue_le, created_at, updated_at)
  SELECT id, sorte, objet_type, objet_id, resolue_le, created_at, updated_at FROM alertes;
DROP TABLE alertes;
ALTER TABLE alertes_p RENAME TO alertes;
CREATE UNIQUE INDEX idx_alertes_ouvertes ON alertes(sorte, objet_type, objet_id) WHERE resolue_le IS NULL;
CREATE INDEX idx_alertes_objet ON alertes(objet_type, objet_id);

-- ─── Les textes ─────────────────────────────────────────────────────────────
-- Deux messages de plus : le paiement par carte commencé et non abouti, et le
-- rappel. Le « paiement en attente » (virement) ne dit plus « 7 jours » et
-- porte le lien pour payer par carte — en version 2, seulement si Florent n'a
-- pas déjà réécrit la version 1.
INSERT OR IGNORE INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at) VALUES
  ('email-inscription-paiement-carte-1', 'inscription_paiement_carte', 'email', 'commun', 1,
   'Votre inscription : {{evenement}}',
   'Bonjour {{prenom}},

Votre place à « {{evenement}} » ({{dates}}) est bien gardée, mais votre paiement par carte n’a pas abouti.

Pour le régler ({{reste_a_payer}}) :
Par carte, en ligne : {{lien_paiement}}
Par virement : {{coordonnees_bancaires}}

Dès réception, je vous confirme votre inscription.

Florent', 1796342400000, 1796342400000),
  ('email-inscription-relance-1', 'inscription_relance', 'email', 'commun', 1,
   'Rappel : le paiement de votre inscription à {{evenement}}',
   'Bonjour {{prenom}},

Votre place à « {{evenement}} » ({{dates}}) vous attend, mais je n’ai pas encore reçu votre paiement ({{reste_a_payer}}).

Par carte, en ligne : {{lien_paiement}}
Par virement : {{coordonnees_bancaires}}

Si vous avez un empêchement, répondez simplement à ce message.

Florent', 1796342400000, 1796342400000);

INSERT OR IGNORE INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at)
  SELECT 'email-inscription-paiement-attente-2', 'inscription_paiement_attente', 'email', 'commun', 2,
   'Votre place est gardée : {{evenement}}',
   'Bonjour {{prenom}},

Votre place à « {{evenement}} » ({{dates}}) est gardée, le temps de votre virement de {{reste_a_payer}}.

Coordonnées bancaires : {{coordonnees_bancaires}}
Merci d’indiquer vos nom, prénom et la date du stage dans l’objet du virement.

Vous préférez payer par carte ? {{lien_paiement}}

Dès réception, je vous confirme votre inscription.

Florent', 1796342400000, 1796342400000
  WHERE NOT EXISTS (SELECT 1 FROM messages_modeles WHERE cle = 'inscription_paiement_attente' AND canal = 'email' AND cible = 'commun' AND version >= 2)
    AND EXISTS (SELECT 1 FROM messages_modeles WHERE id = 'email-inscription-paiement-attente-1' AND corps LIKE '%retenue pendant 7 jours%');
