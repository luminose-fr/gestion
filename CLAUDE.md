# gestion.luminose.fr — règles de travail

**Lire [SPEC.md](SPEC.md) avant toute implémentation. Les sections marquées NORMATIF
font foi : une divergence du code est un bug du code.**

**Lire [DESIGN.md](DESIGN.md) avant de toucher à l'interface.** Il fixe les échelles —
typo, espacements, boutons, champs, rayons, ombres, couleurs de sens, largeurs — et les
composants de `apps/manager/components/ui/` qui les portent. Une valeur hors échelle est
un bug, sauf exception écrite dans DESIGN.md ; ses commandes de fin doivent rendre zéro
ligne avant chaque push qui touche l'interface.

Travailler **par phase** (SPEC §11). Aucune phase ne laisse l'application cassée.

## Où l'on travaille (Florent, 02/12/2026)

- **Directement dans ce dossier**, `gestion.luminose.fr` (`~/Shared/Sites/gestion.luminose.fr`
  sur la VM). Pas d'autre dossier : ni worktree, ni clone, ni copie à côté.
- **On fusionne au fil dans `main`** : chaque étape terminée y entre aussitôt, après
  `npm test` et `npm run typecheck` — à chaque fusion, pas seulement avant le push.
- **Une branche annexe seulement si elle est indispensable**, et alors courte : fusionnée
  dans `main` puis supprimée aussitôt. Aucune branche qui dure, aucune branche « par phase ».
- Plusieurs sessions partagent ce dossier : on n'y change pas de branche sous les pieds d'une
  autre (`checkout`, `reset --hard`), et l'on commite ses propres fichiers, pas ceux d'à côté.

## Les règles de Florent — à suivre sans qu'il les rappelle (19/12/2026)

Elles viennent de la rétro-analyse du 19/12/2026 : ce sont les dix règles qu'il a dû répéter le
plus souvent, plus celle de la production. Les mêmes figurent dans les règles de gestion et dans
celles du site : elles valent pour les deux projets.

1. **Un seul dossier par projet.** Gestion : `~/Sites/gestion.luminose.fr` (VM :
   `~/Shared/Sites/gestion.luminose.fr`). Site : `~/Sites/luminose.fr` (VM :
   `~/Shared/Sites/luminose.fr`). Ni worktree, ni clone, ni copie à côté. Un garde-fou le refuse
   (`tools/garde-fous/` de gestion, pour les deux dépôts) : ne pas chercher à le contourner.
2. **Ce que Claude peut faire, il le fait.** Commandes sur la VM, mise en recette, essais,
   fusions, captures : Claude les lance lui-même. Il ne demande à Florent que ses secrets, ses
   yeux sur une décision, et son accord pour la production. Jamais « lance cette commande ».
3. **Fusionner, puis nettoyer, dans le même fil.** Une branche annexe est fusionnée puis
   supprimée (locale et GitHub), et rien ne reste à côté. Florent n'a pas à le demander.
4. **La recette en autonomie, la production jamais sans son accord écrit.** En recette, Claude
   fusionne, déploie et vérifie seul. En production, rien sans un accord écrit de Florent dans
   le fil, pour ce geste-là.
5. **`master` du site, c'est la production** (GitHub Pages publie `master`). On ne fusionne et
   on n'envoie rien sur `master`, sauf le jour de la bascule, avec l'accord écrit de Florent.
   Garde-fou automatique, côté Claude et côté git.
6. **Homogène partout, sans qu'il le demande.** Une correction s'applique à tous les endroits
   où le même motif existe, dans les deux projets. Une page se règle sur ses voisines
   (navigation, titres, champs, confirmations). Une heure s'écrit « 11 h 00 », une adresse
   met le code postal et la ville sur une ligne : un test refuse toute autre façon.
7. **Dire ce qui reste à faire, sans qu'on le demande.** Chaque fin de travail dit ce qui est
   fusionné, en recette, en production, et ce qui reste.
8. **Ne pas réorganiser un écran à sa place.** On ajoute ce qui est demandé dans l'écran tel
   qu'il est ; une refonte se propose, elle ne se fait pas d'office.
9. **Le paramétrage vit dans la console, sans repli.** Pas de réglage dans un fichier ET dans la
   console. Un réglage absent se voit à l'écran (« À saisir ») là où il agit, au lieu d'un
   fonctionnement silencieusement dégradé.
10. **Supprimer plutôt que garder.** Une page, une redirection, un écran ou un code qui ne sert
    plus s'enlève ; on ne le laisse pas « au cas où ».
11. **La réservation se fait en entier sur le site.** Coordonnées, créneau, questionnaire de
    santé et paiement dans le même parcours ; le lien envoyé par message est l'exception. Les
    parcours filtrent les inscriptions incomplètes.

**Avant « c'est fait » : regarder l'écran.** Tout écran modifié se capture (360, 390 et 1280 px,
clair et sombre) et Claude regarde les captures avant d'annoncer quoi que ce soit. Après chaque
mise en recette, l'essai qui suit doit passer (la page s'affiche, aucune erreur).

### Comment écrire à Florent

- **8 lignes au plus**, en quatre rubriques : **Fait** / **Non fait** / **Non vérifié** /
  **Décision attendue de toi**. Une rubrique vide s'écrit « rien ».
- On parle de **ce qu'il verra à l'écran**, en nommant le projet (gestion ou le site). Pas de
  noms de fichiers, de commandes, de branches ni de liste de tests, sauf s'il les demande.
- On ne raconte pas ce qu'on a essayé. Le détail va dans le journal,
  `~/Sites/_journal/<projet>/AAAA-MM-JJ-<sujet>.md` (hors dépôt), qu'il n'ouvre que s'il le veut.

### Ce que Claude lance seul, en recette (Florent, 19/12/2026)

Depuis le Mac, par `ssh flornet@192.168.64.4` (permission déjà accordée dans les réglages du
projet), dans `~/Shared/Sites/gestion.luminose.fr`, après `source ~/.cf-luminose` :

```
./scripts/deploy.sh --env recette            # mise en recette (tests et typecheck bloquants)
npm run essai -w workers/api -- --recette     # jeu d'essai de la recette
git push origin main                          # le Mac n'a pas d'accès à GitHub : on pousse d'ici
```

Et pour regarder l'écran avant de dire « c'est fait » (les deux projets) :

```
node tools/ecran/captures.mjs gestion /#clients /#agenda   # console locale (npm run dev:api + npm run dev)
node tools/ecran/captures.mjs site /rendez-vous.html       # site en recette
node tools/ecran/essai-apres-deploiement.mjs site https://recette.luminose.fr
```

Les captures (360, 390, 1280 px, clair et sombre) se rapatrient sur le Mac (`scp`) et se
regardent une par une. L'essai après déploiement de gestion est déjà dans
`deploy.sh --env recette` : s'il échoue, la mise en recette n'est pas finie.

Le site se met en recette depuis le même accès (voir ses propres règles). Personne ne demande à
Florent de lancer l'une de ces commandes.

## Commandes

```
npm install
npm run dev            # front Vite sur :7860
npm run dev:api        # wrangler dev sur :8787 (D1 local, migrations auto)
npm run dev:mcp        # Worker MCP sur :8788 (workers/mcp/README.md)
npm test               # vitest, tous les workspaces
npm run typecheck      # tsc --noEmit, tous les workspaces
npm run deploy         # ./scripts/deploy.sh
./scripts/deploy.sh --env recette           # la recette (SPEC §14.8)
npm run essai -w workers/api -- --local      # jeu d'essai des clients (ou --recette)
```

Aucune CI n'exécute les tests. `npm test` et `npm run typecheck` **avant chaque push**.

## Les cinq règles qui ne se négocient pas

1. **Les secrets ne quittent jamais le Worker.** Aucune clé de fournisseur (Notion,
   1min.ai, OpenAI, OpenRouter…) dans le bundle front, jamais, même en développement. Le
   front ne connaît que des identifiants de modèles et l'origine de l'API.
   Depuis la v2.1 de la SPEC, une clé peut être POSÉE depuis l'administration et stockée
   en base (§5.5) : le sens unique est la règle. Aucune route ne renvoie une clé, l'écran
   n'en affiche que les quatre derniers caractères, et l'export les exclut.

2. **`packages/editorial` n'a aucune dépendance.** Ni React, ni `fetch`, ni API Workers.
   Il compose des chaînes et il en parse. C'est ce qui le rend testable et c'est là que
   vit la valeur du produit.

3. **`FORMAT_REGISTRY` est la seule autorité sur le routage par format** — où stocker,
   où atterrir, qui a droit à la relecture à froid. Aucun `=== TargetFormat.X` ailleurs
   dans le code applicatif. Ajouter un format doit se faire en un seul endroit.

4. **Une migration SQL n'est jamais modifiée après application.** On en ajoute une
   nouvelle. Les fichiers sont numérotés `NNNN_description.sql`, dans l'ordre.

5. **Toute évolution d'un prompt exige la mise à jour de sa golden fixture.** La revue de
   la fixture *est* la revue du changement : c'est le seul endroit où l'on voit ce que le
   modèle recevra réellement. Elle exige aussi la mise à jour de
   [FLUX-EDITORIAL.md](FLUX-EDITORIAL.md), qui cite les personas mot pour mot — un test
   compare les deux, un document qui ment est pire que pas de document.

## La base des clients

Depuis la v3.0 de la SPEC, gestion porte aussi les personnes accompagnées : une seconde base,
`luminose-clients` (liaison `CLIENTS`, **facultative** — reliée en production depuis le 22/12/2026, après la
phase S4). Ses dix règles sont au [§14.2](SPEC.md) ; elles font foi. Trois gestes sont
interdits à toute session :

1. **Importer `workers/api/src/clients/` depuis un module éditorial** — IA, corpus, export,
   montage, accès du serveur MCP, `packages/{editorial,ai,corpus}`. Seul `clients/base.ts`
   lit `env.CLIENTS`. Un test suit les imports.
2. **Nommer une table sensible hors de `clients/sensible.ts`** — `questionnaires`,
   `seances_notes`, `seances_reponses`, `clients_confiance`, `clients_notes`, `seances_resumes`, dans
   `workers/*/src`, `packages/*` ou `apps/*`. Un test parcourt ces sources.
3. **Lancer le jeu d'essai ou un import ailleurs qu'en local ou en recette.** La commande
   vérifie sa cible ; ne pas la contourner, et ne jamais poser de données réelles en recette.

## Code ou console (Florent, 10/12/2026)

Un paramétrage vit à **un seul** endroit, et la règle dit lequel :

1. **Dans le code** (`wrangler.toml`) : seulement ce qui décrit l'installation — l'environnement,
   les liaisons (bases, R2, files, Workers AI, Durable Objects), les routes, le déclencheur planifié.
2. **En secret du Worker** (`wrangler secret put`) : seulement ce dont la console dépend pour
   s'ouvrir — identifiant et mot de passe, secret des sessions, `PORTES_SECRET`, jeton du serveur MCP.
3. **Tout le reste se règle dans la console** : les clés des services dans Réglages › Connexions
   (sens unique, `keys.ts`), les adresses, numéros, branches et plafonds dans Réglages › Site et
   adresses (`workers/api/src/reglages.ts`). Le code lit toujours `env.X` : `avecReglages` y pose
   la console à l'entrée de chaque invocation.

**Pas de repli** (Florent, 10/12/2026) : une variable ou un secret du même nom laissé sur le Worker
est ignoré. Une valeur absente de la console est absente ; l'écran l'annonce « À saisir », et ce
qui en dépend attend. Un nouveau paramètre s'ajoute à `REGLAGES_TEXTE` ou à `CLES_DU_WORKER`,
jamais au `wrangler.toml` — `configuration.ts` refuse toute autre variable que `ENVIRONNEMENT`.
Le Worker `porte`, sans base ni console, garde sa configuration dans son propre fichier.

## Conventions de code

- **Zod à la frontière.** Toute entrée d'API est validée avant d'atteindre la logique.
  À l'intérieur, on fait confiance aux types.
- **`snake_case` en base, `camelCase` en TypeScript.** La conversion a **un point
  d'entrée par base** : `workers/api/src/db.ts` pour l'éditoriale,
  `workers/api/src/clients/db.ts` pour celle des clients — jamais dispersée dans les
  routes, et `db.ts` ne connaît pas la base des clients.
- **Pas de N+1.** Le plan gratuit plafonne à 50 requêtes D1 par invocation. Une route
  doit pouvoir énoncer son nombre de requêtes, borné, indépendant du volume.
- **Les charges JSON restent du TEXT.** `body`, `slides`, `script_video`,
  `coach_session` ne sont ni indexés ni validés par la base : leur schéma appartient à
  `packages/editorial` et bouge avec les prompts.
- **La typographie française se pose à l'envoi** (Florent, 20/12/2026). Espace fine
  insécable avant `?`, `!`, `;` ; insécable avant `:`, dans `« … »`, entre un nombre et
  `€`, `%`, ses milliers, et dans `11 h 00`. Les textes s'écrivent avec des espaces
  ordinaires : `workers/api/src/typographie.ts` les remplace dans tout e-mail, au départ
  (`gmail.ts`). Pas dans les SMS : l'insécable n'existe pas dans leur alphabet et
  doublerait leur coût. Le site applique les mêmes règles (`_plugins/typographie.rb`).
- **Commentaires en français, sur le *pourquoi*.** Le *quoi* se lit dans le code. Un
  commentaire qui paraphrase la ligne suivante est du bruit ; un commentaire qui explique
  une contrainte non évidente vaut de l'or.
- **Un refus n'est pas une panne.** Ce que l'appelant peut corriger — une clé absente,
  un fournisseur inconnu — se lève en `Refus` (`workers/api/src/refus.ts`) : statut 4xx,
  message dans `error`, **rien dans les journaux**. Le message doit passer par `error`
  et non par `detail`, parce que c'est `error` qu'affichent `aiService` et `apiService` ;
  servi en 500 avec `error: 'Erreur interne'`, le conseil le plus utile de l'application
  (« Renseignez-la dans Réglages → Connexions ») ne s'est jamais affiché. Un `throw`
  nu reste réservé aux vraies pannes : 500, et la trace part dans les journaux — sans
  quoi l'indicateur qui devrait réveiller quelqu'un se déclenche pour tout, donc pour
  rien.
- **Pas de hook React après un retour anticipé.** Cette règle est née d'une page blanche
  en production : un `useEffect` placé après un `if (!isOpen) return null;`, invisible au
  typecheck comme au build. Tout composant à retour anticipé est monté dans
  `screens.test.tsx` **dans les deux états**.

## Avant de coder

- `git fetch && git status -sb`. Ce dépôt est un répertoire partagé entre le Mac et une
  VM ; il dérive régulièrement derrière `origin`. Une session entière a déjà été
  construite sur un HEAD en retard de dix commits.
- Vérifier dans le navigateur tout écran modifié. Le typecheck et le build ne voient pas
  les erreurs de rendu.

## La machine qui construit

**`npm install`, `npm run build` et `npm run deploy` se lancent depuis la VM Ubuntu.**
Pas depuis le Mac, pas depuis un agent, pas depuis un conteneur monté sur le dépôt.

Le répertoire de travail est partagé entre plusieurs machines et `node_modules` ne peut
servir qu'une plateforme à la fois : **le dernier `npm install` gagne**, et la machine
d'en face échoue sur les binaires natifs — `workerd` pour wrangler, `rollup` et `esbuild`
pour le build. Le SPEC §10.4 donne la parade (`npm install --no-save
@cloudflare/workerd-<plateforme>`), mais ne pas avoir à s'en servir vaut mieux.

Cette règle est née le 26/08/2026 : une session travaillant à travers un pont de fichiers
a lancé `npm install` depuis une troisième machine — ni le Mac, ni la VM — puis un
`npm run build` qui a échoué sur le vidage de `dist/`. Le diagnostic annoncé était le
mauvais : ce n'était pas un problème de permissions, c'était une machine qui n'avait rien
à faire là.

**Ce qu'un agent peut lancer sans risque**, parce que rien n'y est écrit hors du dépôt :

```
npx tsc --noEmit          # dans un workspace, ou npm run typecheck à la racine
npx vitest run            # idem
npm run contexte -w packages/corpus
```

Tout le reste — `install`, `build`, `deploy`, `wrangler` — appartient à la VM.

**L'app Mac** (SPEC §17) vit dans son propre dépôt, `~/Sites/LuminoseApp`, et se construit
sur le Mac. Elle embarque `apps/manager/dist`, qui se construit, lui, sur la VM.

## Déploiement

`./scripts/deploy.sh` : tests et typecheck bloquants, puis corpus embarqué, puis migrations
D1 distantes, puis Worker, puis front, puis serveur MCP. **Une seule commande publie toute la
production.** Ensuite **la recette suit** : si elle ne sert pas le même commit (étiquette de
version de ses Workers, commit de son front), elle est redéployée dans la foulée, pour que les
deux restent en phase (`SANS_RECETTE=1` pour s'en passer). Voir l'en-tête du script pour les
cibles partielles. La production, c'est Florent qui la lance ; un agent ne déploie que la
recette.

**Deux façons de le lancer, un seul script.**

| | |
| :--- | :--- |
| `npm run deploy` | **depuis la VM Ubuntu** (voir ci-dessus) — toute la production, puis la recette remise au même commit |
| `Corpus → État → Déployer`, dans l'application | le chemin normal pour une correction de corpus |
| Actions → « Déploiement Cloudflare » → *Run workflow* | depuis GitHub, y compris un téléphone |

Les deux derniers passent par le même workflow : l'application ne fait que le déclencher via
l'API GitHub (`workers/api/src/github.ts`), avec `GITHUB_TOKEN` en secret Cloudflare. Ce
jeton est **facultatif** — absent, tout ce qui LIT le corpus fonctionne à l'identique et
seuls les boutons d'écriture se taisent. Une fonctionnalité en plus ne doit jamais pouvoir
emporter celles d'avant, et un test le vérifie.

Le workflow (`.github/workflows/deploiement.yml`) **appelle** `deploy.sh`, il ne le
réécrit pas : deux chemins de déploiement finiraient par diverger, et c'est celui qu'on
emprunte le moins qui serait faux. Il ne se déclenche sur aucun push — décision du
27/08/2026 : l'historique porte des commits d'étape, et les publier parce qu'ils touchent
`main` transformerait chaque sauvegarde en mise en ligne.

Il accepte une **répétition** (`DRY_RUN`) : les tests tournent, les commandes s'affichent,
rien ne part. C'est le passage obligé avant de faire confiance à une nouvelle CI.
