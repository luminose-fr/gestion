# Décision — serveur MCP : interroger les modèles de la console

> **Statut : demandé par Florent le 01/12/2026, livré le 02/12/2026.** La partie console
> part en recette ; le serveur MCP n'a qu'un environnement, la production, et sa mise en
> service reste à Florent (§6). SPEC v3.11 (§7).

## 1. Le besoin

Depuis Claude Code ou Cowork, envoyer une demande à **un modèle précis**, nommé par
l'appelant — un deuxième avis de GPT, une relecture par Gemini, un autre Claude —, en
réutilisant les clés et le catalogue que la console a déjà (Réglages → Connexions, Réglages
→ Modèles IA). Les clés ne doivent jamais parvenir à l'appelant.

## 2. Ce qui a été choisi

| Question | Choix |
| :--- | :--- |
| Par où passe l'appel ? | **Par l'API de la console**, avec le jeton du serveur (couche E). La console garde les clés, choisit l'adaptateur d'après la ligne du catalogue (§3.5), appelle et mesure. Le serveur MCP ne voit que le texte. |
| `/api/ai/chat`, ou une route à lui ? | **Deux routes à lui**, `GET /api/ai/mcp/modeles` et `POST /api/ai/mcp`. `/api/ai/chat` reste fermé au jeton : la mesure s'y signe par la requête et la feuille de salle s'y joint selon l'action — ici, la mesure se signe `MCP` par la console, et rien n'est joint. |
| Comment nommer un modèle ? | Son identifiant, son code d'API ou son nom exact. Un code ou un nom partagé par deux lignes (le même modèle par deux adaptateurs) se refuse avec les identifiants : la console ne choisit pas qui paiera. |
| Et un modèle absent du catalogue ? | **Un code OpenRouter part tel quel** (`éditeur/modèle`, ajout du 02/12/2026 : Florent veut nommer n'importe quel modèle) — chez OpenRouter, avec sa clé, mêmes plafonds, même mesure (`model_id` nul, le code pour libellé). Un nom en clair n'est pas un code : Claude le traduit d'abord, OpenRouter dit si le code existe. |
| Une case à cocher ? | **Oui, « Interroger les modèles »** (`ia:appeler`), un cinquième domaine, « Modèles IA ». Un appel ne modifie rien, mais il dépense : ce n'est pas une lecture. Lister les modèles, lui, est une lecture. |
| Un aperçu en deux temps ? | **Non.** Rien n'est modifié ; ce que coûte une boucle, les plafonds le bornent. |
| Un journal de plus ? | **Non.** La console écrit déjà chaque appel dans `mesures_ia` — modèle, jetons, coût, durée, issue ; les appels de Claude y portent l'action `MCP`, et se lisent dans Réglages → Mesures. Le texte des demandes n'est gardé nulle part. |

## 3. Les garde-fous — NORMATIF

| | Règle | Où |
| :--- | :--- | :--- |
| I1 | le jeton n'ouvre que ces deux routes — ni `/api/ai/chat`, `/test`, `/image`, ni `/api/models`, ni les réglages | [../../api/src/acces-mcp.ts](../../api/src/acces-mcp.ts) |
| I2 | aucune clé ne sort : la liste ne dit que « clé posée » ou non, calculé par la base | [../../api/src/routes/ia-mcp.ts](../../api/src/routes/ia-mcp.ts) |
| I3 | 200 000 caractères par demande, consigne comprise ; 50 000 pour la consigne ; 50 messages ; un message vide refusé — vérifié ici pour un refus immédiat, revérifié par la console, qui fait foi | [../src/outils-ia.ts](../src/outils-ia.ts), ia-mcp.ts |
| I4 | sur 24 heures, au plus `MCP_IA_APPELS_MAX_JOUR` appels (100 par défaut, échecs compris) et `MCP_IA_COUT_MAX_JOUR_USD` dollars déclarés par les fournisseurs (5 par défaut) ; au-delà, refus, rien ne part ; un plafond illisible ferme la route | ia-mcp.ts, `[vars]` de `workers/api/wrangler.toml` |
| I5 | la mesure se signe `MCP` par la console, jamais par la requête ; aucune feuille de salle | ia-mcp.ts |
| I6 | sans la case « Interroger les modèles », refus avant tout appel à la console | [../src/ecriture.ts](../src/ecriture.ts) |
| I7 | la réponse rendue à Claude est coupée à 50 000 caractères, et le dit | outils-ia.ts |

**Limite connue du plafond en dollars.** 1min.ai et l'adaptateur Anthropic ne déclarent pas
de prix (§2.6, §5.3) : leurs appels ne comptent que dans le plafond d'appels. La liste et
chaque réponse disent combien d'appels du jour n'ont pas de prix.

**Limite connue du comptage.** La mesure s'écrit après l'appel, sans qu'on l'attende : deux
appels lancés au même instant peuvent dépasser un plafond d'un appel. C'est une borne contre
une boucle, pas un compteur de caisse.

## 4. Les outils

| Outil | Ce qu'il fait |
| :--- | :--- |
| `ia_modeles_lister` | les modèles de texte du catalogue : nom, identifiant, fournisseur, code, coût, forces, usages, qualité d'écriture, familles qui s'en servent, clé posée ou non ; la consommation des 24 dernières heures et les plafonds |
| `ia_demander` | une demande (`prompt`) ou une conversation (`messages`) à un modèle nommé, avec une `consigne` facultative et `json` ; rend la réponse, les jetons, le coût déclaré, la durée, et ce qu'il reste du jour |

Le modèle interrogé ne lit **que** ce que la demande contient : ni le corpus, ni la
conversation en cours. La description de l'outil le dit à Claude.

## 5. Ce qui n'est pas fait

- Les modèles d'image : la liste ne porte que les modèles de texte, et un modèle d'image est
  refusé.
- Un plafond de jetons en sortie : le port des fournisseurs (§5.2) n'en a pas. La réponse
  rendue à Claude est coupée ; ce que le fournisseur a produit et facturé, non.

## 6. Mise en service — ce que Florent fait

1. **La console**, en production : `./scripts/deploy.sh api` depuis la VM. Aucune migration,
   aucun secret nouveau ; les plafonds par défaut s'appliquent sans rien régler. La recette
   a reçu la même chose le 02/12/2026.
2. **Le serveur MCP** : `./scripts/deploy.sh mcp`. Aucune migration, aucun secret nouveau :
   il réutilise `CONSOLE_JETON`.
3. **Dans Claude** : déconnecter puis reconnecter le connecteur, et cocher **« Interroger les
   modèles »**. Sans la case, `ia_modeles_lister` marche, et `ia_demander` dit quoi cocher.

L'ordre compte : un serveur MCP déployé avant la console appellerait une route qu'elle ne
connaît pas encore, et l'outil répondrait « La console refuse : Route fermée au serveur MCP ».
Rien ne casse pour autant.
