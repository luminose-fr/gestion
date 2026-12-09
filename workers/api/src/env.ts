export type Env = {
  DB: D1Database;

  /**
   * La base des clients, `luminose-clients` (SPEC §14.4) : les personnes, les
   * séances, les évènements. Une base à part, qui ne connaît pas `DB`.
   *
   * FACULTATIVE, comme les liaisons ci-dessous, et c'est ce qui tient la règle
   * du chantier : absente, toute route des clients répond 409 et le reste de
   * l'application fonctionne à l'identique (§14.2, règle 2). En production,
   * elle n'est posée qu'après les protections de la phase S4.
   *
   * Seul `src/clients/base.ts` la lit (règle 1) ; un test le vérifie.
   */
  CLIENTS?: D1Database;

  /**
   * Les changements poussés à l'app Mac (SPEC §17.5) : un Durable Object qui ne
   * tient qu'un numéro par famille de données. FACULTATIF : absent, rien n'est
   * signalé et l'app relit au réseau, comme avant.
   */
  CHANGEMENTS?: DurableObjectNamespace;

  /**
   * Où l'on est : `[vars]` de wrangler.toml (SPEC §14.8). Fixe l'origine
   * acceptée pour une écriture (environnement.ts) et le bandeau de la console.
   * Absente — un déploiement d'avant la v3.0 —, l'origine reste celle d'avant.
   */
  ENVIRONNEMENT?: 'production' | 'recette' | 'local';

  /**
   * Workers AI — la transcription mot à mot des prises vidéo (SPEC §12.5).
   *
   * FACULTATIF, comme les jetons ci-dessous : absente, seule la transcription
   * se tait, en disant quoi ajouter à wrangler.toml. Pas de clé : c'est une
   * liaison du Worker, rien ne se pose dans Réglages.
   */
  AI?: Ai;

  /**
   * Le bucket R2 du montage — prises vidéo et visuels des Reels expliqués
   * (SPEC §12.4). FACULTATIF au même titre : absent, le storyboard se lit, et
   * seuls les dépôts se taisent en disant quoi ajouter.
   */
  MONTAGE?: R2Bucket;

  /**
   * Le client OAuth de l'agenda Google, en REPLI (§14.12) : il se pose d'ordinaire depuis
   * Réglages → Agenda Google, et vit alors dans app_settings. Facultatifs.
   */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;

  /** Clé de signature des jetons de session. Repli sur AUTH_PASSWORD (SPEC §7). */
  SESSION_SECRET?: string;
  AUTH_USERNAME: string;
  AUTH_PASSWORD: string;

  /**
   * Clés des fournisseurs d'IA, en REPLI : depuis l'administration, elles
   * peuvent être posées en base (voir keys.ts), et la base l'emporte. Aucune
   * ne quitte le Worker dans un cas comme dans l'autre (CLAUDE.md règle 1).
   */
  ONE_MIN_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;

  /**
   * Jeton GitHub à portée réduite — dépôt `luminose-fr/gestion` seul, droits
   * « Contents: write » (commiter le corpus) et « Actions: write » (lancer le
   * déploiement).
   *
   * FACULTATIF, et c'est la garantie : absent, tout ce qui LIT le corpus
   * fonctionne exactement comme avant. Seuls les boutons d'écriture et de
   * déploiement se taisent, en le disant.
   */
  GITHUB_TOKEN?: string;

  /**
   * Lecture des analytics Cloudflare — portée « Account Analytics: Read », et
   * rien d'autre. Il ne peut ni écrire, ni déployer, ni lire une donnée
   * applicative.
   *
   * FACULTATIF, comme `GITHUB_TOKEN` et pour la même raison : absent, tout le
   * reste de l'application fonctionne à l'identique et seul l'écran des quotas
   * se tait, en disant ce qui lui manque.
   */
  CLOUDFLARE_ANALYTICS_TOKEN?: string;
  /** L'identifiant du compte Cloudflare — `accountTag` dans l'API GraphQL. */
  CLOUDFLARE_ACCOUNT_ID?: string;

  /**
   * L'empreinte (SHA-256, hexadécimal) du jeton du serveur MCP — jamais le
   * jeton lui-même, que seul le Worker MCP garde (acces-mcp.ts, SPEC §7).
   *
   * FACULTATIF, comme les jetons ci-dessus : absente, un porteur est refusé,
   * et la console fonctionne à l'identique.
   */
  MCP_JETON_EMPREINTE?: string;

  /**
   * Les plafonds, sur 24 heures, des appels que le serveur MCP fait aux
   * modèles de la console (routes/ia-mcp.ts) : un nombre d'appels, et des
   * dollars — ceux que les fournisseurs déclarent. FACULTATIFS : absents,
   * cent appels et cinq dollars ; illisibles, la route se ferme.
   */
  MCP_IA_APPELS_MAX_JOUR?: string;
  MCP_IA_COUT_MAX_JOUR_USD?: string;
  /** La taille d'une demande, en caractères, pièces et consigne comprises (§7.1). Absente : 200 000. */
  MCP_IA_TAILLE_MAX?: string;

  /**
   * La file des demandes du serveur MCP aux modèles (SPEC §7.1) : elle ne porte
   * que leur numéro. FACULTATIVE : absente, une demande est refusée en le
   * disant, et rien d'autre ne change.
   */
  IA_FILE?: Queue<{ numero: number }>;

  /**
   * Le secret des portes (SPEC §14.5, §14.6) : deux sous-clés en sont dérivées,
   * l'une signe les liens envoyés aux personnes, l'autre calcule l'empreinte
   * des envois (clients/jetons.ts).
   *
   * FACULTATIF : absent, aucun jeton n'est signé ni reconnu, et recevoir une
   * commande est une panne — la porte rend un 5xx, rien n'est enregistré à
   * moitié. Le reste de la console fonctionne à l'identique.
   */
  PORTES_SECRET?: string;

  /**
   * L'origine du site de cet environnement (SPEC §14.5) : celle des liens
   * envoyés aux personnes, `<ORIGINE_SITE>/#r=<jeton>`. En recette, la page
   * d'essai (`https://essai-recette.luminose.fr`) ; en local, la porte en
   * `wrangler dev`. ABSENTE à la racine : la production n'a pas de lien à
   * fabriquer dans cette phase, et la route qui en fabrique répond par un
   * `Refus`.
   */
  ORIGINE_SITE?: string;

  /**
   * L'empreinte (SHA-256, hexadécimal) du jeton que Make présente sur la porte
   * de service — jamais le jeton lui-même, comme `MCP_JETON_EMPREINTE`
   * (SPEC §14.5). Le jeton n'ouvre que la confirmation d'un ordre.
   *
   * FACULTATIF : absente, tout porteur est refusé.
   */
  SERVICE_JETON_EMPREINTE?: string;

  /**
   * Le secret que gestion présente à Make, en en-tête, à chaque remise d'un
   * ordre (SPEC §14.6), et l'adresse du webhook Make des ordres `message.email`.
   *
   * FACULTATIFS l'un et l'autre, comme chaque webhook : sans eux, un ordre reste
   * `prevu`, visible dans la console, et rien d'autre ne casse. L'adresse d'un
   * webhook vaut un droit d'envoi : elle n'est ni journalisée ni rangée.
   */
  MAKE_SECRET?: string;
  MAKE_WEBHOOK_MESSAGE_EMAIL?: string;
  /**
   * L'adresse du webhook Make des ordres `notification.florent` : la
   * notification sur l'iPhone de Florent à chaque réservation du site
   * (clients/notifications.ts). FACULTATIVE : absente, rien ne part, et les
   * notifications en attente se périment au lieu de s'accumuler.
   */
  MAKE_WEBHOOK_NOTIFICATION_FLORENT?: string;
  /**
   * L'adresse du webhook Make des ordres `message.sms` (SPEC §14.6.3) : Make
   * les envoie par Brevo. Absente, les SMS restent `prevu` et rien ne casse.
   */
  MAKE_WEBHOOK_MESSAGE_SMS?: string;
  /**
   * L'adresse du webhook Make qui inscrit une adresse à la lettre d'information
   * dans Brevo (`POST /v1/newsletter`, SPEC §14.12 point 2). FACULTATIVE :
   * absente, la porte répond `ferme` à une inscription, et rien d'autre ne
   * change.
   */
  MAKE_WEBHOOK_CONTACT_BREVO?: string;

  /**
   * Hors production, l'adresse vers laquelle tout e-mail est détourné
   * (SPEC §14.6). C'est `ENVIRONNEMENT === 'production'`, et lui seul, qui
   * autorise un vrai destinataire : ailleurs, sans une adresse de détournement
   * valide et unique, rien ne part — un oubli de configuration ne doit pas
   * pouvoir écrire à une vraie personne.
   */
  DETOURNEMENT_EMAIL?: string;
  /** Le numéro vers lequel tout SMS est détourné hors production, au format `+33…`. Même règle. */
  DETOURNEMENT_SMS?: string;

  /**
   * Qonto, pour les factures brouillon des séances (décision du 29/11/2026).
   * La clé d'API (`identifiant:clé-secrète`) se pose de préférence dans
   * Réglages → Connexions, comme celles des modèles ; cette variable n'est
   * que le repli d'un `wrangler secret put`.
   *
   * Hors production, gestion ne parle qu'au bac à sable de Qonto, qui exige en
   * plus le jeton personnel du portail des développeurs : sans lui, rien ne
   * part — une recette ne doit jamais pouvoir écrire dans le vrai compte.
   *
   * FACULTATIVES l'une et l'autre : absentes, seul le bouton de la facture
   * refuse, en disant quoi poser.
   */
  QONTO_CLE?: string;
  QONTO_JETON_STAGING?: string;
  /** Le compte à indiquer, s'il n'est pas le principal de l'organisation. Facultatif. */
  QONTO_IBAN?: string;

  /**
   * Stancer, pour le paiement d'une séance et d'un stage (SPEC §14.6.6, v3.11) :
   * sa clé SECRÈTE (`stest_…` hors production, `sprod_…` en production). Elle
   * se pose de préférence dans Réglages → Connexions (`stancer`) ; cette
   * variable n'en est que le repli.
   *
   * FACULTATIVE : sans clé, payer en ligne est une panne pour la page (le site
   * affiche le téléphone de Florent), et rien d'autre ne casse.
   */
  /**
   * La conversion Google Ads (SPEC §14.6.9) : secrets posés par Florent. Absents,
   * l'import attend ; hors production, rien ne part chez Google de toute façon.
   */
  GOOGLE_ADS_CLIENT_ID?: string;
  GOOGLE_ADS_CLIENT_SECRET?: string;
  GOOGLE_ADS_REFRESH_TOKEN?: string;
  GOOGLE_ADS_DEVELOPER_TOKEN?: string;
  GOOGLE_ADS_CUSTOMER_ID?: string;
  GOOGLE_ADS_LOGIN_CUSTOMER_ID?: string;
  /** Une variable : l'identifiant de l'action de conversion. */
  GOOGLE_ADS_CONVERSION_ACTION?: string;
  /**
   * Les stages sur le site (SPEC §14.6.9) : la branche du dépôt du site où les
   * écrire. Absente — par défaut —, rien n'est écrit. `SITE_DEPOT` :
   * `proprietaire/nom`, `luminose-fr/luminose-fr.github.io` par défaut.
   */
  SITE_BRANCHE?: string;
  SITE_DEPOT?: string;
  STANCER_CLE?: string;
  /**
   * La clé d'API de Brevo (SPEC §14.6.9) : les SMS et la lettre d'information.
   * Un REPLI : la clé se pose d'abord dans Réglages → Connexions (`brevo`).
   * FACULTATIVE : sans elle, les SMS attendent et l'inscription à la lettre
   * répond en panne ; rien d'autre ne change.
   */
  BREVO_CLE?: string;
  /**
   * Les clés VAPID des notifications web (SPEC §14.6.9) : la publique (point non
   * compressé, base64url — l'écran la donne au navigateur), la privée (`d`,
   * base64url, SECRET), et le sujet (`mailto:` ou `https:`, facultatif).
   * `node workers/api/scripts/cles-vapid.mjs` en tire une paire. FACULTATIVES :
   * sans elles, les alertes ne partent que par e-mail, et Réglages › Alertes le dit.
   * Changer de paire désabonne tous les appareils.
   */
  VAPID_CLE_PUBLIQUE?: string;
  VAPID_CLE_PRIVEE?: string;
  VAPID_SUJET?: string;

  /**
   * La page de paiement d'une séance (SPEC §14.6.6) : celle du lien
   * (`<PAGE_PAIEMENT>#paiement=<jeton>`), et celle où Stancer ramène la
   * personne. En recette comme en production, celle du site.
   * ABSENTE : aucun lien de paiement ne se fabrique — le bouton de la séance
   * le dit, et `{{lien_paiement}}` reste vide.
   */
  PAGE_PAIEMENT?: string;

  /**
   * La page d'inscription à un stage, où Stancer ramène la personne après le
   * paiement (`<PAGE_INSCRIPTION>?retour=stancer#inscription=<référence>`). En
   * recette comme en production, l'étape 2 du site. ABSENTE :
   * s'inscrire à un stage payant est une panne pour la page.
   */
  PAGE_INSCRIPTION?: string;

  /**
   * La page de commande de l'Oracle (SPEC §14.6.9, lot 7), où Stancer ramène
   * la personne après le paiement (`<PAGE_ORACLE>?retour=stancer#<référence>`).
   * ABSENTE : commander répond `ferme`, la page dit d'écrire à Florent, et
   * l'écran Oracle de la console le signale. Rien d'autre ne casse.
   */
  PAGE_ORACLE?: string;

  /**
   * La page du site où l'on avance son rendez-vous sur un créneau libéré
   * (§14.6.8) : celle du bouton « Voir et prendre ce créneau »
   * (`<PAGE_CRENEAU>#creneau=<jeton>`). ABSENTE : le message « Un créneau
   * s'est libéré plus tôt » ne part pas — un e-mail sans son bouton ne sert à rien.
   */
  PAGE_CRENEAU?: string;
};

/** Qui appelle : la console, par son jeton de session, ou le serveur MCP, par le sien. */
export type Appelant = 'console' | 'mcp';

/** Le contexte Hono des routes qui distinguent leur appelant. */
export type Contexte = { Bindings: Env; Variables: { appelant: Appelant; /** Session ouverte avec une clé d'accès (SPEC §14.11, S4). */ deuxFacteurs?: boolean } };
