-- Un créneau s'est libéré (parcours de Florent du 06/12/2026, SPEC §14.6.8) :
-- les personnes en liste d'attente sont prévenues toutes en même temps, et la
-- première qui confirme avance son rendez-vous.
--
-- ─── Les créneaux rendus ────────────────────────────────────────────────────
-- Un créneau naît d'un mouvement — une annulation, un déplacement, celui de
-- Florent ou celui de la personne qui avance son rendez-vous — et il porte
-- l'identifiant de ce mouvement : rejouée, la libération ne le double pas.
-- `debut`, `fin` : l'intervalle rendu, marge comprise. `type_seance_id`,
-- `duree_min` : le rendez-vous qui l'occupait — seules les séances du même type
-- et de la même durée sont prévenues. `pris_par`, `pris_le` : la séance qui
-- l'a pris, quand — le premier qui confirme (`… WHERE pris_par IS NULL`).
-- Qui a été prévenu se lit dans les ordres (`creneau_libere:<créneau>:…`).
--
-- Aucune personne ici : des heures et deux liens vers des séances, détachés à
-- l'effacement (règle 8). Pas de clé étrangère vers le mouvement : il part avec
-- sa séance, et le créneau reste celui de l'histoire.
CREATE TABLE creneaux_liberes (
  id              TEXT PRIMARY KEY,
  debut           INTEGER NOT NULL,
  fin             INTEGER NOT NULL CHECK (fin > debut),
  type_seance_id  TEXT REFERENCES types_seance(id),
  duree_min       INTEGER NOT NULL CHECK (duree_min > 0),
  source_seance_id TEXT REFERENCES seances(id) ON DELETE SET NULL,
  pris_par        TEXT REFERENCES seances(id) ON DELETE SET NULL,
  pris_le         INTEGER,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX idx_creneaux_liberes_debut ON creneaux_liberes(debut);

-- ─── Une commande de plus : avancer son rendez-vous ─────────────────────────
-- La confirmation de la page (`POST /v1/creneau-libere/confirmer`) porte une
-- clé (règle 5) : la sorte `deplacement` s'ajoute. SQLite ne change pas la
-- contrainte d'une colonne : la table est refaite, à l'identique sauf cette
-- liste (comme en 0004 et 0014).
CREATE TABLE commandes_p (
  id          TEXT PRIMARY KEY,
  porte       TEXT NOT NULL CHECK (porte IN ('publique', 'service')),
  cle         TEXT NOT NULL,
  sorte       TEXT NOT NULL CHECK (sorte IN ('questionnaire', 'confirmation', 'reservation', 'inscription', 'deplacement')),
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

-- ─── L'alerte « Rendez-vous avancé » ────────────────────────────────────────
-- Un masque, comme les autres alertes (0012) : 1 e-mail, 2 iPhone, 3 les deux.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('alerte_avance', 3, 1796688000000, 1796688000000);

-- ─── Les textes ─────────────────────────────────────────────────────────────
-- « Un créneau s'est libéré plus tôt » : le texte de Florent du 06/12, les deux
-- dates dans l'encadré des faits, le lien en bouton « Voir et prendre ce
-- créneau ». Pas de SMS pour ce message.
-- « Rendez-vous avancé » : le message que reçoit la personne qui a avancé son
-- rendez-vous elle-même — celui du déplacement commence par « Comme convenu »,
-- qui ne lui va pas (règle 8 du parcours). E-mail et SMS.
INSERT OR IGNORE INTO messages_modeles (id, cle, canal, cible, version, objet, corps, created_at, updated_at) VALUES
  ('email-creneau-libere-1', 'creneau_libere', 'email', 'commun', 1,
   'Un créneau s’est libéré plus tôt',
   'Bonjour {{prenom}},

Un créneau vient de se libérer avant votre rendez-vous.

{{faits}}

{{lien_deplacement}}

Ce créneau est proposé à plusieurs personnes : il revient à la première qui confirme.
Sans action de votre part, vous gardez votre rendez-vous du {{quand}}.

À bientôt,
Florent Jaouali', 1796688000000, 1796688000000),
  ('email-seance-avancee-1', 'seance_avancee', 'email', 'commun', 1,
   'Votre rendez-vous est déplacé au {{quand}}',
   'Bonjour {{prenom}},

Votre rendez-vous est bien déplacé au {{quand}}, {{lieu}}.

{{lien_paiement}}

Si vous avez un empêchement, répondez simplement à ce message.

À bientôt,
Florent Jaouali', 1796688000000, 1796688000000),
  ('sms-seance-avancee-1', 'seance_avancee', 'sms', 'commun', 1, NULL,
   'Bonjour {{prenom}}, votre rendez-vous est bien déplacé au {{quand}}.', 1796688000000, 1796688000000);
