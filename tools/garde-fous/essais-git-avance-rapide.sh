#!/bin/bash
# Essai réel : une avance rapide de master dans un dépôt jetable dont l'origine est le site.
set -u
d=$(mktemp -d "${TMPDIR:-/tmp}/gf-ff.XXXX"); cd "$d"
git init -q -b travail . && git remote add origin https://github.com/luminose-fr/luminose-fr.github.io.git
for racine in "$HOME/Sites" "$HOME/Shared/Sites"; do
  [ -f "$racine/gestion.luminose.fr/tools/garde-fous/git/commun.sh" ] && for h in reference-transaction; do ln -s "$racine/gestion.luminose.fr/tools/garde-fous/git/$h" .git/hooks/$h; done && break
done
git commit -q --allow-empty -m base
git update-ref refs/remotes/origin/master HEAD
git update-ref refs/heads/master HEAD && echo "ok : master créé à la production publiée"
git commit -q --allow-empty -m travail
git switch -q master
if git merge -q --ff-only travail 2>/dev/null; then echo "ÉCHEC : avance rapide acceptée"; else echo "ok : avance rapide de master refusée"; fi
git switch -q travail
if git update-ref refs/heads/master travail 2>/dev/null; then echo "ÉCHEC : update-ref accepté"; else echo "ok : update-ref de master refusé"; fi
git update-ref refs/remotes/origin/master travail
if git update-ref refs/heads/master travail; then echo "ok : master suit la production publiée"; else echo "ÉCHEC : suivi de la production refusé"; fi
cd / && rm -rf "$d"
