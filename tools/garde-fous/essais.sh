#!/bin/bash
# Essais du garde-fou Claude (claude-bash.py) : 2 = refusé, 0 = permis.
# Les commandes sont ici, dans un fichier, parce que le garde-fou actif refuserait
# de les voir passer en ligne de commande.
cd "$(dirname "$0")"
G="$HOME/Sites/gestion.luminose.fr"; S="$HOME/Sites/luminose.fr"
echec=0
t(){ attendu=$1; cmd=$2; cwd=$3
  printf '%s' "{\"tool_name\":\"Bash\",\"cwd\":\"$cwd\",\"tool_input\":{\"command\":$(python3 -c 'import json,sys;print(json.dumps(sys.argv[1]))' "$cmd")}}" \
    | python3 -I claude-bash.py >/dev/null 2>&1; r=$?
  if [ "$r" = "$attendu" ]; then m=ok; else m=ÉCHEC; echec=1; fi
  printf '%-5s attendu %s obtenu %s | %s\n' "$m" "$attendu" "$r" "$cmd"; }
t 2 "git worktree add /tmp/x" "$G"
t 2 "git -C ~/Sites/luminose.fr worktree add ../copie" /tmp
t 2 "git clone https://github.com/luminose-fr/gestion.git /tmp/g" /tmp
t 2 "cp -R ~/Sites/gestion.luminose.fr ~/Sites/gestion-copie" /tmp
t 2 "rsync -a /Users/flornet/Sites/luminose.fr/ /tmp/site" /tmp
t 2 "git push origin master" "$S"
t 2 "cd ~/Sites/luminose.fr && git push origin HEAD:master" "$G"
t 2 "ssh flornet@192.168.64.4 'cd ~/Shared/Sites/luminose.fr && git checkout master && git merge luminose-version-2027'" "$G"
t 2 "gh pr merge 12" "$S"
t 2 "git push --no-verify origin luminose-version-2027" "$S"
t 2 "GARDE_FOUS_BASCULE=1 git push origin luminose-version-2027" "$S"
t 0 "git push origin luminose-version-2027" "$S"
t 0 "git status" "$S"
t 0 "git commit -m x && git push origin main" "$G"
t 0 "cp ~/Sites/gestion.luminose.fr/SPEC.md /tmp/spec.md" "$G"
t 0 "git -C ~/Sites/luminose.fr archive luminose-version-2027 | tar -x -C /tmp/y" "$G"
t 0 "curl -s https://www.luminose.fr/ | head" "$G"
t 0 "ssh flornet@192.168.64.4 'cd ~/Shared/Sites/gestion.luminose.fr && ./scripts/deploy.sh --env recette'" "$G"
# Ces deux-là dépendent de la branche courante du site.
if [ "$(git -C "$S" branch --show-current)" = "master" ]; then
  t 2 "git push" "$S"; t 2 "git commit -m x" "$S"
else
  t 0 "git push" "$S"; t 0 "git commit -m x" "$S"
fi
exit $echec
