/**
 * Réglages › Services (passation 08, 10/12/2026) : le catalogue des services
 * extérieurs dont Gestion se sert, et le calcul de leur état.
 *
 * Le service est le seul axe de rangement : tout ce qui configure un service
 * vit dans sa fiche, et nulle part ailleurs. Une fiche a jusqu'à trois
 * sections, toujours dans cet ordre — Accès (clés, à sens unique), Compte
 * (références administratives), Fonctionnement (titre propre au service).
 *
 * Ce module ne fait que décrire et calculer : il ne lit rien. Les valeurs
 * viennent de quatre lectures (clés, réglages, réglages de la pratique, agenda)
 * et de l'environnement, que l'écran réunit dans `Donnees`. Le stockage, lui,
 * ne change pas : `provider_key:` et `reglage:` dans la base éditoriale, la
 * table `reglages` de la base des clients pour la liste Brevo et la valeur de
 * la conversion.
 */
import type { ProviderKeyState, ReglageTexte } from '../../services/apiService';

export type Champ =
  | { type: 'cle'; id: string; libelle: string; libelleRecette?: string; aide: string; ph?: string; facultatif?: boolean; horsProduction?: boolean }
  | { type: 'reglage'; nom: string; libelle: string; aide: string; ph?: string; facultatif?: boolean; forme?: 'url' | 'email' | 'telephone' | 'nombre' | 'texte' }
  /** Un réglage entier de la base des clients ; `euros` se saisit en euros et se range en centimes. */
  | { type: 'pratique'; cle: string; libelle: string; aide: string; ph?: string; facultatif?: boolean; unite: 'nombre' | 'euros' }
  | { type: 'lu'; libelle: string; texte: string }
  /** Le client OAuth et le compte connecté de Google : un bloc à lui. */
  | { type: 'google_acces' }
  /** Les agendas lus et celui où s'écrivent les rendez-vous. */
  | { type: 'google_agenda' };

export type Section = { titre: string; aide: string; champs: Champ[] };

export type Service = {
  id: string;
  nom: string;
  famille: 'Rédaction IA' | 'Site et hébergement' | 'Paiements et factures' | 'Messages et agenda' | 'Publicité';
  /** La phrase de la liste ; `roleRecette` la remplace en recette. */
  role: string;
  roleRecette?: string;
  /** Le premier paragraphe de la fiche. */
  presentation: string;
  /** Sa fonction vit dans la base des clients : sans elle, « Pas encore en service ». */
  exigeBase: boolean;
  /** Ce qui attend tant qu'il manque une valeur — la ligne de l'avis. */
  effet: string;
  /** Un service facultatif sans clé dit « Aucune clé », jamais « À saisir ». */
  facultatif?: boolean;
  /** Recette : le compte d'essai du service (Stancer, Qonto). */
  essai?: { titre: string; texte: string };
  /** Ce que fait le service, pour l'avis « Pas encore en service ». */
  vitDans?: string;
  sections: Section[];
};

const ACCES = 'Ce qui permet à Gestion d’agir dans votre compte. Une clé se saisit et ne se relit plus : seuls ses quatre derniers caractères restent affichés.';
const COMPTE = (nom: string) => `Les références de votre compte chez ${nom}.`;

/**
 * L'adresse de vos alertes : elle vivait dans la fiche Google ; depuis le 17/12/2026, dans
 * Réglages › Mes alertes, à côté des appareils abonnés. Le stockage ne change pas.
 */
export const CHAMP_ALERTES: Extract<Champ, { type: 'reglage' }> = {
  type: 'reglage', nom: 'ALERTES_EMAIL', libelle: 'Adresse qui reçoit vos alertes', forme: 'email', ph: 'vous@exemple.fr', facultatif: true,
  aide: 'Les e-mails que Gestion vous envoie à vous — réservation, annulation, paiement, envoi en échec — partent de votre compte Google. Vide : ce compte en production, l’adresse qui reçoit tous les e-mails en recette. Remplie, elle sert dans les deux, sans toucher aux e-mails des personnes.',
};

export const SERVICES: Service[] = [
  // ── Rédaction IA ──
  { id: 'openrouter', nom: 'OpenRouter', famille: 'Rédaction IA', exigeBase: false, facultatif: true,
    role: 'Modèles de rédaction, et lecture du solde du compte',
    presentation: 'OpenRouter donne accès à la plupart des modèles de rédaction, avec une seule clé. Une seconde clé, de gestion, lit le solde du compte pour Rédaction IA › Coûts et durées.',
    effet: 'Les modèles d’OpenRouter ne répondent pas.',
    sections: [{ titre: 'Accès', aide: ACCES, champs: [
      { type: 'cle', id: 'openrouter', libelle: 'Clé des modèles', aide: 'Dans OpenRouter, Keys.', facultatif: true },
      { type: 'cle', id: 'openrouter_gestion', libelle: 'Clé de lecture du solde', aide: 'Une clé « de gestion » d’OpenRouter. Elle n’appelle aucun modèle : elle sert seulement à afficher le solde dans Rédaction IA › Coûts et durées.', facultatif: true },
    ] }] },
  { id: 'anthropic', nom: 'Anthropic', famille: 'Rédaction IA', exigeBase: false, facultatif: true,
    role: 'Modèles Claude, appelés en direct',
    presentation: 'Les modèles Claude, appelés directement chez Anthropic, sans intermédiaire. La veille des modèles s’en sert aussi.',
    effet: 'Les modèles Claude en direct ne répondent pas.',
    sections: [{ titre: 'Accès', aide: ACCES, champs: [
      { type: 'cle', id: 'anthropic', libelle: 'Clé', aide: 'Dans la console d’Anthropic, API Keys.', facultatif: true },
    ] }] },
  { id: 'onemin', nom: '1min.ai', famille: 'Rédaction IA', exigeBase: false, facultatif: true,
    role: 'Modèles de rédaction, et veille des nouveaux modèles',
    presentation: '1min.ai donne accès à des modèles de rédaction, et son catalogue nourrit la veille des nouveaux modèles.',
    effet: 'Les modèles de 1min.ai ne répondent pas.',
    sections: [{ titre: 'Accès', aide: ACCES, champs: [
      { type: 'cle', id: 'onemin', libelle: 'Clé', aide: 'Dans 1min.ai, API.', facultatif: true },
    ] }] },
  { id: 'openai', nom: 'OpenAI', famille: 'Rédaction IA', exigeBase: false, facultatif: true,
    role: 'Modèles OpenAI, appelés en direct · facultatif',
    presentation: 'Les modèles d’OpenAI, appelés directement. Facultatif : les mêmes modèles passent aussi par OpenRouter.',
    effet: 'Les modèles OpenAI en direct ne répondent pas.',
    sections: [{ titre: 'Accès', aide: ACCES, champs: [
      { type: 'cle', id: 'openai', libelle: 'Clé', aide: 'Dans OpenAI, API keys.', facultatif: true },
    ] }] },
  { id: 'mcp', nom: 'Requêtes IA depuis un serveur MCP', famille: 'Rédaction IA', exigeBase: false,
    role: 'Ce qu’un assistant relié au serveur MCP peut demander aux modèles de Gestion',
    presentation: 'Un assistant relié au serveur MCP de Luminose — Claude ou un autre — peut interroger les modèles réglés dans Gestion, avec les clés de Gestion, qu’il ne voit jamais. Ces plafonds limitent ce qu’il peut demander sur 24 heures.',
    effet: '',
    sections: [
      { titre: 'Plafonds', aide: 'Vides : les valeurs par défaut, indiquées sous chaque champ. Au-delà d’un plafond, la demande est refusée et l’assistant en reçoit la raison.', champs: [
        { type: 'reglage', nom: 'MCP_IA_APPELS_MAX_JOUR', libelle: 'Demandes par jour', aide: 'Par défaut : 100.', ph: '100', facultatif: true, forme: 'nombre' },
        { type: 'reglage', nom: 'MCP_IA_COUT_MAX_JOUR_USD', libelle: 'Dépense par jour, en dollars', aide: 'Par défaut : 5 $. Les modèles facturent en dollars.', ph: '5', facultatif: true, forme: 'nombre' },
        { type: 'reglage', nom: 'MCP_IA_TAILLE_MAX', libelle: 'Taille d’une demande, en caractères', aide: 'Par défaut : 200 000, soit un document d’environ 80 pages.', ph: '200000', facultatif: true, forme: 'nombre' },
      ] },
      { titre: 'Ce qui se règle ailleurs', aide: 'Le serveur MCP a sa propre configuration, hors de Gestion : il ne partage avec elle ni secret ni accès.', champs: [
        { type: 'lu', libelle: 'Accès à Google Ads et à Tag Manager', texte: 'Propres au serveur MCP. Un jeton Google Ads renouvelé ici ne l’est pas pour lui.' },
        { type: 'lu', libelle: 'Accès au corpus', texte: 'Le serveur MCP a son propre jeton GitHub.' },
        { type: 'lu', libelle: 'Plafonds des écritures dans Google Ads', texte: 'Budgets, enchères et nombre d’écritures par jour : dans la configuration du serveur MCP.' },
      ] },
    ] },

  // ── Site et hébergement ──
  { id: 'github', nom: 'GitHub', famille: 'Site et hébergement', exigeBase: false,
    role: 'Le corpus modifié et déployé depuis Gestion, et les stages publiés sur le site',
    presentation: 'Gestion écrit dans GitHub : le corpus modifié depuis Corpus, le déploiement lancé par « Déployer », et les stages publiés sur le site.',
    effet: 'Le corpus ne peut ni être modifié ni déployé depuis Gestion, et aucun stage n’est publié.',
    sections: [{ titre: 'Accès', aide: ACCES, champs: [
      { type: 'cle', id: 'github', libelle: 'Jeton', aide: 'Un jeton à grain fin, qui peut écrire dans le dépôt de Gestion et dans celui du site. Dans GitHub, Settings › Developer settings.' },
    ] }] },
  { id: 'cloudflare', nom: 'Cloudflare', famille: 'Site et hébergement', exigeBase: false,
    role: 'Consommation du jour, face au plan gratuit',
    presentation: 'Gestion lit chez Cloudflare la consommation du jour, face au plan gratuit : elle s’affiche en tête de cette fiche.',
    effet: 'La consommation de Cloudflare ne se lit pas.',
    sections: [
      { titre: 'Accès', aide: ACCES, champs: [
        { type: 'cle', id: 'cloudflare', libelle: 'Jeton', aide: 'Un jeton qui a seulement le droit « Account Analytics: Read ».' },
      ] },
      { titre: 'Compte', aide: COMPTE('Cloudflare'), champs: [
        { type: 'reglage', nom: 'CLOUDFLARE_ACCOUNT_ID', libelle: 'Identifiant du compte', aide: 'Dans Cloudflare, en bas à droite de la page d’accueil du compte.', ph: '32 caractères' },
      ] },
    ] },
  { id: 'site', nom: 'Site luminose.fr', famille: 'Site et hébergement', exigeBase: true,
    role: 'L’adresse vers laquelle pointent les liens envoyés, et la branche où s’écrivent les stages',
    presentation: 'L’adresse du site vers laquelle pointent les liens envoyés aux personnes, et l’endroit où Gestion écrit les stages publiés.',
    vitDans: 'Les liens envoyés aux personnes et les stages publiés',
    effet: 'Les liens envoyés aux personnes ou les stages publiés attendent.',
    sections: [
      { titre: 'Pages du site', aide: 'Seul le début de l’adresse change d’un environnement à l’autre : les pages, elles, sont celles du site.', champs: [
        { type: 'reglage', nom: 'ORIGINE_SITE', libelle: 'Adresse du site', forme: 'url', ph: 'https://luminose.fr',
          aide: 'Le début de tous les liens envoyés aux personnes : questionnaire de santé, paiement d’une séance, paiement d’une inscription à un stage, rendez-vous avancé, commande de l’Oracle.' },
        { type: 'lu', libelle: 'Les pages où mènent ces liens', texte: '/respiration-holotropique/questionnaire-sante.html · /payer-seance.html · /respiration-holotropique/inscription-etape-2.html · /rendez-vous/avancer.html · /outils/oracle/commande.html' },
      ] },
      { titre: 'Publication des stages', aide: 'Gestion écrit chaque stage publié dans le dépôt du site, avec le jeton saisi dans la fiche GitHub.', champs: [
        { type: 'reglage', nom: 'SITE_BRANCHE', libelle: 'Branche du site', aide: 'Tant qu’elle est vide, aucun stage n’est écrit sur le site.', ph: 'master' },
        { type: 'reglage', nom: 'SITE_DEPOT', libelle: 'Dépôt du site', aide: 'Vide : luminose-fr/luminose-fr.github.io.', ph: 'propriétaire/nom', facultatif: true },
      ] },
    ] },

  // ── Paiements et factures ──
  { id: 'stancer', nom: 'Stancer', famille: 'Paiements et factures', exigeBase: true,
    role: 'Paiements des séances, des stages et de l’Oracle',
    roleRecette: 'Paiements des séances, des stages et de l’Oracle · compte d’essai',
    presentation: 'Gestion encaisse par Stancer les séances, les stages et l’Oracle : il crée le lien de paiement et apprend quand le paiement est fait.',
    vitDans: 'Les paiements des séances, des stages et de l’Oracle',
    effet: 'Aucun lien de paiement n’est créé.',
    essai: { titre: 'Recette : le compte d’essai de Stancer', texte: 'Les accès ci-dessous sont ceux du compte d’essai, pas ceux du compte réel. Gestion en production a ses propres accès, que vous saisissez dans Gestion en production.' },
    sections: [{ titre: 'Accès', aide: ACCES, champs: [
      { type: 'cle', id: 'stancer', libelle: 'Clé secrète', ph: 'sprod_…', aide: 'En production, une clé réelle, qui commence par « sprod_ ». En recette, Gestion n’accepte qu’une clé d’essai, qui commence par « stest_ » : aucun paiement réel n’y est possible.' },
    ] }] },
  { id: 'qonto', nom: 'Qonto', famille: 'Paiements et factures', exigeBase: true,
    role: 'Factures des séances et des achats',
    roleRecette: 'Factures des séances et des achats · bac à sable',
    presentation: 'Gestion crée dans Qonto une facture brouillon pour chaque séance encaissée et chaque achat de l’Oracle.',
    vitDans: 'Les factures des séances et des achats',
    effet: 'Aucune facture n’est créée.',
    essai: { titre: 'Recette : le bac à sable de Qonto', texte: 'Les accès ci-dessous sont ceux du bac à sable, pas ceux du compte réel : aucune facture réelle n’est créée. Gestion en production a ses propres accès, que vous saisissez dans Gestion en production.' },
    sections: [
      { titre: 'Accès', aide: ACCES, champs: [
        { type: 'cle', id: 'qonto', libelle: 'Clé', libelleRecette: 'Clé du bac à sable', ph: 'identifiant:clé-secrète', aide: 'Elle s’écrit « identifiant:clé-secrète », tels que Qonto les donne.' },
        { type: 'cle', id: 'qonto_staging', libelle: 'Jeton du bac à sable', horsProduction: true,
          aide: 'Qonto le demande en plus de la clé, pour tout appel au bac à sable. Vous le trouvez dans l’espace développeur de Qonto. Sans lui, aucune facture d’essai n’est créée.' },
      ] },
      // Un seul IBAN (Florent, 17/12/2026) : celui des virements, saisi dans Coordonnées et habillage.
      { titre: 'Compte', aide: COMPTE('Qonto'), champs: [
        { type: 'lu', libelle: 'IBAN porté par les factures', texte: 'Celui des virements, saisi dans Réglages › Coordonnées et habillage. S’il n’est pas l’un de vos comptes Qonto, ou s’il manque, la facture porte le compte principal.' },
      ] },
    ] },

  // ── Messages et agenda ──
  { id: 'google', nom: 'Google', famille: 'Messages et agenda', exigeBase: true,
    role: 'Agenda et envoi des e-mails, par votre compte Google',
    presentation: 'Gestion lit vos disponibilités dans votre agenda Google, y écrit les rendez-vous, et envoie les e-mails aux personnes depuis votre compte Google.',
    vitDans: 'L’agenda et l’envoi des e-mails',
    effet: 'L’agenda n’est ni lu ni écrit, et aucun e-mail ne part.',
    sections: [
      { titre: 'Accès', aide: 'Le client OAuth créé dans Google Cloud, puis votre compte Google, connecté une fois.', champs: [{ type: 'google_acces' }] },
      { titre: 'Agenda', aide: 'Les agendas qui vous rendent indisponible, et celui où s’écrivent les rendez-vous.', champs: [{ type: 'google_agenda' }] },
    ] },
  { id: 'brevo', nom: 'Brevo', famille: 'Messages et agenda', exigeBase: true,
    role: 'SMS, et inscription à la lettre',
    presentation: 'Brevo envoie les SMS aux personnes et tient la liste de la lettre d’information.',
    vitDans: 'Les SMS et l’inscription à la lettre',
    effet: 'Aucun SMS ne part, aucune inscription à la lettre n’est enregistrée.',
    sections: [
      { titre: 'Accès', aide: ACCES, champs: [
        { type: 'cle', id: 'brevo', libelle: 'Clé', aide: 'Dans Brevo, Paramètres › Clés API. Sans elle, aucun SMS ne part et aucune inscription à la lettre n’est enregistrée.' },
      ] },
      { titre: 'Compte', aide: COMPTE('Brevo'), champs: [
        { type: 'pratique', cle: 'newsletter_liste_brevo', unite: 'nombre', libelle: 'Identifiant de la liste de la lettre', ph: '12',
          aide: 'Le numéro de la liste où s’inscrivent les personnes qui demandent la lettre. Dans Brevo, Contacts › Listes.' },
      ] },
    ] },

  // ── Publicité ──
  { id: 'google_ads', nom: 'Google Ads', famille: 'Publicité', exigeBase: true,
    role: 'Envoi de la conversion « premier rendez-vous »',
    presentation: 'Gestion envoie à Google Ads la conversion « premier rendez-vous » quand une personne venue d’une annonce fait sa première séance.',
    vitDans: 'Les premières séances',
    effet: 'Aucune conversion n’est envoyée.',
    sections: [
      { titre: 'Accès', aide: 'Ce qui permet à Gestion d’envoyer la conversion. Une clé se saisit et ne se relit plus. Le serveur MCP a ses propres accès à Google Ads, qui ne se règlent pas ici.', champs: [
        { type: 'cle', id: 'google_ads_developer_token', libelle: 'Jeton de développeur', aide: 'Dans Google Ads, Outils › Centre API.' },
        { type: 'cle', id: 'google_ads_client_id', libelle: 'Identifiant du client OAuth', aide: 'Dans Google Cloud, Identifiants.' },
        { type: 'cle', id: 'google_ads_client_secret', libelle: 'Secret du client OAuth', aide: 'Avec l’identifiant, dans Google Cloud.' },
        { type: 'cle', id: 'google_ads_refresh_token', libelle: 'Jeton de renouvellement', aide: 'Celui du compte Google qui gère les annonces.' },
      ] },
      { titre: 'Compte', aide: 'Les références de votre compte chez Google Ads, sans tirets.', champs: [
        { type: 'reglage', nom: 'GOOGLE_ADS_CUSTOMER_ID', libelle: 'Numéro du compte', aide: 'Le compte qui reçoit la conversion.', ph: '1234567890' },
        { type: 'reglage', nom: 'GOOGLE_ADS_LOGIN_CUSTOMER_ID', libelle: 'Numéro du compte gestionnaire', aide: 'Seulement si votre accès passe par un compte gestionnaire.', ph: '1234567890', facultatif: true },
      ] },
      { titre: 'Conversion', aide: 'Ce que Gestion envoie.', champs: [
        { type: 'reglage', nom: 'GOOGLE_ADS_CONVERSION_ACTION', libelle: 'Numéro de l’action « premier rendez-vous »', aide: 'Dans Google Ads, Objectifs › Conversions.', ph: '123456789' },
        { type: 'pratique', cle: 'conversion_valeur_centimes', unite: 'euros', libelle: 'Valeur d’une conversion, en euros', ph: '130', facultatif: true,
          aide: 'Ce que vaut, pour Google Ads, une personne venue d’une annonce qui fait sa première séance.' },
      ] },
    ] },
];

/** Les détournements de la recette : une page à eux, absente en production. */
export const RECETTE: Section = {
  titre: 'Détournement des envois',
  aide: 'Tant qu’une adresse est vide, rien ne part par ce canal.',
  champs: [
    { type: 'reglage', nom: 'DETOURNEMENT_EMAIL', libelle: 'Adresse qui reçoit tous les e-mails', forme: 'email', ph: 'vous@exemple.fr',
      aide: 'En recette, aucun e-mail ne part vers une personne : chacun arrive ici.' },
    { type: 'reglage', nom: 'DETOURNEMENT_SMS', libelle: 'Numéro qui reçoit tous les SMS', forme: 'telephone', ph: '+33 6 …',
      aide: 'Au format international, qui commence par +33.' },
  ],
};

export type Environnement = { nom: 'production' | 'recette' | 'local'; clientsReliee: boolean };

/** Ce que l'écran a lu ; `pratique` et `google` restent nuls sans base des clients. */
export type Donnees = {
  env: Environnement;
  cles: ProviderKeyState[];
  reglages: ReglageTexte[];
  pratique: Record<string, number> | null;
  google: { clientPose: boolean; relie: boolean; gmail: boolean; compte: string | null } | null;
};

export type EtatService = 'en_service' | 'a_saisir' | 'pas_encore' | 'aucune_cle';

/** Un champ sert-il dans cet environnement ? Ce qui ne sert pas n'est pas rendu. */
export const champVisible = (c: Champ, env: Environnement) =>
  !(c.type === 'cle' && c.horsProduction && env.nom === 'production');

export const libelleDe = (c: Champ, env: Environnement): string =>
  c.type === 'cle' ? (env.nom !== 'production' && c.libelleRecette ? c.libelleRecette : c.libelle)
  : c.type === 'google_acces' ? 'Client OAuth et compte connecté'
  : c.type === 'google_agenda' ? 'Agendas' : c.libelle;

/** Les champs obligatoires qui manquent, par libellé. */
export const manquants = (s: Service, d: Donnees): string[] => {
  const cle = (id: string) => d.cles.find((k) => k.id === id);
  const reglage = (nom: string) => d.reglages.find((r) => r.nom === nom)?.valeur;
  const sortie: string[] = [];
  for (const sec of s.sections) for (const c of sec.champs) {
    if (!champVisible(c, d.env)) continue;
    if (c.type === 'cle' && !c.facultatif && !cle(c.id)?.configured) sortie.push(libelleDe(c, d.env));
    if (c.type === 'reglage' && !c.facultatif && !reglage(c.nom)) sortie.push(c.libelle);
    if (c.type === 'pratique' && !c.facultatif && d.pratique && !d.pratique[c.cle]) sortie.push(c.libelle);
    if (c.type === 'google_acces' && d.google) {
      if (!d.google.clientPose) sortie.push('Client OAuth');
      else if (!d.google.relie) sortie.push('Compte connecté');
      else if (!d.google.gmail) sortie.push('Droit d’envoyer les e-mails');
    }
  }
  return sortie;
};

export const etatDe = (s: Service, d: Donnees): EtatService => {
  if (s.exigeBase && !d.env.clientsReliee) return 'pas_encore';
  if (manquants(s, d).length) return 'a_saisir';
  if (s.facultatif && !s.sections.some((sec) => sec.champs.some((c) => c.type === 'cle' && d.cles.find((k) => k.id === c.id)?.configured))) return 'aucune_cle';
  return 'en_service';
};

/** Les détournements qui manquent — seulement hors production. */
export const manquentEnRecette = (d: Donnees): string[] =>
  d.env.nom === 'production' ? [] : RECETTE.champs.filter((c) => c.type === 'reglage' && !d.reglages.find((r) => r.nom === c.nom)?.valeur).map((c) => (c as { libelle: string }).libelle);

/** L'avis de la liste et la pastille de la navigation : les services à compléter. */
export const aCompleter = (d: Donnees) =>
  SERVICES.map((s) => ({ service: s, manque: manquants(s, d) }))
    .filter(({ service }) => etatDe(service, d) === 'a_saisir');
