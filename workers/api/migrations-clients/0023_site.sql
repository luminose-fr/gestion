-- Les stages écrits sur le site par la console (SPEC §14.6.9, v3.19) : ce
-- que Make faisait chaque nuit depuis Notion. L'empreinte du dernier fichier
-- écrit, pour n'écrire que ce qui a changé ; l'instant où il l'a été.
ALTER TABLE evenements ADD COLUMN site_empreinte TEXT;
ALTER TABLE evenements ADD COLUMN site_ecrit_le INTEGER;
