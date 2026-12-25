# Homogénéiser l'interface — brief d'exécution

> Destinataire : l'agent de design. Ce document dit **ce qui doit devenir vrai**, pas
> comment coder chaque écran. Il s'appuie sur un relevé exhaustif des classes utilisées
> dans `apps/manager` au 22/09/2026 ; les chiffres cités sont des occurrences réelles.
>
> Révisé le 22/09/2026 après revue de la phase 1 : quatre rôles typographiques au lieu
> de six, deux tailles de bouton au lieu de trois, deux gabarits au lieu de trois, et trois
> tokens de couleur pour les sens (succès, alerte, erreur).

> **Depuis le 28/11/2026, deux échelles coexistent.** La refonte de la console
> (`docs/refonte/`, plan en `05-plan-lots.md`) pose la sienne au lot 1 : voir
> « La charte de la refonte » ci-dessous. Un écran pas encore refait reste soumis à
> l'échelle de ce document ; un écran refait n'obéit qu'à la charte. Le lot 9 retire
> l'ancienne échelle, et ce document avec elle.

## La charte de la refonte — NORMATIF pour les écrans refaits

Les valeurs vivent dans **`apps/manager/charte/jetons.css`**, copie de
`docs/refonte/tokens.css` : on ne les recopie nulle part, on les nomme. `index.css` les
expose à Tailwind sous des noms de sens :

| Rôle | Classes |
| :--- | :--- |
| Fonds | `bg-fond` (la page), `bg-surface` (carte, champ), `bg-bas` (barre, bas de liste), `bg-survole`, `bg-actif` |
| Textes | `text-texte`, `text-second`, `text-marque`, `text-sur-marque` |
| Filets | `border-bord` (séparation), `border-champ` (bord d'un champ, contrasté 3:1) |
| Sens | `sens-succes`, `sens-alerte`, `sens-erreur`, chacun avec son `-fond` teinté |
| Tailles | `text-etiquette` 12, `text-secondaire` 13, `text-courant` 15, `text-champ-tel` 16, `text-ecran` 26 (`text-ecran-tel` 23) |
| Polices | `font-charte` (Figtree), `font-titre` (Fraunces 500, titre d'écran et de contenu ouvert seulement) |
| Formes | `rounded-controle` 8, `rounded-carte` 12, `shadow-carte`, `shadow-fenetre` |

Le thème suit le système ; `data-theme="light"` ou `"dark"` sur `<html>` le force
(`poserTheme`, retenu dans le navigateur). Les polices sont **servies par la console**
(fontsource), sans appel à un tiers.

Les composants sont dans **`apps/manager/components/charte/`** : `Bouton` (plein, bordé,
souligné × petit 32, normal 40 — 44 sur l'iPhone —, tactile 44), `Champ` et `ZoneTexte`
(16 px sur l'iPhone), `Pastille` (toujours un signe et un libellé), `Carte` et
`LigneCarte`, `Onglets` (au clavier), `Repliable` (avec sa ligne de résumé), `Fenetre`
(`<dialog>` natif), `TemoinEnregistrement`, `Etiquette`, `TitreEcran`, `TitreCarte`,
`Secondaire`. La planche se voit à **`#composants`**, dans les deux thèmes.

**Où se posent les gestes d'une page** (la séance et la fiche, 25/12/2026). Un seul bouton
plein, en tête. Les autres gestes vont dans le bloc qu'ils modifient, en face de ce qu'ils
changent : `Action` (un texte de marque, 44 px au doigt, `ton="erreur"` pour ce qui annule ou
efface). Au téléphone, `MenuActions` (« ⋯ », `charte/menu.tsx`) redonne en tête tous les gestes de
la page, groupés, celui qui détruit en dernier. `Bandeau compact` tient alors sur une ligne. Une
question à deux ou trois réponses s'écrit avec `Question` (un choix, ✓ devant celui qui est
pris). Une fenêtre courte prend `feuille` : au téléphone, elle monte du bas au lieu de couvrir
l'écran. Les blocs d'une page viennent de `components/Clients/blocs.tsx` (`Bloc`) : titre à
gauche, geste à droite ; en demi-largeur au téléphone (`moitie`), le geste passe dessous.

Le cadre (lot 2) vit dans `components/charte/cadre.tsx` : la barre latérale à libellés
(Pratique, Éditorial ; repliable en icônes, le choix retenu), la barre du bas de l'iPhone
et sa feuille « Ajouter », l'écran « Plus » (`#plus`), la ligne d'état de la réception du
site, et `ListeSecondNiveau` — au-delà de quatre vues, la liste vit dans l'écran.
L'entrée active se marque
partout par `bg-actif`, `text-marque` et la graisse forte ; dans la barre du bas, son icône
prend aussi un trait plus épais (1,9 au lieu de 1,4). Posée sur l'écran d'accueil de l'iPhone
(variante `installee`, index.css), la console descend sous le trait d'accueil : la barre se pose à
24 px du bord, contre 12 dans Safari (`--barre-marge`) ; la feuille « Ajouter » et la carte
d'activité suivent. **La barre flotte** (24/12/2026) : une pastille et le « + » rond à sa droite ; la page
défile derrière, donc toute zone qui défile sous elle porte `defile-sous-barre`. L'en-tête d'un écran y est `sticky`, opaque et pleine largeur, même s'il ne
défile pas : sans cela, iOS 26 et suivants floutent le haut de la page.
`components/Layout/` a disparu avec lui. Depuis le 17/12/2026, le thème est dans le menu (un
bouton de la barre latérale, une carte « Affichage » de l'écran Plus), plus dans Réglages.

**Lot 9 : l'échelle d'avant se replie sur la charte.** Les couples de couleurs qu'elle
écrivait à la main (`text-brand-main dark:text-dark-text`, `bg-white dark:bg-dark-surface`,
`border-brand-border dark:border-dark-sec-border`…) sont remplacés partout par leurs jetons
de sens (`text-second`, `bg-surface`, `border-bord`…), et les composants de
`components/ui/` — bouton, champ, titre d'écran, contrôle segmenté — prennent les couleurs
et la police de la charte. Ces couples ne reviennent pas :

```
grep -rnE "text-brand-main dark:text-(dark-text|white)|bg-white dark:bg-dark-surface|border-brand-border dark:border-dark-sec-border|bg-brand-light dark:bg-dark-bg" apps/manager --include=*.tsx
```

Restent, écran par écran, des couleurs d'avant écrites seules (une deux-centaine) : elles
suivent le thème par les valeurs de `index.css`, et partent à mesure qu'un écran est refait. Depuis ce lot, l'échelle d'avant garde ses noms
mais prend les valeurs de la charte (`index.css`), et la variante `dark:` suit le thème
choisi : un écran pas encore refait se recolore sans être réécrit.

Un écran refait **compose ces composants** et n'écrit ni couleur, ni taille de texte, ni
rayon, ni ombre. Ces commandes, sur les fichiers qui importent la charte, rendent zéro
ligne (`App.tsx` et `index.tsx` n'importent la charte que pour aiguiller et poser le
thème : ils sortent de la liste) :

```
REFAITS=$(grep -rlE "from '(\.\./)+charte'|from '\./charte'|components/charte" apps/manager --include=*.tsx | grep -v '/charte/\|/test/\|manager/App.tsx\|manager/index.tsx')
[ -n "$REFAITS" ] && grep -hoE "#[0-9a-fA-F]{3,8}\b|rgba?\(|text-\[[0-9]+px\]|\b(brand|dark)-[a-z-]+|rounded-(sm|md|lg|xl|2xl|3xl)\b|shadow-(sm|md|lg|xl)\b|font-(sans|display)\b" $REFAITS | sort -u
```

## Le périmètre, et surtout ce qui en est exclu

**Ce qui change :** les tailles de typographie, les espacements (marges, paddings,
gouttières), les boutons, les champs de formulaire, les cartes, les rayons, les ombres,
et la largeur des zones de travail.

**Ce qui ne change pas — NORMATIF :**

- la **structure de navigation** : les espaces, la barre latérale, les sous-niveaux, les
  onglets, le routage par hash. Ils fonctionnent ; les toucher, c'est rouvrir un sujet
  réglé. **Exception, le 27/10/2026** : la refonte « le fil » (SPEC §13) a rouvert la
  navigation de Contenus et supprimé l'espace Vidéos ; le panneau de deuxième niveau
  passe à 232 px et ses entrées à 44 px, pour tous les espaces ;
- l'**identité** : polices (`Futura LT`, `Abril Display`), couleurs de marque, thème
  sombre. Les tokens de couleur existants de `apps/manager/index.css` restent tels quels ;
  seuls s'y ajoutent `--color-succes`, `--color-alerte` et `--color-erreur` (voir plus bas) ;
- le **comportement** : aucune logique, aucun appel d'API, aucun état ne bouge. Un
  changement qui modifie ce que l'application fait n'appartient pas à ce chantier ;
- les **textes**. Un libellé mal formulé se corrige ailleurs.

## Pourquoi ce chantier existe

L'interface s'est construite écran par écran, et chaque écran a réinventé ses valeurs.
Le relevé :

| | Aujourd'hui |
| :--- | :--- |
| Tailles de typo | **11**, dont 5 arbitraires en pixels (`text-[9px]`, `[10px]`, `[11px]`, `[13px]`, `[20px]` — 227 occurrences) |
| Rayons | **9**, de `rounded-sm` à `rounded-3xl` |
| Ombres | **8** (`shadow-xs`, `sm`, `md`, `lg`, `xl`, `2xl`, `brand`, `green`) |
| Couples `px-/py-` sur les boutons | **12**, soit 6 hauteurs différentes |
| Tailles d'icône dans les boutons | **3** (`w-3`, `w-3.5`, `w-4`), sans lien avec la taille du bouton |
| Largeurs maximales | **10**, de `max-w-xs` à `max-w-6xl` |
| Bordures de carte | **2 conventions concurrentes** : `border-brand-border` (202) et `border-brand-light` (24), et côté sombre `dark:border-dark-sec-border` (199) contre `dark:border-dark-sec-bg` (29) |
| Couleurs de sens | `green-*`, `emerald-*`, `amber-*` et `red-*` écrits à la main dans une trentaine de fichiers, chacun avec sa jumelle `dark:` |

Rien de tout cela ne se voit sur un écran isolé. Tout se voit en passant de l'un à
l'autre — c'est exactement ce que fait l'utilisateur, qui est seul et les connaît tous.

## Les échelles cibles — NORMATIF

Ces échelles sont **fermées** : une valeur hors liste est un bug, pas une exception. Tout
ce qui existe aujourd'hui doit s'y ramener, vers la valeur la plus proche.

### Typographie — quatre rôles, pas onze tailles

| Rôle | Classe | Emploi |
| :--- | :--- | :--- |
| Étiquette | `text-micro` (11 px) | sur-titres en capitales, pastilles, mentions |
| Secondaire | `text-xs` (12 px) | texte d'accompagnement, métadonnées, aides |
| Courant | `text-sm` (14 px) | **le corps de l'application** — listes, champs, boutons, contenus longs |
| Titre | `text-lg` (18 px) | en-tête d'une carte ou d'un écran, vides, accueil |

`text-micro` est à déclarer dans `@theme` (`--text-micro: 0.6875rem`), avec sa hauteur de
ligne. Le 9, le 10 et le 11 deviennent `text-micro` ; le 13 et `text-base` deviennent
`text-sm` ; le 20, `text-xl`, `text-2xl` et `text-3xl` deviennent `text-lg`.

**Deux sur-titres, départagés par l'endroit où ils sont.** Tous deux en
`text-micro font-bold uppercase tracking-wider`, tous deux par `Etiquette` :

| Forme | Couleur | Emploi |
| :--- | :--- | :--- |
| `entete` | `text-brand-main dark:text-dark-text` | nomme **la carte ou l'encadré où il se trouve** : bandeau d'en-tête (« Script », « Copie »), première ligne d'un encadré (« Lecteur froid », « Le piège ») |
| `surtitre` | `text-brand-main dark:text-dark-text` | nomme **ce qui suit** : un champ, une colonne de tableau, un groupe de cartes, une métadonnée |

`entete` tient lieu de titre et reste plein : un `/50` sur le fond `brand-light` d'un
bandeau ne se lit plus. `surtitre` se distingue du contenu par sa taille. Un sens (`ton`) remplace
la couleur du rôle. Un en-tête de tableau prend `CLASSES_SURTITRE`, puisqu'un `<th>` ne
peut pas devenir une `Etiquette`. Un sur-titre ne s'écrit jamais en `text-xs`.

**Le titre** (`text-lg`) est `font-bold`, par `TitreSection` pour l'en-tête d'une carte
ou d'un écran, par `CLASSES_TITRE` là où la ligne titre–actions n'a pas de sens (vide,
fenêtre, titre précédé d'une icône, titre éditable).

Le titre éditorial en `font-display` (Abril Display) relève de l'identité et n'est pas
concerné.

Les graisses se limitent à trois : `font-normal`, `font-semibold`, `font-bold`.
`font-medium` disparaît au profit de `font-semibold`.

### Espacement — des multiples de 4

Valeurs autorisées : `0.5` (2 px, pastilles uniquement), `1`, `1.5`, `2`, `3`, `4`, `5`,
`6`, `8`. `2.5` n'existe que dans le padding horizontal du petit bouton. Tout le reste
disparaît.

- **Gouttière d'écran**, une seule : `px-4 md:px-6 py-5`. Les deux conventions actuelles
  (`px-4 md:px-6` et `p-4 md:p-6`) fusionnent dans celle-là.
- **Carte** : `p-4` en liste dense, `p-5` pour une carte de contenu, `p-6` pour une carte
  seule au centre d'un écran. Pas de `p-3.5`, pas de `p-8`.
- **Entre deux cartes** : `space-y-4`. **Dans une carte** : `space-y-3`.
- **Entre une étiquette et son champ** : `mb-1`. Entre deux groupes de champs : `mb-3`.

### Boutons — deux tailles, trois intentions

| | Classes | Hauteur | Icône |
| :--- | :--- | :--- | :--- |
| Petit | `px-2.5 py-1.5 text-xs font-semibold rounded-lg` | 30 px | 14 px (`size-3.5`) |
| Normal | `px-3 py-2 text-sm font-semibold rounded-lg` | 38 px | 16 px (`size-4`) |

| Grand | `h-10 px-4 text-sm font-semibold rounded-lg` | 40 px | 16 px (`size-4`) |

L'ancien « grand » (`px-4 py-2.5`, `px-8 py-3`…) est devenu **normal** en septembre.
Le **grand** d'aujourd'hui est arrivé avec la refonte « le fil » (SPEC §13, 27/10/2026) :
40 px, la cible des listes et du cadre d'un contenu, à côté d'un champ de 44 px. Sa
hauteur est posée (`h-10`) plutôt que déduite d'un padding : à 14 px de texte, il
faudrait `py` de 9 px, hors de l'échelle. `taille="grand"` sur `Bouton`. La taille d'icône est
imposée par le bouton : une icône ne porte plus sa propre taille quand elle est dans un
bouton.

| Intention | Classes |
| :--- | :--- |
| Principale | `border border-transparent bg-brand-main text-white hover:bg-brand-hover dark:bg-white dark:text-brand-main` |
| Secondaire | `border border-brand-border dark:border-dark-sec-border text-brand-main dark:text-dark-text hover:border-brand-main/40` |
| Discrète | `border border-transparent text-brand-main/70 dark:text-dark-text/70 underline hover:no-underline` |

Chaque intention porte une bordure, transparente quand elle ne se voit pas : sans elle,
la principale mesure 2 px de moins que la secondaire et que le champ voisin.

Tous portent `disabled:opacity-40` et `transition-colors`. Un bouton n'a **jamais**
d'ombre, sauf l'action principale d'un écran, qui peut porter `shadow-xs`.

`rounded-full` est réservé aux **pastilles et compteurs** — jamais à un bouton.

**Boutons qui portent un sens.** Un bouton vert (« Valider », « Publiable »), orange
(« Trop lisse », « Régénérer ») ou rouge (« Supprimer », « À revoir ») garde son sens
mais passe par les tokens : `ton="succes"`, `"alerte"` ou `"erreur"` sur le composant
`Bouton`. En plein (intention principale), le texte est blanc en clair et `dark-bg` en
sombre, parce que les tokens s'éclaircissent en sombre et qu'un texte blanc n'y serait
plus lisible.

### Champs

`w-full px-3 py-2 rounded-lg text-sm bg-brand-light dark:bg-dark-bg border
border-brand-border dark:border-dark-sec-border focus:border-brand-main
dark:focus:border-white` — 38 px, la hauteur du bouton normal. `py-2.5` disparaît.

`taille="grand"` sur `Champ` : 44 px (`h-11`), le champ des listes et du composeur, à
côté du bouton grand (SPEC §13).

### Les composants de la refonte « le fil » (SPEC §13)

Dans `components/ui/`, comme le reste du socle :

| Composant | Ce qu'il porte |
| :--- | :--- |
| `ControleSegmente` | quelques choix exclusifs dans un cadre de 40 px : filtres, Liste · Calendrier, 9:16 · 4:5 |
| `Menu` | le menu flottant (« + Nouveau », « ⋯ », le sélecteur d'étape) : entrées de 44 px, `shadow-lg`, Échap et clic dehors |
| `BarreProgression` | l'avancement d'un contenu, un segment par étape de son fil (6 px, ou 5 px en fin) |
| `TitreEcran` | le titre d'écran (22/28) et celui d'un contenu ouvert (20/26), en Abril Display — de l'identité, hors de l'échelle typographique |

**Le haut d'un écran (17/12/2026, SPEC §13, « Le haut d'un écran »).** Un écran ne pose pas son
titre à la main : il écrit `<Bandeau>` (`components/charte/bandeau.tsx`) en tête de sa zone de
travail. Le fil d'Ariane part dans la barre fine de la coque (48 px) ; le titre (`TitreEcran` de la
charte, jamais `truncate`), la ligne d'infos (`sousTitre`, 13 px, texte second), les actions à
droite et les onglets (`OngletsBarre`, 44 px, sur leur rangée) restent dans le contenu. Sur
l'iPhone, les actions passent en pleine largeur sous les onglets.

### Rayons, ombres, bordures

- Rayons : `rounded-md` (élément dans un champ), `rounded-lg` (bouton, champ, ligne),
  `rounded-xl` (carte), `rounded-full` (pastille). `sm`, `2xl`, `3xl` disparaissent.
- Ombres : `shadow-xs` (carte posée), `shadow-lg` (modale, menu flottant). Rien d'autre.
  `shadow-brand` ne survit que sur l'action principale de l'écran d'accueil.
- Bordures : **une seule convention**, la majoritaire —
  `border border-brand-border dark:border-dark-sec-border`. `border-brand-light` et
  `dark:border-dark-sec-bg` en bordure disparaissent.
- Surfaces : `bg-white dark:bg-dark-surface` pour une carte. Les quatorze exceptions
  (`dark:bg-dark-bg`, `dark:bg-violet-*`, `purple-*`, `emerald-*`, `pink-*`) rentrent dans
  le rang, sauf celles qui portent un **sens** (succès, alerte), qui passent par les tokens
  ci-dessous.

### Couleurs de sens — trois tokens

| Token | Clair | Sombre |
| :--- | :--- | :--- |
| `--color-succes` | `#047857` | `#6ee7b7` |
| `--color-alerte` | `#b45309` | `#fcd34d` |
| `--color-erreur` | `#b91c1c` | `#fca5a5` |

Déclarés dans `@theme`, leur valeur sombre posée dans un
`@media (prefers-color-scheme: dark)` sur `:root`. Un écran écrit donc `text-succes` et
**jamais** `dark:text-…` pour un sens. Les surfaces s'en déduisent par opacité :
`bg-succes/10` (fond), `border-succes/30` (bordure), `text-succes` (texte). Chaque
valeur passe 4.5:1 sur les fonds de son thème.

`green-*`, `emerald-*`, `amber-*`, `red-*` et `rose-*` disparaissent.

**Deux surfaces, validées par Florent le 27/10/2026** (SPEC §13) : `--color-fil`
(`#f1ebf8`, entre `brand-light` et `brand-border`), le fond du fil d'un contenu, qui
distingue la conversation de la matière posée à côté ; `--color-survol` (`#fcfaff`), le
survol d'une ligne de liste. En sombre, `dark:bg-dark-bg` et `dark:bg-dark-sec-bg`. La
scène sombre du studio reprend `dark-bg` dans les deux thèmes.

Les pastilles (`Etiquette forme="pastille"`) sont en `text-micro font-semibold`, sans
capitales : les capitales espacées sont réservées au sur-titre.

### Largeurs de zone de travail — deux gabarits

| Gabarit | Largeur | Pour |
| :--- | :--- | :--- |
| Liste | `max-w-6xl` | tableaux, grilles, calendrier, éditeur de contenu |
| Travail | `max-w-3xl` | formulaires, réglages, confirmations, aperçu à une colonne |

L'éditeur de contenu est en « liste » : ses onglets Copie et Slides affichent deux
colonnes côte à côte, et à 768 px la colonne de droite passerait sous sa largeur
minimale.

Toujours avec `mx-auto`. `max-w-xs`, `sm`, `md`, `lg`, `2xl`, `4xl`, `5xl`, `64`
disparaissent.

## Comment procéder

1. **Déclarer avant de migrer.** `text-micro` et les trois tokens de sens dans
   `@theme`, et un module `apps/manager/components/ui/` qui expose `Bouton`, `Carte`,
   `Champ`, `Etiquette`, `TitreSection` et les gabarits. Ces composants portent les
   classes ci-dessus **en un seul endroit** : c'est ce qui empêchera la dérive de
   recommencer. Aujourd'hui, une centaine de `<button>` répètent chacun leur style à la
   main.
2. **Migrer écran par écran, un commit par écran.** Ordre suggéré, du plus vu au moins
   vu : Contenus (listes et éditeur), Corpus, Réglages, Clients, Vidéos, Psychédéliques.
3. **Ne pas réécrire ce qui n'est pas visé.** Un composant dont seules les classes
   changent ne change pas de structure JSX, sauf si le composant partagé l'exige.

## Les contraintes du dépôt — NORMATIF

- **Tailwind v4.** Les tokens vivent dans `@theme`, dans `apps/manager/index.css`. Pas de
  `tailwind.config.js`.
- **Le thème sombre suit le système** (`@custom-variant dark (@media
  (prefers-color-scheme: dark))`). Toute classe claire doit avoir sa jumelle `dark:`, et
  les deux se vérifient — sauf les tokens de sens, qui changent de valeur d'eux-mêmes.
- **`npm test` et `npm run typecheck` avant chaque push.** `screens.test.tsx` monte tous
  les écrans : un composant à retour anticipé s'y monte **dans les deux états**.
- **Vérifier dans le navigateur tout écran modifié.** Le typecheck et le build ne voient
  pas un rendu.
- **`npm install`, `npm run build` et `npm run deploy` se lancent depuis la VM Ubuntu**,
  jamais depuis un agent (voir `CLAUDE.md`).
- **Commentaires en français, sur le pourquoi.** Un commentaire qui paraphrase la ligne
  suivante est du bruit.
- Une branche par phase. Aucune phase ne laisse l'application cassée.

## Les exceptions établies — NORMATIF

Une exception n'est légitime que si elle est **écrite ici**. Celles-ci ont été arbitrées
pendant le chantier (septembre 2026) ; toute autre valeur hors échelle est un bug.

| Où | Ce qui reste | Pourquoi |
| :--- | :--- | :--- |
| `components/Layout/` (barre latérale, sous-onglets mobiles) | ses tailles et graisses propres | la navigation est hors périmètre depuis le départ |
| `components/ui/` | les anciennes valeurs, **dans les commentaires** | c'est là qu'on explique ce que le socle remplace |
| fenêtres modales (`CommonModals`, `AnalysisModal`, `ConfirmSuppressionSerie`, la fenêtre IA de `SubtitleConverter`, `Clients/PoserRendezVous`, `Clients/FenetreProfessionnel`), `LoginPage`, `Feedback` | `max-w-sm`, `max-w-md`, `max-w-lg`, `max-w-64` | la taille d'une fenêtre ou d'une notification n'est pas une zone de travail |
| `ContentEditor/renderers/` (`BodyRenderer`, `ScriptVideoRenderer`, `shared.tsx`) | liserés et couleurs de blocs, profondeurs, « Illustrée » | un codage de lecture, ni un sens ni une couleur d'outil |
| `PsychedelicsCalculator` | la couleur de chaque substance et ses encadrés | de l'identification |
| `PsychedelicsCalculator`, les doses | `text-3xl` pour la dose, `text-base` pour son unité | la dose est l'information que l'écran existe pour donner : ramenée à `text-lg`, elle ne se lisait plus d'un coup d'œil (arbitré le 23/09/2026) |
| `RichTextarea` | `text-base`, `text-xl`, `text-2xl` des titres rendus, et les `gray-*` des citations et du texte indicatif | c'est le contenu mis en forme, pas l'interface |
| surlignage de la recherche (`getHighlightedText`, `SocialGridView`) | `bg-yellow-*` et `text-gray-900` | le marqueur de ce qu'on cherche : ni un sens, ni une couleur d'outil (arbitré en phase 2, écrit à l'audit) |
| `LoginPage`, champ du mot de passe | `pr-11` | la place du bouton qui affiche le mot de passe (`right-3`, 28 px) : à `pr-8`, le texte passerait dessous |
| `LoginPage`, logo | `shadow-brand-main/30` et le dégradé | l'identité : c'est le logo, pas un bouton |
| `components/Video/SceneLuminose.tsx` et `ReelComposition.tsx` (le cadre du Reel expliqué) | pixels du cadre 1080 × 1920 en styles en ligne, palette de `voix/direction-artistique.md`, capitales, ombres portées | c'est l'image de la vidéo publiée, réduite à l'affichage : ses échelles sont celles du cadre vertical, pas celles de l'interface (SPEC §12, 02/10/2026). Le reste du dossier — le panneau de montage — est de l'interface, et suit les échelles |
| `ContentEditor/renderers/` | sur-titres et pastilles en capitales écrits à la main **dans l'aperçu des slides** | l'aperçu reproduit le visuel publié, pas l'interface (arbitré le 23/09/2026). Les en-têtes d'interface, eux, passent par `Etiquette` — dans `SlidesRenderer`, « Ajuster… » et l'en-tête du prompt d'image y sont passés le 23/09/2026 |

### Les exceptions de la refonte « le fil » (27/10/2026, SPEC §13)

| Où | Ce qui reste | Pourquoi |
| :--- | :--- | :--- |
| `components/Contenu/` (sélecteur d'étape, panneau Série) et `components/Layout/` | `rounded-[10px]` | le rayon que la passation donne au sélecteur et aux entrées de panneau, entre le bouton (8) et la carte (12) |
| `components/Contenu/Fil.tsx` | `rounded-[4px_14px_14px_14px]` et son miroir | la bulle d'un message : le coin pointé dit qui parle, à gauche l'IA, à droite Florent |
| `components/ui/TitreEcran.tsx` | `text-[22px]`, `text-[20px]` | le titre en Abril Display relève de l'identité, pas de l'échelle (voir plus haut) |
| `components/ui/BarreProgression.tsx` | `gap-[3px]`, `h-[5px]` | des segments, pas un espacement : 4 px les séparerait en blocs, 2 les fondrait |

### Les exceptions de la barre du bas (24/12/2026, choix de Florent)

| Où | Ce qui reste | Pourquoi |
| :--- | :--- | :--- |
| `components/charte/cadre.tsx`, `BarreDuBas` | `rounded-full` sur la barre, ses entrées et le « + », `size-[62px]`, `p-[5px]`, l'ombre `shadow-menu` | elle flotte sur la page, comme dans les apps iPhone récentes : l'ombre l'en détache, et le « + » a la hauteur de la pastille |

### Les exceptions du lot 06 (28/11/2026, docs/refonte/06-volumes-et-saisies.md)

| Où | Ce qui reste | Pourquoi |
| :--- | :--- | :--- |
| `components/charte/tags.tsx`, le tag | `h-[22px]`, `rounded-[5px]` | le tag de la maquette (`.tag`) : une étiquette de valeur, plus basse qu'une pastille, et carrée pour ne pas s'y confondre |
| `components/charte/tags.tsx`, le menu | `rounded-[10px]`, `rounded-[6px]`, `min-h-[34px]`, `max-h-[330px]`, l'ombre `shadow-menu` | le menu déroulant de la maquette (`.menu`, `.o`) : entre le bouton et la carte, comme le sélecteur d'étape |
| `components/Clients/FichesView.tsx` | `min-h-[52px]` d'une ligne, `pl-[42px]` et `top-[15px]` de la loupe | la ligne de Récents (52 px, comme sur l'iPhone) et la recherche de 48 px de la maquette `Clients` |
| `components/charte/index.tsx` | `CLASSES_LIBELLE`, `CLASSES_TITRE_ZONE`, `CLASSES_CHIFFRE`, `GRAISSE_MOYENNE` en 500 | la charte de la refonte pose le libellé d'un champ et les titres en 500 (`Champ` le fait déjà) ; hors de la charte, on emploie ces classes nommées, on ne réécrit pas `font-medium` |

### Les exceptions du lot 07 (01/12/2026, docs/refonte/07-messages-par-type.md)

| Où | Ce qui reste | Pourquoi |
| :--- | :--- | :--- |
| `components/Settings/MessagesReglages.tsx`, le tableau | `min-w-[860px]` et `min-w-[640px]`, colonnes `w-[76px]` et `w-[110px]` | une colonne par type de rendez-vous (sept) ou de stage : la maquette `ReglagesMessages` les fixe, et la carte défile de côté plutôt que d'écraser les libellés |
| `components/Settings/MessagesReglages.tsx`, la mise en page | pastilles de couleur `size-[30px]` | les couleurs d'accent de l'e-mail (maquette `ReglagesMiseEnPage`) : une couleur d'e-mail, pas une couleur d'interface |
| `components/Settings/EditeurATags.tsx` | le tag du champ `rounded-[5px]`, `leading-[20px]` ; le texte `leading-[1.65]` | le tag de la charte (`.tag`, lot 06) posé dans une ligne de texte, et l'interligne de l'éditeur de la maquette `ReglagesMessage` |

### Les exceptions de la vue Flux (15/12/2026, docs/refonte/09-vue-flux.md)

| Où | Ce qui reste | Pourquoi |
| :--- | :--- | :--- |
| `components/Settings/FluxReglages.tsx`, le module | cercle `size-[30px]` et `md:size-[34px]`, liseré `border-[1.5px]`, colonne `w-[88px]` | le module de la maquette `Flux` (34 px sur le Mac, 30 sur l'iPhone `TelFlux`) : un pictogramme cerclé, pas un bouton ; le liseré de 1,5 px distingue le pointillé « coupé » du trait plein sans épaissir la frise ; 88 px tiennent « Questionnaire » sous le cercle |
| `components/Settings/FluxReglages.tsx`, la frise | carte du déclencheur `@3xl:w-[208px]`, signalements `@3xl:pl-[220px]`, connecteurs `mt-[18px]` | la colonne des déclencheurs de la maquette (208 px), le pied des signalements aligné sous les modules qui les produisent (208 + l'espacement), et le trait d'union posé à mi-hauteur du cercle |
| `components/Settings/FluxReglages.tsx`, le panneau | `w-[340px]`, `max-h-[calc(100vh-2rem)]` | le panneau de détail de la maquette, collant, qui défile seul plutôt que de pousser la frise ; depuis le 17/12/2026, le Flux vit dans le cadre de Réglages (liste des sections à gauche, titre commun), et la frise comme le panneau se règlent sur la place de la vue (`@container`, `@3xl`), plus sur la fenêtre |
| `components/Settings/FluxReglages.tsx`, le texte | `underline-offset-[3px]` des liens | le soulignement des liens de l'avis, décollé pour ne pas toucher les accents |

### Les exceptions de l'environnement et de l'activité (17/12/2026, SPEC §14.8 et §3.5.1)

| Où | Ce qui reste | Pourquoi |
| :--- | :--- | :--- |
| `components/BandeauEnvironnement.tsx`, le liseré | `h-[3px]`, `z-80` | un liseré, pas un espacement : 4 px se liraient comme une barre, 2 se perdraient au bord de l'écran ; au-dessus des fenêtres (z-50 à z-70), parce qu'il ne doit jamais s'effacer |
| `components/charte/environnement.tsx`, la pastille | capitales | le nom de l'environnement se lit d'un coup d'œil, comme un sur-titre ; la pastille de la charte (sans capitales) dit un état, celle-ci dit un lieu |
| `components/Feedback.tsx`, la carte d'activité | `md:w-[340px]`, `bottom-[calc(69px+max(8px,env(safe-area-inset-bottom)))]` | la carte flottante de la maquette « Activité A » ; sur l'iPhone, posée 12 px au-dessus de la barre du bas, dont la hauteur dépend de la zone sûre |

### Les exceptions du rangement de Réglages (17/12/2026, SPEC §14.6.14)

| Où | Ce qui reste | Pourquoi |
| :--- | :--- | :--- |
| `components/Settings/SettingsSpace.tsx`, les onglets d'une rubrique | cinq onglets dans Système et services, en recette | la règle des quatre vues tient en production (Recette n'y existe pas) ; en recette, un cinquième onglet vaut mieux qu'une rubrique de plus pour une page que Florent seul ouvre. Sur l'iPhone, la rangée défile (`overflow-x-auto`, `w-max min-w-full`) plutôt que de passer à la ligne |

## Comment on saura que c'est fini

Ces commandes, lancées à la racine, doivent rendre **zéro ligne**. Depuis le 19/12/2026, elles sont
aussi un test, `apps/manager/test/design-fin.test.ts`, qui tourne avec `npm test` : une exclusion
se change ici ET dans ce test. Un écran refait (lot 3 et suivants)
en sort par son dossier, au moment où il entre dans les commandes de la charte, plus haut. Les exclusions
correspondent exactement au tableau ci-dessus — en ajouter une sans l'y écrire, c'est
tricher avec le garde-fou.

```
OPTS='-rhoE --include=*.tsx --exclude-dir=ui --exclude-dir=charte --exclude-dir=Aujourdhui --exclude-dir=test'
MODALES='--exclude=CommonModals.tsx --exclude=AnalysisModal.tsx --exclude=ConfirmSuppressionSerie.tsx --exclude=SubtitleConverter.tsx --exclude=PoserRendezVous.tsx --exclude=FenetreProfessionnel.tsx --exclude=LoginPage.tsx --exclude=Feedback.tsx'
LECTURE='--exclude-dir=renderers --exclude=PsychedelicsCalculator.tsx'

grep $OPTS "text-\[[0-9]+px\]" apps/manager | sort -u
grep $OPTS --exclude=RichTextarea.tsx --exclude=PsychedelicsCalculator.tsx "\btext-(base|xl|2xl|3xl)\b" apps/manager | sort -u
grep $OPTS "rounded-(sm|2xl|3xl)" apps/manager | sort -u
grep $OPTS $MODALES "max-w-(xs|sm|md|lg|2xl|4xl|5xl|64)\b" apps/manager | sort -u
grep $OPTS "border-brand-light|dark:border-dark-sec-bg" apps/manager | sort -u
grep $OPTS $LECTURE "\b(green|emerald|amber|red|rose)-[0-9]+" apps/manager | sort -u
grep $OPTS "font-medium" apps/manager | sort -u
grep $OPTS --exclude-dir=renderers --exclude=SceneLuminose.tsx --exclude=ReelComposition.tsx "(^|[^:a-z-])uppercase\b" apps/manager | sort -u
```

La dernière attrape un sur-titre écrit à la main : les capitales n'existent que dans
`components/ui/`. Elle cherche `uppercase` et non le couple `text-micro` + `uppercase`,
parce qu'une partie des sur-titres dérivés étaient en `text-xs`. `first-letter:uppercase`
(une majuscule initiale, pas un sur-titre) n'est pas pris.

Et celles-ci doivent rendre une liste **courte et fermée** (fermée par le même test : une valeur
nouvelle y est refusée tant qu'elle n'est pas ajoutée à sa liste) :

```
grep -rhoE "\bpx-[0-9.]+ py-[0-9.]+" apps/manager --include=*.tsx | sort | uniq -c | sort -rn
grep -rhoE "shadow-[a-z0-9]+" apps/manager --include=*.tsx | sort | uniq -c
```

Le vrai critère, lui, ne se mesure pas au `grep` : **passer d'un espace à l'autre ne doit
plus se voir**. Même hauteur de bouton, même gouttière, même largeur utile, même taille de
texte pour le même rôle. C'est le test à faire dans le navigateur, avant de dire que c'est
terminé.

### Correction de lisibilité (31/10/2026)

Les textes secondaires et sur-titres emploient désormais les couleurs de marque
sans transparence : `brand-main` passe 4,5:1 sur blanc, `brand-light` et `fil` ;
`dark-text` passe sur les deux fonds sombres. La hiérarchie repose sur la taille
et la graisse, plutôt que sur une baisse de contraste. Les contrôles désactivés
conservent leur opacité. Le zoom utilisateur, le focus visible et la réduction
des animations suivent les préférences du navigateur.

### Micro-interactions (31/10/2026)

Les composants partagés portent le mouvement dans `index.css` : `ui-action` pour
l’appui (1 px, échelle 0,985, 120 ms), `ui-list-action` pour une ligne (2 px),
`ui-popover` et `ui-stage` pour une apparition de 4 px (160 à 180 ms),
`ui-dialog` pour la confirmation (180 ms), `ui-feedback` pour la coche de succès
(220 ms). Dans l'Agenda, la page suit le doigt et finit sa course en
220 ms (`Glissiere`, 25/12/2026). Ce sont les seules exceptions de mouvement ; aucune ombre ni couleur
additionnelle. Les animations ne retardent pas l’action et ne rejouent pas à
chaque frappe. `prefers-reduced-motion` retire les animations et le déplacement
d’appui ; le changement de couleur, la coche et le texte restent visibles.

« Annuler le marquage » reste proposé tant que le contenu ouvert vient d’être
marqué publié : pas de délai qui ferait disparaître l’action avant de l’avoir lue.
Il rétablit le statut et la date précédents via l’enregistrement existant.
