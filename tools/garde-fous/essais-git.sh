#!/bin/bash
# Essais de la couche git des garde-fous : on tente pour de vrai ce qui est interdit.
# Tourne hors de Claude (le garde-fou Claude refuserait ces commandes avant git).
# Sans danger : le worktree est retiré par le crochet ; l'envoi vers master est à blanc.
set -u
SITES="$(cd "$(dirname "$0")/../../.." && pwd)"
G="$SITES/gestion.luminose.fr"; S="$SITES/luminose.fr"
TMP="${TMPDIR:-/tmp}/garde-fous-essai.$$"; mkdir -p "$TMP"
echec=0
verdict(){ if [ "$1" = 0 ]; then echo "ok    $2"; else echo "ÉCHEC $2"; echec=1; fi; }

# 1. Un worktree de gestion : créé puis retiré par post-checkout.
git -C "$G" worktree add -q --detach "$TMP/wt" HEAD >/dev/null 2>"$TMP/wt.log"; code=$?
reste=$(git -C "$G" worktree list | grep -c "$TMP/wt")
[ "$code" != 0 ] && [ ! -e "$TMP/wt/.git" ] && [ "$reste" = 0 ]; verdict $? "worktree de gestion refusé et retiré (code $code)"
grep -q "REFUSÉ" "$TMP/wt.log"; verdict $? "le refus du worktree est annoncé"

# 2. Un envoi vers master du site : refusé par pre-push avant tout échange. Le commit essayé
# est en avance rapide sur la production (sinon git refuserait avant le crochet) ; il n'est
# sur aucune branche, et l'envoi est à blanc (--dry-run) : même sans crochet, rien ne part.
fils=$(git -C "$S" commit-tree "origin/master^{tree}" -p origin/master -m "essai du garde-fou")
git -C "$S" push --dry-run origin "$fils:refs/heads/master" >"$TMP/push.log" 2>&1; code=$?
grep -q "REFUSÉ" "$TMP/push.log" && [ "$code" != 0 ]; verdict $? "envoi vers master du site refusé (pre-push)"

# 3. Commit et fusion sur master, dans un dépôt jetable qui se présente comme le site.
J="$TMP/jetable"; git init -q -b master "$J"; git -C "$J" remote add origin https://github.com/luminose-fr/luminose-fr.github.io.git
for h in pre-commit pre-merge-commit; do ln -s "$G/tools/garde-fous/git/$h" "$J/.git/hooks/$h"; done
git -C "$J" -c user.email=e@e -c user.name=e commit -q --allow-empty -m a 2>"$TMP/c.log"; code=$?
grep -q "REFUSÉ" "$TMP/c.log" && [ "$code" != 0 ]; verdict $? "commit sur master du site refusé (pre-commit)"
GARDE_FOUS_BASCULE=1 git -C "$J" -c user.email=e@e -c user.name=e commit -q --allow-empty -m base
git -C "$J" checkout -q -b autre; GARDE_FOUS_BASCULE=1 git -C "$J" -c user.email=e@e -c user.name=e commit -q --allow-empty -m b
git -C "$J" checkout -q master
git -C "$J" -c user.email=e@e -c user.name=e merge -q --no-ff autre -m fusion 2>"$TMP/m.log"; code=$?
grep -q "REFUSÉ" "$TMP/m.log" && [ "$code" != 0 ]; verdict $? "fusion dans master du site refusée (pre-merge-commit)"

rm -rf "$TMP"
exit $echec
