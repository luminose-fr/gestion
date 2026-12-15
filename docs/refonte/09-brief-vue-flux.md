# Brief : la vue « Flux » de Gestion

*À coller tel quel dans Claude Design. Rédigé le 15/12/2026 à partir de Gestion telle qu'elle est ce jour-là (relue dans son code, commit c04929c), et des principes validés par Florent le même jour.*

---

## 1. Le contexte

**Gestion** (gestion.luminose.fr) est l'outil de travail privé de Florent Jaouali, psychopraticien transpersonnel. Il en est le seul utilisateur, sur son Mac et sur son iPhone. Il y suit les personnes qu'il accompagne (on dit « clients », jamais « patients »), leurs séances, les stages en groupe, les paiements, et la vente de son jeu de cartes, l'Oracle.

Jusqu'en décembre 2026, les automatismes (confirmations, rappels, SMS, factures, alertes) tournaient dans Make, un outil d'automatisation externe. Ils sont désormais tous dans Gestion. C'est plus fiable, mais Florent ne les voit plus : il ne sait plus dire, de mémoire, ce qui part quand quelqu'un réserve, ce qui dépend d'un délai, ni ce qui est bloqué.

Aujourd'hui, pour comprendre un seul de ces automatismes, il faut ouvrir quatre ou cinq écrans de Réglages :

- **Messages** : le texte de chaque message (un texte commun, des textes adaptés par type de rendez-vous), la mise en page commune des e-mails (avec les coordonnées bancaires), et, en bas, le canal de chaque alerte pour Florent ;
- **Règles** : les délais (rappels, relances, liste d'attente) ;
- **Alertes** : les appareils qui reçoivent les notifications ;
- **Réception du site** : l'interrupteur général des messages aux clients, les limites par jour, le nombre d'essais avant l'échec ;
- **Services** : les connexions (Gmail, Brevo, Google, Stancer, Qonto…), sans lesquelles rien ne part.

**Ce que je te demande** : concevoir une vue « Flux », Mac et iPhone, thème clair et thème sombre, qui montre tous ces automatismes au même endroit, sous la forme de « quand ceci arrive, voici ce qui se passe », et qui donne accès, depuis chaque étape, au texte du message et au réglage qui la concernent.

---

## 2. Les principes déjà décidés

1. **Place : dans Réglages, groupe « Pratique ».** La vue s'appelle « Flux ». Elle remplace les sections **Messages** et **Règles** : leur contenu y est repris en entier, rien ne disparaît. Florent la consulte quelques fois par an : elle n'a pas sa place dans la navigation principale. Les autres sections (Réception du site, Types de rendez-vous, Horaires, Alertes, Services) restent où elles sont, mais la vue Flux renvoie vers elles quand une étape en dépend.
2. **Une frise par typologie**, dans l'ordre d'une relation, pas un graphe de nœuds comme dans Make. Un graphe devient illisible dès vingt étapes et ne passe pas sur un iPhone.
3. **Trois typologies** : **Rendez-vous**, **Stages**, **Ventes** (l'Oracle est aujourd'hui le seul produit ; le nom « Ventes » lui laisse de la place). Plus une quatrième zone, transversale : **Ce qui vaut pour tout**.
4. **La logique se lit, elle ne s'écrit pas.** Florent ne crée pas de nouvelles règles depuis cette vue (ce serait recréer Make). Il y règle ce qui est réglable : les **textes**, les **délais**, les **canaux** (e-mail, SMS, notification), et ce qui est **activé ou coupé**, en général ou pour un type. Un nouvel automatisme demande du développement, et apparaîtra alors dans la vue.
5. **La vue montre ce qui est bloqué.** C'est sa première utilité : un message qui ne partira pas parce qu'une valeur manque, un service déconnecté, des envois retenus.
6. **Un réglage vit à un seul endroit.** Un délai modifiable dans la frise ne l'est plus ailleurs.

---

## 3. Le vocabulaire

- Une **étape** : un « Quand… » (un évènement ou un moment) et ses **effets**.
- Un **effet** a une nature, à reconnaître d'un coup d'œil (icône et libellé, jamais la couleur seule) :
  - **Message à la personne** (e-mail, SMS ou les deux) : on ouvre son texte ;
  - **Alerte pour Florent** (e-mail, notification sur ses appareils, les deux, ou rien) ;
  - **Agenda Google** (écrit, déplacé, retiré) ;
  - **Facture** (brouillon dans Qonto) ;
  - **Lettre d'information** (la personne est ajoutée à la liste Brevo) ;
  - **Google Ads** (conversion envoyée ou retirée) ;
  - **Site** (la page d'un stage écrite ou retirée sur luminose.fr) ;
  - **À traiter** (une ligne apparaît dans l'écran Aujourd'hui, pour un geste de Florent) ;
  - **État** (la séance passe « payée », l'inscription « À contacter »…).
- La **lettre d'information** n'ajoute une personne qu'une fois : à sa première réservation, inscription ou commande venue du site.
- Une **condition** : une petite étiquette sur l'effet (« si non payée », « si “Prévenir” est coché », « une seule fois », « si le type demande le questionnaire »).
- Un **état** de l'effet : *actif*, *coupé* (pour tous ou pour ce type), *en attente* (il lui manque quelque chose, dit en clair : « coordonnées bancaires à saisir », « Brevo non connecté », « messages aux clients retenus »).

---

## 4. Le contenu : tous les automatismes, au 15/12/2026

Chaque ligne : **Quand** · **Effets** · *conditions* · (où cela se règle aujourd'hui).

### 4.1 Rendez-vous

**Avant la séance**

| Quand | Effets | Conditions | Réglé aujourd'hui dans |
| :--- | :--- | :--- | :--- |
| Une personne réserve sur le site | Agenda écrit (lien Meet si visio) · puis **Confirmation** e-mail + SMS · Alerte « réservation » pour Florent (immédiate) · Lettre d'information · Conversion Google Ads | La confirmation porte le lien du questionnaire *si le type le demande et qu'il manque*, le lien de paiement *si la séance est payante et pas payée*, une phrase sur l'enregistrement *pour un premier échange*. Conversion *seulement pour un premier rendez-vous venu d'une annonce* | Textes : Messages. Alerte : Messages (bas). |
| Florent pose un rendez-vous dans Gestion | Agenda écrit · **Confirmation** e-mail + SMS | Pas de case « Prévenir » à la création : elle part toujours. Ni alerte, ni lettre, ni conversion | Messages |
| Le questionnaire de santé arrive | **Questionnaire reçu** (e-mail à la personne, sans les réponses) · Alerte « questionnaire » · la fiche se complète · À traiter « Relire le questionnaire » *si la séance est dans les 7 jours* | Un second questionnaire, ou une fiche qui ne correspond pas, est signalé | Messages |
| J-n, à l'heure fixe des rappels | **Rappel** par e-mail · **Rappel** par SMS (délais distincts) | *Seulement si la séance est assez loin* : un rappel qui tomberait moins d'une heure après la confirmation ne part pas | Règles (délai e-mail, délai SMS, heure) |
| J-n | **Rappel de paiement** (e-mail) | *Si la séance est payante, ni payée, ni en attente d'espèces* | Règles |
| J-n | **Rappel du questionnaire** (e-mail) | *Si le type le demande et qu'il n'est pas arrivé ; une seule fois* | Règles |
| La veille | Alerte « questionnaire toujours manquant » | *Même condition* | Messages (bas) |

**Quand le rendez-vous change**

| Quand | Effets | Conditions | Réglé aujourd'hui dans |
| :--- | :--- | :--- | :--- |
| Florent déplace le rendez-vous | Agenda déplacé · **Déplacement** e-mail + SMS · les rappels sont recalculés · le créneau quitté est proposé à la liste d'attente | Message *si « Prévenir la personne » est coché* (coché par défaut) | Messages |
| Florent annule | Agenda : évènement retiré · **Annulation** e-mail + SMS · conversion Google Ads retirée · le créneau est proposé à la liste d'attente | Message *si « Prévenir » est coché* | Messages |
| Un créneau se libère | **Créneau libéré** (e-mail) à toutes les personnes concernées **en même temps**, avec un bouton pour le prendre | *Liste d'attente cochée, même type et même durée, rendez-vous plus tardif ; créneau assez loin ; séance de la personne assez loin ; au plus N personnes.* Si le créneau est pris entre-temps, le message ne part pas | Règles (trois réglages) · Messages |
| Une personne avance son rendez-vous sur ce créneau | **Rendez-vous avancé** e-mail + SMS · Alerte « rendez-vous avancé » · agenda déplacé · **son ancien créneau se libère à son tour** (même étape, en cascade) | | Messages |
| L'agenda Google n'a pas pu suivre | Alerte « agenda » · Gestion réessaie seul | | Messages (bas) |
| *La personne annule elle-même* | *Alerte « annulation »* | *Pas encore possible depuis le site : l'alerte existe déjà dans les réglages* | Messages (bas) |

**Le paiement et l'après**

| Quand | Effets | Conditions | Réglé aujourd'hui dans |
| :--- | :--- | :--- | :--- |
| La personne paie en ligne (lien reçu) | La séance passe « payée » · Alerte « paiement » · **Facture** brouillon créée **après la séance** (Qonto refuse une date future) | Si la personne a fermé l'onglet, Gestion relit le paiement seul | Messages (bas) |
| Stancer refuse de créer le paiement | Alerte « paiement refusé » | | Messages (bas) |
| Paiement en espèces, virement ou terminal | Rien d'automatique : la facture se crée par un bouton sur la séance | | — |
| La séance est passée et toujours « prévue » | À traiter « Clore la séance » | | — |
| La séance est réalisée, sans notes (14 jours) | À traiter « Écrire les notes » | | — |
| Une réservation arrive sans fiche reconnue | À traiter « Rattacher la réservation » | | — |

### 4.2 Stages

Les stages n'ont qu'un texte commun par message (pas de texte par type de stage), mais **un stage précis peut avoir le sien**. Tous les messages de stage sont des e-mails, pas de SMS.

| Quand | Effets | Conditions | Réglé aujourd'hui dans |
| :--- | :--- | :--- | :--- |
| Florent publie, modifie ou dépublie un stage | La page du stage est **écrite ou retirée sur le site** | *Stages à venir seulement ;* un refus est signalé | Services (dépôt du site) |
| Inscription sur le site à un stage gratuit | **Confirmation d'inscription** · Lettre d'information | | Messages |
| Inscription sur le site, payée par carte | L'inscription passe « payée » · **Confirmation d'inscription** · Alerte « paiement » · Lettre d'information · Facture (voir plus bas) | Le questionnaire de santé est demandé *si le stage contient du breathwork* | Messages |
| Inscription sur le site, « Je paierai par virement » | **Paiement en attente** (coordonnées bancaires + lien pour payer par carte) · Lettre d'information | *Ne part pas sans coordonnées bancaires :* À traiter « Saisir les coordonnées bancaires » jusqu'à ce qu'elles soient saisies. Pas d'alerte pour Florent | Messages (texte et mise en page) |
| Paiement par carte commencé et non abouti | Après le délai : **Paiement par carte non abouti** (lien + coordonnées bancaires) | | Règles · Messages |
| Inscription toujours non payée | **Rappel de paiement**, puis l'inscription passe **« À contacter »** (À traiter dans Aujourd'hui) | *Au premier des deux délais (après l'inscription, ou avant le stage) ; jamais moins d'un jour après l'inscription ; envoi entre l'heure des rappels et 21 h.* La place reste gardée | Règles (quatre délais) |
| Florent inscrit quelqu'un dans Gestion | Par virement : **Paiement en attente**. Sinon : rien | | Messages |
| Florent encaisse à la main (espèces, virement, terminal) | **Confirmation d'inscription** · Facture | | Messages |
| L'inscription est annulée | **Annulation** · la place est libérée | | Messages |
| Le stage est terminé | **Facture** brouillon par inscription payée, du montant payé | | — |
| Une semaine avant (à la main) | « Écrire aux inscrits » : les infos pratiques, écrites par Florent | *Pas un automatisme : à montrer comme un geste manuel, pour que la frise soit complète* | Écran du stage |

### 4.3 Ventes (l'Oracle)

| Quand | Effets | Conditions | Réglé aujourd'hui dans |
| :--- | :--- | :--- | :--- |
| Une commande est payée sur le site | **Confirmation de commande** · Facture brouillon (livre + livraison) · fiche client retrouvée ou créée · Lettre d'information · Alerte « commande » | Montant fixé par les réglages, jamais par la page. Si la personne a fermé l'onglet, Gestion relit le paiement seul | Messages |
| Stancer refuse de créer le paiement | Alerte « paiement refusé » | | Messages (bas) |
| Florent marque « expédiée » | Rien ne part | | — |
| Florent annule une commande jamais payée | Elle quitte la liste | | — |

### 4.4 Ce qui vaut pour tout

| Quand | Effets | Réglé aujourd'hui dans |
| :--- | :--- | :--- |
| Un e-mail, un SMS, une conversion, une facture ou un ajout à la lettre échoue | Gestion réessaie, puis le déclare en échec · Alerte « échec » | Réception du site (délai entre deux essais, nombre d'essais) · Messages (bas) |
| Un service est déconnecté (Google, Brevo…) | Tout ce qui passe par lui **attend**, rien ne se perd ; le service est signalé | Services |
| Une limite par jour est atteinte | Ce qui dépasse attend ; la limite est signalée | Réception du site |
| Un message n'a pas de texte | Il attend ; signalé | Messages |
| Un paiement arrive après une annulation, ou ne correspond pas au montant | Enregistré, signalé, la place n'est pas reprise | — |
| L'interrupteur « Messages aux clients » est sur « retenus » | **Plus rien ne part aux clients** ; tout attend | Réception du site |

**Le rythme.** L'alerte d'une réservation part tout de suite. Le reste est relevé toutes les cinq minutes : un effet peut donc arriver jusqu'à cinq minutes après son « Quand ».

**Les alertes pour Florent** sont dix, chacune réglable sur e-mail, notification, les deux ou rien : réservation, questionnaire reçu, échec d'un envoi, paiement reçu, rendez-vous avancé, commande de l'Oracle, paiement refusé, questionnaire manquant la veille, agenda en échec, annulation par la personne. Dans la vue, chaque alerte apparaît comme un effet **à l'étape qui la déclenche**, avec son canal modifiable sur place. Un récapitulatif des dix peut rester accessible (dans « Ce qui vaut pour tout »).

**Ce qui est signalé mais ne se voit nulle part aujourd'hui** : écart de fiche, second questionnaire, page de stage non écrite, service en attente, limite atteinte, texte absent, paiement tardif ou en écart, conversion refusée. Ces signalements sont enregistrés, mais Gestion n'en montre qu'un nombre, dans Réception du site. La vue Flux est l'endroit naturel où les rendre visibles, sur l'étape qui les produit. À toi de proposer comment, sans transformer la vue en tableau de bord.

**Hors de cette vue** : la veille quotidienne des modèles d'IA (partie éditoriale de Gestion).

---

## 5. Ce que Florent doit pouvoir faire

Les questions qu'il se pose, dans l'ordre de fréquence :

1. « Qu'est-ce qui part quand quelqu'un réserve (ou s'inscrit, ou commande) ? » Il lit la frise de haut en bas.
2. « Est-ce que quelque chose est bloqué ? » Il le voit sans chercher, dès l'ouverture : en tête de la vue et sur l'effet concerné.
3. « Que reçoit une personne qui réserve **ce** type de rendez-vous ? » Il choisit le type ; ce qui ne s'applique pas se grise, les textes adaptés se distinguent du texte commun.
4. « Je veux changer ce texte, ce délai, ce canal. » Un geste depuis l'effet : le texte s'ouvre dans l'éditeur existant, le délai et le canal se modifient sur place.
5. « Je veux couper ce message pour ce type. » Depuis l'effet.
6. « Quels types ont leur propre texte ? » La seconde présentation : le tableau actuel « message × type » de Réglages > Messages, conservé comme une autre façon de voir la même chose (un sélecteur « Frise / Tableau »).

## 6. Ce qui existe et se garde

- **L'éditeur de texte d'un message** : texte commun, textes adaptés, coupé ; les champs à insérer (prénom, jour et heure, lien de paiement…) ; l'aperçu ; les versions. Il s'ouvre depuis la frise, dans une fenêtre ou un panneau : son fonctionnement ne change pas.
- **La mise en page commune des e-mails** (le gabarit, avec les coordonnées bancaires) : elle vaut pour tous les messages, à rendre accessible depuis « Ce qui vaut pour tout » et depuis chaque message qui en dépend.
- **Les délais en phrases** de Règles (« Un e-mail de rappel part [3 jours] avant la séance ») : ce mode d'écriture marche bien, à reprendre dans les étapes.
- **L'exemple concret** sous les rappels (« pour une séance le lundi 21 à 9 h : e-mail le vendredi 18 à 8 h, SMS le samedi 19 à 8 h ») : très utile, à garder.

## 7. L'évolutivité, à rendre visible dans la conception

- **Un nouveau type de rendez-vous** : Florent le crée dans Types de rendez-vous ; il apparaît seul dans le sélecteur de type de la vue Flux, avec le texte commun pour chaque message. Rien à concevoir à part, mais la conception doit tenir à 3 comme à 12 types (le sélecteur, le tableau).
- **Un nouveau type de stage** : même frise, aucun changement.
- **Un nouveau produit** (un second jeu, un livre) : il rejoindra « Ventes » avec la même frise que l'Oracle et ses propres textes, sur le modèle des types de rendez-vous. Concevoir « Ventes » pour qu'un deuxième produit s'y range sans refaire l'écran (le sélecteur de produit n'apparaît qu'à partir de deux).
- **Un nouvel automatisme** : il s'ajoute par le développement, et la vue doit pouvoir l'accueillir sans changer de forme (une étape de plus, un effet de plus, une nature d'effet nouvelle au pire).

## 8. Les contraintes

- **Mac et iPhone**, **clair et sombre**. Sur l'iPhone, la frise devient une liste verticale ; l'éditeur de texte s'ouvre en plein écran.
- **La charte de Gestion** (DESIGN.md) : polices Figtree et Fraunces (titre d'écran seulement) ; composants existants Carte, LigneCarte, Pastille (toujours un signe et un libellé), Onglets, Repliable (avec sa ligne de résumé), Fenetre, Bouton (plein, bordé, souligné) ; trois couleurs de sens : succès, alerte, erreur. Pas de nouvelle couleur pour distinguer les natures d'effet : icône et libellé.
- **Réglages** garde sa liste de sections à gauche, dans l'écran.
- **Aucune donnée de client** dans cette vue : elle décrit des règles, jamais une personne. Les exemples d'aperçu utilisent des noms fictifs (« Camille »).
- **Vocabulaire** : « Gestion », « rendez-vous », « séance », « stage » (pas « atelier »), « personne », « client » (jamais « patient »). Pas d'emojis. Ton sobre.

## 9. Hors périmètre

- Créer ou modifier la logique (nouvelles conditions, nouvelles étapes).
- Le suivi d'**une** séance (« qu'est-ce qui est parti pour Camille ? ») : utile, mais c'est l'écran de la séance. Une piste à noter, pas à concevoir ici.
- Les écrans Réception du site, Types de rendez-vous, Horaires, Alertes, Services : ils restent tels quels, la vue y renvoie.

## 10. Ce que j'attends en retour

1. La vue Flux sur Mac, typologie Rendez-vous, sans type choisi, avec un effet en attente visible.
2. La même, un type de rendez-vous choisi (effets grisés, textes adaptés distingués).
3. Stages, et Ventes.
4. « Ce qui vaut pour tout ».
5. L'ouverture d'un texte depuis un effet, et la modification d'un délai sur place.
6. La présentation « Tableau ».
7. L'iPhone : la frise Rendez-vous et l'éditeur ouvert.
8. Chaque écran en clair et en sombre.
