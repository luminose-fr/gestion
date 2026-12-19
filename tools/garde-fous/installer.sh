#!/bin/bash
# Relie les crochets git des garde-fous dans les deux dépôts (Mac et VM partagent le dossier :
# une installation sert les deux). Liens relatifs : ils restent justes de part et d'autre.
set -euo pipefail
ici="$(cd "$(dirname "$0")" && pwd)"
sites="$(cd "$ici/../../.." && pwd)"
for depot in gestion.luminose.fr luminose.fr; do
  crochets="$sites/$depot/.git/hooks"
  [ -d "$crochets" ] || { echo "absent : $sites/$depot"; continue; }
  for h in pre-commit pre-merge-commit pre-push post-checkout reference-transaction; do
    ln -sfn "../../../gestion.luminose.fr/tools/garde-fous/git/$h" "$crochets/$h"
  done
  echo "crochets reliés : $depot"
done
