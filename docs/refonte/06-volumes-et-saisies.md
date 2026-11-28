# 06 — Volumes réels et saisies (28 novembre, soir)

Ce lot fait suite à l’import de données réalistes (500+ fiches clients, 200+ professionnels). Les maquettes de référence sont sur le canevas :

- page « 2 · Priorité 1 · Mac » : `Clients`, `ClientsToutes`, `Fiche`, `FicheEditionOrigine`, `FicheEditionCreer` et `FicheEditionPro` ;
- page « 3 · iPhone » : `TelClients` ;
- page « 6 · Priorité 3 » : `Professionnels` et `Professionnel`.

Les sources sont dans `sources/`, le CSS dans `console-reference.css`.

Les composants nouveaux sont décrits en §1. Les écrans viennent ensuite.

---

## 1. Composants nouveaux (à créer une fois, réutilisés partout)

### 1.1 Tag
Le tag est une étiquette de valeur, au sens de Notion. Ce n’est pas une pastille d’état : les pastilles `.p` gardent leur rôle (signe + mot).
- Classe `.tag`. Hauteur 22 px, rayon 5 px, fond `--doux`, texte `--texte`, 12 px, graisse 500.
- Une seule couleur. Pas de palette multicolore : cela évite d’ajouter du bruit, et la couleur reste réservée aux états.
- Dans un champ modifiable, le tag porte un « × » (`button`, `aria-label="Retirer …"`).
- Dans un tableau, on affiche au plus 2 tags, puis un tag `+n`. Au survol de `+n`, une infobulle donne la liste complète.

### 1.2 Champ à tags, avec sélection ou création (`.multi` + `.menu`)
C’est le comportement Notion : choisir une valeur déjà utilisée, ou en créer une.
- Le conteneur `.multi` a l’apparence d’un champ. Il contient les tags choisis et un `input` libre. Avec le menu ouvert, il prend la classe `.ouv` (bordure et contour `--marque`).
- Le menu `.menu` est en position absolue sous le champ et suit le motif ARIA combobox + listbox :
  - `input` : `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-autocomplete="list"` ;
  - `.menu` : `role="listbox"` ;
  - lignes `.o` : `role="option"`, avec `aria-selected` pour l’option active au clavier.
- Contenu du menu :
  1. une ligne d’aide `.t` ;
  2. les valeurs existantes, triées par fréquence d’usage décroissante, chacune avec son nombre d’usages à droite ;
  3. si la saisie ne correspond exactement à aucune valeur : la ligne « Créer [tag saisie] » (`.o.cr`), toujours en dernier.
- Recherche sans tenir compte des accents ni de la casse : « re » trouve « Rencontre » et « Présentation ».
- Clavier :
  - ↑ et ↓ déplacent l’option active ; Entrée la choisit ;
  - Échap ferme le menu ;
  - Retour arrière dans un input vide retire le dernier tag.
- Champ à une seule valeur (Origine) : choisir une valeur remplace la précédente et ferme le menu.
- Champ à valeurs multiples (Catégories, Courriers) : le menu reste ouvert après un choix.
- La création ne demande pas de confirmation. Les valeurs se gèrent (renommer, fusionner, supprimer) dans Réglages › Listes, à ajouter plus tard. Ce n’est pas bloquant.

### 1.3 Combobox de recherche d’une entité (professionnel, fiche client)
C’est le même composant que le §1.2, mais la source est une table et non une liste de valeurs.
- Une loupe est affichée à gauche. Le placeholder donne le volume : « Chercher parmi les 214 professionnels ».
- Résultats :
  - au plus 6 ;
  - chaque résultat sur 2 lignes : nom en gras, puis catégorie · ville ;
  - à droite, le nombre de personnes adressées ;
  - recherche sur le nom, la ville et la catégorie, à partir de 2 caractères, avec un délai de 150 ms entre la frappe et la requête.
- En-tête du menu : « 3 sur 214 · nom, ville ou catégorie ».
- Dernière ligne, après un séparateur : « Nouveau professionnel « saisie » ». Elle ouvre la fenêtre Professionnel avec le nom déjà rempli. À l’enregistrement, la fenêtre se ferme et le nouveau professionnel est sélectionné dans le champ d’origine.
- Une fois choisi, le professionnel s’affiche en tag avec « × ». En lecture, c’est un lien vers sa fenêtre.

---

## 2. Clients : deux vues au lieu d’une liste

Constat : une liste alphabétique de 512 fiches ne sert à rien. On garde la recherche, et on ne montre par défaut que les personnes pour qui il se passe quelque chose.

### 2.1 Barre du haut
Titre, puis deux onglets dans la barre (`.ong`) : **Récents** et **Toutes les fiches 512**, puis le bouton « Nouvelle fiche ». L’onglet choisi est mémorisé.

### 2.2 Vue Récents (`Clients`)
- Recherche :
  - grande taille, 48 px ;
  - focus à l’arrivée sur la page ;
  - raccourci « / » ;
  - placeholder « Nom, e-mail ou téléphone, parmi les 512 fiches » ;
  - pendant la frappe, les sections sont remplacées par les résultats : même ligne, tri par pertinence, au plus 20 résultats, puis le lien « Voir les N résultats dans Toutes les fiches ».
- Quatre sections en grille de 2 colonnes. Chacune affiche 6 lignes au plus et un lien « Les N » vers Toutes les fiches, filtré en conséquence :

| Section | Règle | Tri | Colonne de droite |
|---|---|---|---|
| À venir | rendez-vous dans les 14 jours | date croissante | date + heure |
| Nouvelles personnes | fiche créée depuis moins de 30 jours | création décroissante | « fiche le … » ; sous le nom, la provenance |
| Vues récemment | séance réalisée dans les 30 derniers jours | date décroissante | date |
| Sans suite prévue | dernière séance il y a 3 à 10 semaines et aucun rendez-vous à venir | ancienneté croissante | « il y a N sem. » |

- Une personne peut apparaître dans deux sections (par exemple « Nouvelles » et « À venir »). C’est voulu.
- Pastilles :
  - « Première fois » sur une rencontre ou une première séance ;
  - « ! À reprogrammer » quand une personne vue récemment n’a rien de prévu et que sa dernière séance date de plus de 21 jours.
- Les seuils (14 j, 30 j, 3 à 10 sem.) sont des constantes à regrouper à un seul endroit. Ils iront plus tard dans Réglages.

### 2.3 Vue Toutes les fiches (`ClientsToutes`)
- Barre de filtres :
  - un champ texte ;
  - des boutons-filtres (`.b.o`, `aria-haspopup="menu"`) : Statut, Ville, Provenance, Fiche créée ;
  - un filtre actif passe en plein (`aria-pressed="true"`), affiche sa valeur et un « × » ;
  - « Tout effacer » ;
  - à droite, le compte : « 48 fiches sur 512 ».
- Statut :
  - en cours : séance dans les 60 derniers jours, ou rendez-vous à venir ;
  - en pause ;
  - jamais venue (fiche sans séance réalisée).
- Tableau :
  - colonnes Nom, Ville, Provenance, Séances, Dernière séance, Prochaine ;
  - tri au clic sur l’en-tête (`th[aria-sort]` + `button`), le second clic inverse ;
  - tri par défaut : Dernière séance décroissante ;
  - `white-space: nowrap` sur le tableau.
- Pagination : 50 lignes, puis « Afficher les N suivantes ». Pas de numéros de pages.
- Filtres et tri sont gardés dans l’URL (partageables, et le retour arrière les conserve) et en localStorage.

### 2.4 iPhone (`TelClients`)
Recherche en haut, puis les trois premières sections (À venir, Nouvelles personnes, Vues récemment), 3 lignes chacune, et une ligne « Toutes les fiches 512 › ». « Sans suite prévue » n’est pas affichée sur mobile.

---

## 3. Professionnels (`Professionnels`)

- La barre du haut affiche le titre, le total (214) et « Nouveau professionnel ».
- Filtres :
  - texte (nom, ville, téléphone) ;
  - Catégorie, à choix multiple ;
  - Ville ;
  - Relation (Connue / À rencontrer) ;
  - Courriers : « a reçu X », « n’a pas reçu X », pour préparer le prochain envoi ;
  - bascule « A adressé quelqu’un » ;
  - « Tout effacer » et le compte « 37 sur 214 ».
- Colonnes :
  - Nom ;
  - Catégories (tags) ;
  - Ville ;
  - Relation (pastille) ;
  - Adressés : nombre de fiches liées, tri par défaut décroissant ;
  - Courriers (tags, au plus 2 + `+n`) ;
  - Contact : mois du dernier contact, c’est-à-dire le plus récent entre le dernier courrier et la dernière personne adressée.
- Toutes les colonnes sont triables sauf Catégories et Courriers.
- Pagination « Afficher les 25 suivants » (lots de 50 en vrai). Persistance comme pour les clients.

## 4. Fenêtre d’un professionnel (`Professionnel`)

- Sous-titre : « Ostéopathe · 6 personnes adressées · dernière le 18 novembre ».
- Catégories : champ à tags, multiple (§1.2). Il remplace les boutons fixes et le bouton « Autre… ».
- Relation : contrôle segmenté `.grp` (Connue / À rencontrer).
- **Courriers envoyés** : champ à tags, multiple, comme dans Notion. Un tag correspond à un envoi groupé (« Présentation 2025 », « Stage de mars »…). Le compte à droite de chaque option est le nombre de professionnels qui portent ce tag.
  - On abandonne le suivi « réponse reçue » ligne par ligne : il n’était pas renseigné. Si une date est utile, elle figure dans le nom du tag.
  - Migration : chaque ligne de courrier existante devient un tag, avec le libellé de l’envoi. À dédoublonner.
- Notes : textarea libre.
- « Personnes adressées » reste repliable. Elle liste les fiches liées, avec un lien vers chacune.

---

## 5. Fiche client : provenance, liens et âge

### 5.1 Lecture (`Fiche`)
- Dans la ligne sous le titre, l’âge passe en premier, en gras : « 34 ans ».
- Carte Identité, première ligne : « Âge — 34 ans · née le 14 mars 1992 ».
  - L’accord (« né » / « née ») suit la civilité. Sans civilité, on écrit « date de naissance : 14 mars 1992 ».
- Carte Provenance et liens : le libellé « A recommandé » devient « Recommandée par » (accord selon la civilité). « A recommandé » reste la relation inverse, calculée.

### 5.2 Modification (`FicheEditionOrigine`, `FicheEditionCreer`, `FicheEditionPro`)
Une seule carte passe en modification à la fois. Elle prend alors la classe `.mod` et affiche « en modification » à droite du titre, plus Annuler / Enregistrer en pied de carte. La maquette montre deux cartes ouvertes en même temps uniquement pour les présenter ensemble.

**Identité**
- Date de naissance :
  - champ texte `jj/mm/aaaa`, `inputmode="numeric"` ;
  - masque de saisie (les « / » s’ajoutent seuls) ;
  - l’âge est affiché dans le champ, à droite, et recalculé à chaque frappe (`aria-describedby`) ;
  - date incomplète ou invalide : rien à droite ;
  - date future, ou âge supérieur à 110 ans : message d’erreur sous le champ.
- Bouton « Ne saisir que l’âge » : remplace le champ par un stepper `.pas` (âge).
  - Stockage : `annee_naissance_estimee` = année courante − âge, et un booléen `naissance_approx`.
  - Affichage : « environ 34 ans ».
- L’âge est toujours calculé à l’affichage, jamais stocké.

**Provenance et liens** : grille de libellés de 200 px.
- **Origine** : champ à tags, une seule valeur (§1.2).
  - Les options sont les valeurs distinctes déjà utilisées sur les fiches, avec leur nombre, triées par fréquence.
  - Une valeur saisie et absente de la liste propose « Créer [salon] » (`FicheEditionCreer`).
  - La liste de départ vient de l’existant, avec dédoublonnage par normalisation de la casse et des accents.
- **Mot-clé** : visible seulement si l’origine est « Google Ads ». Il est repris de la réservation quand elle en porte un.
- **Adressée par un professionnel** : combobox de recherche (§1.3), sur les professionnels (`FicheEditionPro`).
- **Recommandée par** : même combobox, sur les fiches clients. Elle exclut la fiche courante.
- **A recommandé** : lecture seule. C’est la liste des fiches dont « Recommandée par » pointe ici. Si elle est vide : « personne pour l’instant ».

### 5.3 Nouvelle fiche (`NouvelleFiche`, bloc « Le reste, quand vous l’avez »)
Mêmes champs et mêmes composants qu’au §5.2 :
- date de naissance avec l’âge calculé, et le lien « Ne saisir que l’âge » ;
- Origine en tag ;
- Mot-clé ;
- « Adressé par un professionnel » ;
- « Recommandé par ».

L’ancien select « Venu par » disparaît : il est remplacé par les deux champs de recherche.

---

## 6. Données et performance

- Recherche clients et professionnels : côté serveur, insensible aux accents (`unaccent` + `ILIKE`, ou trigrammes `pg_trgm` si PostgreSQL). Il faut un index sur nom, prénom, e-mail, et téléphone normalisé (chiffres seuls).
- Sections « Récents » : quatre requêtes indépendantes, limitées à 6 lignes, avec un `count` séparé pour « Les N ».
- Compteurs d’usage des tags (origines, courriers, catégories) : un `GROUP BY` à l’ouverture du menu suffit à ces volumes. Pas de dénormalisation.
- Modèle :
  - `origine` reste une chaîne sur la fiche ;
  - les courriers et les catégories deviennent des tables de liaison (`professionnel_courrier`, `professionnel_categorie`) vers des tables de valeurs, pour permettre plus tard le renommage et la fusion.

## 7. Recette

- Avec le jeu de données réaliste, vérifier que chaque section de Récents renvoie bien ses 6 lignes et le bon total.
- Taper « dum » dans « Adressée par un professionnel » : les 3 résultats et la création.
- Créer une origine depuis une fiche : elle apparaît, avec le compte 1, dans le menu d’une autre fiche.
- Ajouter un courrier en tag sur un professionnel. Puis filtrer la liste par « n’a pas reçu » ce courrier : le professionnel disparaît.
- Saisir 29/02/2000 : 26 ans. Saisir une date future : erreur.
- Thème sombre : menu déroulant lisible, ombre plus forte, tags sur `--doux`.
