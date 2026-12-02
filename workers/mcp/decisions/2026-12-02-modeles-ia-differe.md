# Décision — les demandes aux modèles en différé, les pièces, l'effort, le journal

> **Statut : demandé par Florent le 02/12/2026 au soir, livré le même jour, non déployé.**
> SPEC v3.15, §7.1. Suite de [2026-12-02-modeles-ia.md](2026-12-02-modeles-ia.md).

## 1. Ce qui s'est passé

Le 02/12, Claude a voulu faire relire par Gemini 4 Neon (`google/gemini-4-neon`) trois documents
d'environ 60 000 caractères. Le client MCP abandonne à 230 s : deux appels ont échoué, sans trace ;
découpée en trois, chaque réponse a pris 90 à 115 s, surtout en raisonnement invisible (8 700 à
13 800 jetons de sortie pour 600 mots demandés) ; les documents ont été recopiés à chaque appel.

## 2. Ce qui a été choisi

| Question | Choix |
| :--- | :--- |
| Comment sortir l'appel de la requête MCP ? | **Une file Cloudflare Queues** dans le Worker de la console. Ouverte au plan gratuit (10 000 opérations par jour, trois par demande), 15 minutes de temps réel par message. Le Durable Object avec alarme faisait aussi l'affaire ; la file sépare d'elle-même chaque demande, sans état à tenir. `waitUntil` est trop court. |
| Où vit le travail ? | `ia_demandes`, dans la base éditoriale (migration 0020) : là où sont les clés et les mesures. Le message de file ne porte que le numéro. |
| Que fait `ia_demander` ? | Il crée le travail, relit son état toutes les 5 s au moins (30 relectures au plus : un appel MCP en a 50), jusqu'à `IA_ATTENTE_S` (150 s). Fini : la réponse, comme avant. Sinon : le numéro, et la phrase pour le relire. `attendre: false` rend le numéro tout de suite. |
| Payer deux fois après une coupure ? | Non : une `cle` déjà vue dans les 24 heures rend la même demande. Et le consommateur ne prend une demande qu'en la faisant passer de `en_attente` à `en_cours` : une livraison répétée ne rappelle pas le fournisseur. |
| Une demande perdue ? | En attente ou en cours depuis plus de 20 minutes, elle devient `expiree`. Elle compte dans le plafond. |
| L'effort de raisonnement ? | OpenRouter seul : `reasoning.effort`. Chez OpenAI, `reasoning_effort` fait refuser un modèle qui ne raisonne pas, et le catalogue ne dit pas lesquels raisonnent ; Anthropic et 1min.ai n'ont pas ce réglage ici. Non transmis, il se dit dans la réponse. `max_tokens` passe chez OpenRouter, OpenAI (`max_completion_tokens`) et Anthropic ; pas chez 1min.ai. |
| Le texte de la réponse ? | Tel quel : les actions éditoriales retirent les clôtures ``` autour du JSON, une relecture en prose les garde (`brut`). |
| Le coût manquant ? | Le journal le complète par `GET /api/v1/generation?id=` d'OpenRouter, cinq demandes au plus par lecture. |
| Les pièces ? | `ia_pieces`, 24 heures, 40 vivantes au plus, 20 par demande. Assemblées dans l'ordre donné devant le premier message de l'utilisateur, sous `==== titre ====`. La taille se mesure après assemblage (`MCP_IA_TAILLE_MAX`, 200 000). |
| La conservation ? | Contenu et réponse effacés 24 heures après la fin ; la ligne reste pour le journal, 30 jours. La purge passe à chaque demande, à chaque lecture du journal, et chaque jour avec la veille. Rien du contenu dans les journaux du Worker. |

## 3. Mise en service — ce que Florent fait

Sur la VM :

```bash
cd ~/Shared/Sites/gestion.luminose.fr/workers/api
source ~/.cf-luminose
npx wrangler queues create luminose-ia
npx wrangler queues create luminose-ia-recette
cd ../..
npm run deploy
```

La file doit exister AVANT le déploiement : un Worker relié à une file absente ne se déploie pas. `deploy.sh` crée celle de la production si elle manque ; celle de la recette, il ne fait que la vérifier — d’où la commande ci-dessus.
`npm run deploy` applique la migration 0020, publie la console et le serveur MCP (1.7.0), puis
remet la recette au même commit.

Dans Claude : déconnecter puis reconnecter le connecteur, case « Interroger les modèles » cochée,
puis une **nouvelle** conversation — une conversation ouverte garde sa liste d'outils.

## 4. Ce que Florent vérifie

Rejouer le cas du 02/12 : déposer la feuille de conduite, le plan directeur et la relecture comme
pièces, poser les trois questions en un seul appel à `google/gemini-4-neon` avec `effort: moyen`,
relire avec `ia_resultat`. Puis `ia_journal` montre l'appel, son coût et sa durée ; Réglages →
Coûts et durées, les demandes lancées, finies et échouées.
