-- Les demandes du serveur MCP aux modèles, en différé (SPEC §7.1, v3.15).
--
-- Une demande est un travail : créé par POST /api/ai/mcp, exécuté par le
-- consommateur de la file IA_FILE, relu par le serveur MCP. Le contenu et la
-- réponse s'effacent 24 heures après la fin du travail ; la ligne reste, sans
-- eux, pour le journal. Aucune donnée de client n'y passe : le jeton du
-- serveur n'en atteint aucune (§14.2).
CREATE TABLE ia_demandes (
  numero              INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at          INTEGER NOT NULL,      -- ms
  debut_at            INTEGER,               -- le consommateur l'a prise
  fin_at              INTEGER,               -- finie, échouée ou expirée

  modele_id           TEXT,                  -- NULL : un code OpenRouter hors du catalogue
  modele_libelle      TEXT NOT NULL,
  api_code            TEXT NOT NULL,
  provider            TEXT NOT NULL,

  statut              TEXT NOT NULL DEFAULT 'en_attente'
                      CHECK (statut IN ('en_attente', 'en_cours', 'finie', 'echouee', 'expiree')),

  parametres          TEXT NOT NULL,         -- JSON : effort, maxTokens, json, pièces citées
  contenu             TEXT,                  -- JSON : system, messages — NULL une fois effacé
  reponse             TEXT,                  -- NULL tant qu'elle n'est pas là, ou une fois effacée
  efface_at           INTEGER,               -- quand contenu et réponse ont été effacés

  jetons_entree       INTEGER,
  jetons_sortie       INTEGER,
  jetons_raisonnement INTEGER,               -- quand le fournisseur le dit
  cout_usd            REAL,                  -- NULL : le fournisseur ne l'a pas dit
  duree_ms            INTEGER,
  generation_id       TEXT,                  -- l'identifiant du fournisseur (OpenRouter : gen-…)
  erreur              TEXT,
  avertissements      TEXT,                  -- JSON : ce qui n'a pas pu être transmis

  cle                 TEXT                   -- idempotence, sur 24 heures
);

CREATE INDEX idx_ia_demandes_date ON ia_demandes(created_at);
CREATE INDEX idx_ia_demandes_cle ON ia_demandes(cle, created_at);
CREATE INDEX idx_ia_demandes_fin ON ia_demandes(fin_at);

-- Les pièces : un texte déposé une fois, cité par plusieurs demandes, effacé
-- 24 heures après son dépôt.
CREATE TABLE ia_pieces (
  id          TEXT PRIMARY KEY,
  titre       TEXT NOT NULL,
  texte       TEXT NOT NULL,
  taille      INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  expire_at   INTEGER NOT NULL
);

CREATE INDEX idx_ia_pieces_expire ON ia_pieces(expire_at);
