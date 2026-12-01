-- Le paiement en ligne (SPEC §14.6.6 ; contrat §3.3, §3.4) : le lien de
-- paiement d'une séance, par Stancer (via Make), et le paiement d'un stage,
-- par Stripe (en direct).
--
-- ─── La tentative de paiement ───────────────────────────────────────────────
-- `url_paiement` : la page du prestataire où la personne paie — celle que Make
-- rend après avoir créé le paiement chez Stancer. Rien de secret : elle ne
-- sert qu'à payer ce paiement-là, de ce montant-là.
-- `verifie_le` : la dernière fois que gestion a fait relire l'état du paiement
-- chez le prestataire. Le passage planifié ne relance pas une vérification
-- tant que la précédente est récente (le filet, quand la page n'est pas revenue).
ALTER TABLE paiements ADD COLUMN url_paiement TEXT;
ALTER TABLE paiements ADD COLUMN verifie_le INTEGER;
CREATE INDEX idx_paiements_statut ON paiements(statut, prestataire);

-- ─── Réglages ───────────────────────────────────────────────────────────────
-- La place gardée pendant qu'une personne paie un stage par carte se règle
-- déjà (`retenue_carte_h`, 0002) ; passé ce délai, elle est rendue et le
-- paiement annulé chez Stripe : un paiement plus tardif ne la reprend pas.
-- `commandes_inscription_max_jour` : la borne des inscriptions reçues du site
-- sur 24 heures glissantes, comme celle des réservations (§14.5).
-- `alerte_paiement` : Florent apprend qu'un paiement en ligne a abouti — le
-- masque des alertes du §14.6.4 (1 e-mail, 2 iPhone, 3 les deux, 0 rien).
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('commandes_inscription_max_jour', 30, 1796256000000, 1796256000000),
  ('alerte_paiement', 3, 1796256000000, 1796256000000);

-- ─── L'inscription à un stage, depuis le site ───────────────────────────────
-- Une commande de la porte publique (contrat §3.3) : la sorte `inscription`
-- s'ajoute à la liste. SQLite ne change pas la contrainte d'une colonne : la
-- table est refaite, à l'identique sauf cette liste (comme en 0004).
CREATE TABLE commandes_p (
  id          TEXT PRIMARY KEY,
  porte       TEXT NOT NULL CHECK (porte IN ('publique', 'service')),
  cle         TEXT NOT NULL,
  sorte       TEXT NOT NULL CHECK (sorte IN ('questionnaire', 'confirmation', 'reservation', 'inscription')),
  objet_type  TEXT,
  objet_id    TEXT,
  empreinte   TEXT NOT NULL,
  recu        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
INSERT INTO commandes_p (id, porte, cle, sorte, objet_type, objet_id, empreinte, recu, created_at, updated_at)
  SELECT id, porte, cle, sorte, objet_type, objet_id, empreinte, recu, created_at, updated_at FROM commandes;
DROP TABLE commandes;
ALTER TABLE commandes_p RENAME TO commandes;
CREATE UNIQUE INDEX idx_commandes_cle ON commandes(porte, cle);
CREATE INDEX idx_commandes_created ON commandes(created_at);
CREATE INDEX idx_commandes_objet ON commandes(objet_type, objet_id);

-- ─── Deux alertes de plus ───────────────────────────────────────────────────
-- `paiement_tardif` : un paiement abouti après que la place a été rendue — il
-- est enregistré, il ne reprend pas la place ; Florent rembourse ou réinscrit.
-- `paiement_ecart` : un prestataire annonce un montant, une devise ou un
-- environnement (réel, test) qui ne sont pas ceux de la tentative : rien n'est
-- marqué payé, Florent regarde.
CREATE TABLE alertes_p (
  id          TEXT PRIMARY KEY,
  sorte       TEXT NOT NULL CHECK (sorte IN (
                'a_rapprocher', 'a_revoir', 'ecart_fiche', 'second_questionnaire', 'message_echec',
                'confirmation_contraire', 'borne_atteinte', 'modele_absent', 'paiement_tardif', 'paiement_ecart')),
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
