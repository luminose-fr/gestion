-- Les SMS, le rappel à heure fixe et les alertes de Florent (SPEC §14.6.3, §14.6.4 ;
-- demandes de Florent des 30/11 et 01/12/2026).
--
-- ─── Réglages ───────────────────────────────────────────────────────────────
-- `rappel_heure` : l'heure de Paris à laquelle partent les rappels. Les délais
-- `rappel_email_avant_h` et `rappel_sms_avant_h` restent en heures, lus en jours
-- entiers : 48 → « J-2, à rappel_heure ».
--
-- `sms_max_jour` : la borne des SMS remis à Make sur 24 heures glissantes, la
-- sœur de `emails_max_jour` (§14.5) — un SMS se paie.
--
-- `alerte_*` : ce que Florent reçoit lui-même, par évènement. Un masque :
-- 1 = e-mail, 2 = notification sur l'iPhone, 3 = les deux, 0 = rien.
-- `alerte_annulation` attend son évènement : aujourd'hui, seule la console annule.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('rappel_heure', 8, 1796083200000, 1796083200000),
  ('sms_max_jour', 30, 1796083200000, 1796083200000),
  ('alerte_reservation', 3, 1796083200000, 1796083200000),
  ('alerte_annulation', 3, 1796083200000, 1796083200000),
  ('alerte_questionnaire', 3, 1796083200000, 1796083200000),
  ('alerte_echec', 3, 1796083200000, 1796083200000);

-- 48 h, 72 h : déjà des jours entiers. Un 12 h d'avant (« la veille au soir »)
-- se lit désormais « la veille » : on l'écrit tel.
UPDATE reglages SET valeur = 24, updated_at = 1796083200000
  WHERE cle IN ('rappel_email_avant_h', 'rappel_sms_avant_h') AND valeur > 0 AND valeur < 24;

-- ─── Les modèles des SMS ────────────────────────────────────────────────────
-- Écrits sans « ê », « ô » ni apostrophe courbe : un seul de ces signes ferait
-- passer le SMS en Unicode, 70 caractères au lieu de 160 (packages/pratique,
-- `segmentsSms`). Ni lieu ni lien : une adresse ou un lien signé font deux SMS.
-- Pas de modèle d'annulation : sans modèle, le SMS d'annulation ne part pas.
INSERT OR IGNORE INTO messages_modeles (id, cle, canal, version, objet, corps, created_at, updated_at) VALUES
  ('sms-seance-confirmation-1', 'seance_confirmation', 'sms', 1, NULL,
   'Bonjour {{prenom}}, je vous confirme notre rendez-vous {{quand}}. Florent, Luminose', 1796083200000, 1796083200000),
  ('sms-seance-rappel-1', 'seance_rappel', 'sms', 1, NULL,
   'Bonjour {{prenom}}, petit rappel : nous avons rendez-vous {{quand}}. Bonne journée, Florent, Luminose', 1796083200000, 1796083200000);
