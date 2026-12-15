# 09 — La vue « Flux » (15 décembre)

Réponse au brief « La vue Flux de Gestion » du 15/12/2026.

**Maquettes** : page « 9 · Flux » du canevas, en clair et en sombre.
- `FluxRdv` : Rendez-vous, sans type choisi, avec un envoi en attente.
- `FluxRdvType` : Rendez-vous pour Séance enfant.
- `FluxRdvTexte` : un texte ouvert depuis un effet.
- `FluxRdvDelai` : un délai modifié sur place.
- `FluxStages`, `FluxVentes`, `FluxTout`, `FluxTableau`.
- `TelFlux`, `TelFluxTexte`.

Source : `sources/Flux.html` (Mac), `TelFlux.html`, `TelFluxTexte.html`. Tout le contenu des frises est dans l’objet de données en bas de `Flux.html`. On peut le reprendre comme référentiel des étapes.

---

## 0. Révision du 15/12 (après retour de Florent)

La première version (une frise en cartes détaillées) était trop dense et sans vue d’ensemble. La vue est refaite **en modules**, à la manière de Make ou n8n :

- **Une ligne par déclencheur** : à gauche, le déclencheur (carte de 208 px : icône de qui déclenche, « Quand » en deux lignes au plus) ; à droite, ses modules reliés par un trait, dans l’ordre.
- **Un module** : un cercle de 34 px avec l’icône de la nature, le libellé sur une ligne (12 px, graisse 600) et un sous-libellé sur une ligne (canal, délai ou condition).
  - **En attente** : contour et sous-libellé couleur d’alerte, avec la pastille « ! ».
  - **Texte adapté au type choisi** : pastille « A » de couleur marque.
  - **Coupé**, ou geste à faire à la main : contour pointillé.
  - **Ne s’applique pas au type choisi** : opacité 0,3.
- **Les moments du temps regroupés.** Tout ce qui se déclenche avant la séance (rappel de paiement à J-7, rappels à J-3 et J-2, rappel du questionnaire, alerte de la veille) tient sur **une seule ligne** « Le temps · Avant la séance ». Chaque module porte son délai.
- **Le détail au clic**, dans un panneau de 340 px à droite.
  - Sans sélection, il affiche les envois en attente et la légende des modules.
  - Sur un module ou un déclencheur sélectionné, il affiche son détail : quand, ce qu’il contient, ses conditions, « Pour [type] : Texte adapté · Texte commun · Ne part pas », le canal d’une alerte, les délais en phrases (avec l’exemple et la barre d’enregistrement), « Modifier le texte ».
- **« Modifier le texte »** ouvre l’éditeur existant dans une fenêtre de 760 px, avec l’aperçu à droite.
- **Plein écran.** Flux s’ouvre en pleine largeur (fil d’Ariane « Réglages › Flux »), sans la colonne des sections de Réglages : la vue d’ensemble prime.
- **Les typologies sont dans la barre du haut.** Au-dessus des modules : « Ce que reçoit une personne qui réserve [type] » et « Frise | Tableau ».
- **Le fond** de la zone des modules est une grille de points (`--fil`, points `--champb`). *Retiré le 15/12/2026 à la demande de Florent : fond uni `--bas`, qui suit le thème.*
- Rendez-vous tient en 15 lignes, soit environ 1 300 px de haut, contre 3 200 px dans la version précédente.
- **iPhone** : une carte par déclencheur, avec ses modules en cercles de 30 px à la ligne. Le toucher ouvre une feuille de détail.

Les sections 1 à 9 ci-dessous restent valables pour le contenu et les règles. Les descriptions de mise en page qu’elles contiennent sont remplacées par ce qui précède.

## 1. Place

- Réglages › Pratique : Réception du site · Types de rendez-vous · Horaires habituels · **Flux** · Alertes.
- **Messages** et **Règles** disparaissent : leur contenu est entièrement repris dans Flux. Chaque délai et chaque canal d’alerte n’est plus réglable qu’ici.
- L’entrée « Flux » de la navigation porte en pastille le nombre d’envois qui attendent.

## 2. Structure de l’écran

1. **Titre et chapeau** : « Ce qui se passe seul, dans l’ordre : quand ceci arrive, voici ce qui part. Les textes, les délais, les canaux et ce qui est coupé se règlent ici ; la logique, elle, ne change pas d’ici. »
2. **Onglets** : Rendez-vous · Stages · Ventes · Ce qui vaut pour tout. Un onglet porte une pastille quand quelque chose y attend.
   - À droite, pour Rendez-vous seulement : le sélecteur « Pour [Tous les types] » et le contrôle segmenté « Frise | Tableau ».
   - Pour Ventes, un sélecteur de produit n’apparaîtra qu’à partir de deux produits.
3. **Avis « N envois attendent »** (fond `--af`), dès l’ouverture.
   - Une ligne par effet bloqué : « Typologie › Effet. Raison. Lien vers où corriger. »
   - L’avis est le même sur les quatre onglets : c’est la réponse à « est-ce que quelque chose est bloqué ? ».
4. **La frise** : des parties (« Avant la séance », « Quand le rendez-vous change », « Le paiement et l’après »), chacune contenant des **étapes** sur un rail vertical.

## 3. L’étape

- **Le point sur le rail** porte l’icône de celui qui déclenche l’étape : la personne, vous, le temps, Gestion.
  - Une étape qui n’est pas un automatisme a un point gris et une carte au contour pointillé : « Une semaine avant · Écrire aux inscrits », « Vous marquez expédiée », « La personne annule elle-même », qui n’est pas encore possible.
- **En-tête** : qui déclenche (texte secondaire), puis le « Quand » (16 px, graisse 600).
- **Délais en phrases**, sous l’en-tête, avec des selects intégrés : « Un e-mail de rappel part [3 jours] avant la séance. »
  - L’exemple concret est conservé en dessous.
  - Modifier un délai marque la phrase « modifié ». Une barre apparaît dans l’étape : « Les rappels déjà programmés sont recalculés à l’enregistrement. Annuler · Enregistrer ». L’exemple se recalcule pendant la saisie.
- **Effets** : une ligne par effet, sur une grille de 4 colonnes :
  1. l’icône de la nature ;
  2. la nature en mots : À la personne, Pour vous, Agenda Google, Facture, Lettre, Google Ads, Site, À traiter, État, À la main ;
  3. le libellé et les canaux, le détail, les conditions en étiquettes grises ;
  4. les actions.
  - Aucune couleur ne distingue les natures : seulement l’icône et le libellé.
  - **Message à la personne** : étiquette « Texte commun » (gris) ou « Texte adapté » (`--doux` et `--marque`), puis le bouton « Texte ».
  - **Alerte pour vous** : un select de canal sur place (E-mail et notification · E-mail · Notification · Rien).
  - **En attente** : fond `--af`, et la ligne « ! En attente : raison · lien », en couleur d’alerte.
- **Signalements** : une ligne en pied de l’étape qui les produit.
  - Exemple : « ! 1 signalement · Le 12 déc., un second questionnaire est arrivé pour une même séance. Voir · Marquer comme vu ».
  - Jamais de nom de personne dans la vue. « Voir » ouvre l’objet concerné (la séance, le stage), donc hors de la vue.
  - Un signalement marqué comme vu disparaît de la frise.

## 4. Filtre par type (`FluxRdvType`)

- Bandeau sous les onglets : « Ce que reçoit une personne qui réserve une Séance enfant. Grisé : ce qui ne s’applique pas à ce type. Revenir à tous les types. »
- Un effet qui ne s’applique pas est grisé (opacité 0,42) et porte « ne s’applique pas ». Exemple : le questionnaire, pour un type qui ne le demande pas.
- Un message coupé pour ce type porte la pastille « Coupé pour Séance enfant ».
- Les messages affichent « Texte adapté » ou « Texte commun » pour ce type.
- Le sélecteur liste les types actifs dans l’ordre de Types de rendez-vous. Il tient à 12 types : c’est un select, pas des onglets.

## 5. Le texte d’un message (`FluxRdvTexte`)

- Panneau à droite, de 600 px, sur un voile. Sur iPhone, plein écran.
- En-tête :
  - le chemin : « Rendez-vous › J-7, si la séance n’est pas payée » ;
  - le nom du message.
- **Quand un type est choisi** : un contrôle segmenté « Pour [type] : Texte adapté · Texte commun · Ne part pas ».
  - C’est le seul endroit où l’on coupe un message pour un type, ou où on lui donne son texte.
  - « Texte adapté » crée le texte à partir du texte commun.
  - Sans type choisi, le panneau montre le texte commun et la liste des types qui ont un texte adapté.
- Ensuite : l’éditeur existant, inchangé (objet, texte avec étiquettes, « Insérer : », aperçu, versions, « M’envoyer un essai », « Enregistrer »).
- Un message à deux canaux montre « E-mail | SMS » au-dessus de l’objet.

## 6. Tableau (`FluxTableau`)

C’est le tableau « message × type » de l’ancien Messages, pour Rendez-vous :
- ✓ : texte commun ;
- **adapté** : texte écrit pour ce type ;
- — : ne part pas, ou ne concerne pas ce type.

Un clic sur une case ouvre le panneau du §5 sur ce type. Le tableau défile horizontalement au-delà de 7 types.

## 7. Ce qui vaut pour tout (`FluxTout`)

- **Les envois** : messages aux clients (état de l’interrupteur), limites par jour, essais avant l’échec. Ces réglages sont en lecture, avec un lien vers Réception du site, où ils restent. La carte donne aussi accès à la mise en page des e-mails, et indique le rythme (cinq minutes).
- **Frise « Quand quelque chose coince »** :
  - un envoi échoue ;
  - un service est déconnecté ;
  - une limite par jour est atteinte ;
  - un message n’a pas de texte ;
  - un paiement arrive en retard ou ne correspond pas ;
  - les messages aux clients sont retenus.
- **Les dix alertes pour vous** : le récapitulatif, avec le canal modifiable. Ce canal est le même réglage que celui affiché à l’étape, pas une copie.

## 8. iPhone

- **`TelFlux`** :
  - « ‹ Réglages », le titre ;
  - les typologies en pastilles qui défilent ;
  - le sélecteur de type ;
  - l’avis ;
  - les étapes en cartes, avec leurs délais résumés en une phrase et un lien « Modifier », qui ouvre une feuille avec les phrases à selects.
  - Un message ou une alerte s’ouvre au toucher.
- **`TelFluxTexte`** : plein écran, avec « Fermer » et « Enregistrer », un select « Texte pour » à la place du contrôle segmenté, et « + Insérer » qui ouvre une feuille.

## 9. Évolutivité

- **Nouveau type de rendez-vous** : il apparaît dans le sélecteur et dans une colonne du tableau, avec le texte commun partout.
- **Nouveau produit** : un sélecteur de produit apparaît dans l’onglet Ventes à partir de deux produits. La frise est la même, avec ses propres textes.
- **Nouvel automatisme** : une étape ou un effet de plus dans les données. Une nature d’effet nouvelle demande seulement une icône et un libellé.
- Recommandation pour le code : décrire les étapes dans une structure de données (typologie, partie, déclencheur, effets, conditions, réglages liés) lue par l’écran. Ce sera la même source que celle qui exécute, ou au moins une source testée contre elle, pour que la vue ne mente jamais.

## 10. Points à trancher

1. **Le rappel du questionnaire.** Il figure dans le brief du 15/12 comme existant, mais tu l’avais retiré des messages le 1er décembre. Je l’ai remis, conformément au brief. Est-ce bien voulu ?
2. **Les signalements.** Ils restent visibles sur leur étape jusqu’à « Marquer comme vu ». Faut-il aussi les compter dans la pastille de l’onglet, comme les envois en attente ? Recommandation : non, seulement les envois bloqués, pour que la pastille veuille dire « quelque chose ne part pas ».
3. **Les réglages de Réception du site** (interrupteur, limites, essais) restent là-bas, et Flux les montre en lecture. Faut-il les déplacer dans Flux ? Recommandation : non, ils servent aussi à la réception du site.
