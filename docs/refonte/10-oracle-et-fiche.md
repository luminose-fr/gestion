# 10 — L’Oracle et la fiche client (20 décembre)

Ce lot remplace l’écran Oracle actuel de Gestion, et complète la fiche client. Il fait suite aux retours de Florent du 20/12. Florent a validé les maquettes le même jour.

**Maquettes** : page « 10 · L’Oracle » du canevas, en clair et en sombre.
- `Oracle` : la liste des commandes.
- `OracleVente` : une commande à expédier, avec une adresse de facturation différente de la livraison.
- `OracleExpediee` : une commande expédiée, qu’on peut remettre « à expédier ».
- `OraclePrix` : la fenêtre « Prix et livraison ».
- `FicheOracle` : la fiche d’une personne venue par l’Oracle. La fiche d’une personne suivie en séances est sur la page « 2 · Priorité 1 · Mac » (`Fiche`).

Sources : `sources/Oracle.html` et `sources/Fiche.html`.

---

## 1. Les retours de Florent, et ce qui y répond

| Retour | Réponse |
|---|---|
| On ne peut pas revenir en arrière après « Expédiée ». | Une commande expédiée porte le bouton « Remettre « à expédier » ». |
| Il veut une liste avec peu d’informations, et le détail au clic. | La liste n’a plus qu’une ligne par commande. Chaque commande a sa propre page. |
| La présentation des informations est confuse. | La page d’une commande range les informations en blocs : livraison, facturation, commande, suivi, cliente, paiement et facture. |
| Le lien vers la fiche créée n’apparaît pas. | La commande renvoie vers la fiche. La fiche montre ses commandes. |
| Que se passe-t-il avec 100 ventes ? | Onglets, recherche et pagination par lots de 50. |
| Le prix est mal placé, en bas de page. | Il passe dans une fenêtre « Prix et livraison », ouverte depuis la liste. |

## 2. Disposition commune (nouvelle règle de Gestion)

Ces écrans suivent la disposition que Florent a mise en place le 20/12 sur la fiche client.
- **La barre du haut ne porte que le fil d’Ariane.**
  - Sur une page de premier niveau : son nom seul, par exemple « Oracle ».
  - Sur une page de détail : « Oracle › Commande du 20 décembre ». Le premier terme est un lien, couleur marque et graisse 600 ; le second porte `aria-current="page"`.
- **Le grand titre est dans la page.** Il est en Fraunces, 32 px, avec les actions de la page sur la même ligne, à droite.

## 3. La liste (`Oracle`)

- **Titre** « L’Oracle », et à droite le bouton « Prix et livraison » (bordé).
- **Onglets sous le titre** : À expédier · Expédiées · Toutes, chacun avec son nombre.
  - L’onglet ouvert par défaut est « À expédier » s’il contient au moins une commande, sinon « Toutes ».
  - Le nombre d’« À expédier » apparaît aussi dans la navigation, comme aujourd’hui.
- **Recherche** sur le nom, l’e-mail et la ville. À droite, une ligne de chiffres : « Décembre : 6 exemplaires · 210 € · depuis le lancement : 58 commandes ».
- **Tableau** : Date · Personne · Ville · Qté · Montant · État.
  - Le tri par défaut est la date décroissante ; un clic sur un en-tête trie la colonne.
  - Toute la ligne ouvre la commande.
  - La mention « · nouvelle fiche » suit le nom quand la commande a créé la fiche.
  - Une ligne à expédier a un fond `--fil`.
- **États** (pastilles, toujours avec leur signe) :
  - `! À expédier` (alerte) ;
  - `✓ Expédiée` (succès) ;
  - `Non payée` (neutre) : paiement commencé, jamais abouti ;
  - `Annulée` (neutre).
  - En recette, la pastille `○ Essai` s’ajoute à l’état.
- **Pagination** : 50 lignes, puis « Afficher les N suivantes ». Les filtres et l’onglet sont gardés dans l’adresse.
- **Note sous le tableau** : « La facture brouillon se crée dans Qonto au paiement : finalisez-la là-bas avant l’envoi du colis. »

## 4. Une commande (`OracleVente`, `OracleExpediee`)

- **Titre** : « Commande du 20 décembre », suivi de la pastille d’état (et de « Essai » en recette).
  - À droite : « Remettre « à expédier » » quand la commande est expédiée, puis un menu « ··· ». Le menu contient « Annuler la commande », seulement si elle n’est pas payée.
  - Sous le titre : « Nom · 1 exemplaire · 35 € ».
- **Colonne de gauche**
  - **Livraison**, avec le bouton « Copier l’adresse » (texte prêt à coller sur une étiquette), et **Facturation** à côté. Quand les deux adresses sont les mêmes, la facturation dit « Identique à la livraison ».
  - **Commande** : « L’Oracle × n », « Livraison », « Total payé ». Les montants sont ceux de la commande, jamais les prix actuels.
  - **Suivi** : une ligne par étape, avec sa date et son heure. Les étapes sont « Commandée sur le site », « Payée par carte » (avec « confirmation envoyée · facture brouillon créée »), « Fiche cliente créée » ou « Fiche retrouvée » (avec « ajoutée à la lettre d’information »), puis « Expédiée ». Tant que la commande n’est pas expédiée, la dernière étape est « À expédier » en couleur d’alerte.
  - Sous le suivi, quand la commande est à expédier : un champ « Numéro de suivi · facultatif » et le bouton « Marquer expédiée ». C’est le seul endroit où l’on marque l’expédition.
- **Colonne de droite**
  - **Cliente** : le nom en lien vers la fiche ; une phrase « Fiche créée par cette commande. Aucune séance. » ou « Cliente depuis mars 2025 · 6 séances » ; l’e-mail et le téléphone.
  - **Paiement et facture** :
    - Stancer : état du paiement, date et heure, référence abrégée ;
    - Qonto : état de la facture (« ! Brouillon » ou « ✓ Finalisée »), avec le lien « Ouvrir la facture dans Qonto ↗ ».
- **Remettre « à expédier »**
  - L’action ne demande pas de confirmation et n’envoie rien à la personne (l’expédition non plus).
  - Le numéro de suivi est gardé.
  - Le journal de la commande note les deux gestes, avec leur date.
  - Après une expédition, un bandeau de succès en tête de page rappelle : « Erreur ? « Remettre à expédier » la replace dans la liste. Rien n’a été envoyé à la personne. »

## 5. Prix et livraison (`OraclePrix`)

- Fenêtre ouverte depuis la liste, avec deux champs à suffixe € : « Un exemplaire, port compris » et « Dont le port ».
- Une aide sous les champs, qui affiche le prix du livre seul, calculé : « Multiplié par la quantité commandée. Les commandes déjà passées gardent leur prix. Le livre seul : 27 €. »
- Boutons « Annuler » et « Enregistrer ».
- Les valeurs sont stockées comme aujourd’hui (`oracle_prix_centimes`, `oracle_port_centimes`). Seul l’endroit de saisie change.

## 6. La fiche client (`Fiche`, `FicheOracle`)

- **Disposition** : fil d’Ariane « Clients › Nom » ; titre ; « Poser un rendez-vous » à droite ; puis âge, téléphone, e-mail et provenance.
- **Nouvelle carte « Commandes de l’Oracle »**
  - Elle apparaît seulement si la personne a au moins une commande.
  - Une ligne par commande : date, « n exemplaire(s) · livré à Ville », état et montant. Un clic ouvre la commande.
  - L’en-tête de la carte donne « n commande(s) · total ».
  - Pour une personne suivie en séances, la carte vient sous Stages. Pour une personne venue par l’Oracle, elle vient en tête de la colonne de droite.
- **Les cartes vides sont regroupées.** Si la personne n’a ni séance, ni stage, ni questionnaire, ces trois cartes sont remplacées par une seule carte « Accompagnement » : « Pas encore de séance, de stage ni de questionnaire de santé. », avec le lien « Poser une rencontre ». Dès qu’il y a une séance, un stage ou un questionnaire, les cartes habituelles reviennent.
- **Adresses** : dans Identité et coordonnées, quand elles diffèrent, deux lignes « Adresse de facturation » et « Adresse de livraison ». La seconde porte la mention « reprise de la commande ».
- **Origine** : « L’Oracle · commande du 11 décembre », en lien vers la commande. Cela remplace la valeur brute « oracle ».
- La carte **Liste noire** et le lien « Effacer cette personne… » restent comme aujourd’hui, en bas de la colonne de droite.

## 7. Recette

1. Marquer une commande expédiée, puis la remettre « à expédier » : elle revient dans l’onglet « À expédier », et aucun e-mail ne part.
2. Avec plus de 50 commandes, « Afficher les suivantes » charge les 50 suivantes ; la recherche « Lyon » ne garde que les commandes livrées à Lyon.
3. Une commande avec une facturation différente de la livraison affiche les deux adresses. « Copier l’adresse » copie l’adresse de livraison.
4. Changer le prix dans la fenêtre : une commande ancienne garde son montant.
5. La fiche d’une personne venue par l’Oracle montre sa commande, la carte « Accompagnement » et l’origine en lien vers la commande.
6. Thème sombre : les pastilles et le bandeau de succès restent lisibles.
