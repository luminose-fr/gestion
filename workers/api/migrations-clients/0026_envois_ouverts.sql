-- Retenir les messages aux clients jusqu'au « go » de Florent (brief du 13/12/2026,
-- lot 2 ; SPEC §14.6.10). Google sera reconnecté en production avant le jour J :
-- sans ce réglage, un rappel dû de la base importée partirait avant le contrôle.
--
-- `envois_ouverts` : 1, les e-mails et les SMS aux clients partent ; 0 ou absent,
-- ils restent « prévus » — rien ne part, rien ne s'annule. Les alertes de Florent
-- ne sont pas retenues.
--
-- FERMÉ PAR DÉFAUT : une base neuve (celle de la production, puis la base importée)
-- n'a pas la ligne. Une base déjà en service — la recette, qui a déjà remis des
-- messages, à son détournement — reste ouverte : la couper ici arrêterait ses essais
-- sans rien protéger.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at)
  SELECT 'envois_ouverts', 1, 1797206400000, 1797206400000
  WHERE EXISTS (SELECT 1 FROM ordres WHERE sorte IN ('message.email', 'message.sms') AND premiere_remise_le IS NOT NULL);

-- Les deux alertes du 13/12/2026 : e-mail et appareils (3), comme les autres.
INSERT OR IGNORE INTO reglages (cle, valeur, created_at, updated_at) VALUES
  ('alerte_paiement_refuse', 3, 1797206400000, 1797206400000),
  ('alerte_questionnaire_manquant', 3, 1797206400000, 1797206400000);
