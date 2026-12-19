#!/usr/bin/env python3
"""Garde-fou des sessions Claude Code (hook PreToolUse, outil Bash).

Refuse, pour les deux dépôts de Luminose (gestion et le site) :
  1. toute copie du dépôt ou dossier de travail parallèle (worktree, clone, copie récursive) ;
  2. sur le site, tout envoi ou fusion vers `master`, qui est la production (GitHub Pages) ;
  3. tout contournement des crochets git (--no-verify, core.hooksPath, variable de bascule).

Né de la rétro-analyse du 19/12/2026 : ces règles avaient été rappelées 16 fois en
trois semaines. Une consigne écrite ne suffisait plus. Sortie 2 = refus ; le message
part à Claude, qui doit renoncer au geste, pas le reformuler.
Le même contrôle existe côté git (tools/garde-fous/git/), pour ce qui ne passe pas par Claude.
"""
import json, os, re, subprocess, sys

SITE_RACINES = [os.path.expanduser("~/Sites/luminose.fr"), os.path.expanduser("~/Shared/Sites/luminose.fr")]
# Un chemin vers le site : « /luminose.fr » (pas « gestion.luminose.fr » ni une URL www.) ou le nom du dépôt.
SITE_RE = re.compile(r"(?:/|~)luminose\.fr\b(?!\.)|luminose-fr\.github\.io")
DEPOT_RE = re.compile(r"gestion\.luminose\.fr|(?:/|~)luminose\.fr\b|luminose-fr\.github\.io|luminose-fr/gestion")


def refuse(raison):
    sys.stderr.write(
        "REFUSÉ par le garde-fou Luminose : " + raison + "\n"
        "Règle de Florent (19/12/2026) : un seul dossier par projet, et master du site = production. "
        "Ne cherche pas à contourner : travaille dans le dossier existant, sur luminose-version-2027 "
        "pour le site, et demande l'accord écrit de Florent pour la production.\n")
    sys.exit(2)


def branche_du_site():
    for r in SITE_RACINES:
        if os.path.isdir(os.path.join(r, ".git")):
            try:
                return subprocess.run(["git", "-C", r, "branch", "--show-current"], capture_output=True,
                                      text=True, timeout=5).stdout.strip()
            except Exception:
                return ""
    return ""


def main():
    try:
        donnees = json.load(sys.stdin)
    except Exception:
        return
    if donnees.get("tool_name") != "Bash":
        return
    cmd = (donnees.get("tool_input") or {}).get("command") or ""
    cwd = donnees.get("cwd") or os.getcwd()
    dans_site = any(os.path.realpath(cwd) == os.path.realpath(r) or os.path.realpath(cwd).startswith(os.path.realpath(r) + os.sep)
                    for r in SITE_RACINES if os.path.exists(r))
    dans_depot = dans_site or "gestion.luminose.fr" in cwd
    vise_site = dans_site or bool(SITE_RE.search(cmd))
    vise_depot = dans_depot or bool(DEPOT_RE.search(cmd))

    # Les segments d'une commande composée : ; && || | et retours à la ligne.
    segments = [s.strip() for s in re.split(r"&&|\|\||;|\||\n", cmd) if s.strip()]

    # 3. Contournements, partout où un dépôt Luminose est en jeu.
    if vise_depot:
        if re.search(r"--no-verify\b|core\.hooksPath|GARDE_FOUS_BASCULE", cmd):
            refuse("contourner les crochets git (--no-verify, core.hooksPath ou la variable de bascule) est réservé à Florent.")

    # 1. Copies et dossiers parallèles.
    for s in segments:
        if re.search(r"\bgit\b.*\bworktree\s+add\b", s) and (vise_depot or "git" in s):
            refuse("créer un worktree (dossier de travail parallèle).")
        if re.search(r"\bgit\b.*\bclone\b", s) and DEPOT_RE.search(s + " " + ("" if not vise_depot else cwd)):
            refuse("cloner un dépôt de Luminose (second exemplaire du dépôt).")
        if re.search(r"^\s*(sudo\s+)?(cp|rsync|ditto|tar)\b", s):
            recursif = re.search(r"\s-[a-zA-Z]*[rRa]|\s--recursive|\s--archive|^\s*(sudo\s+)?ditto|^\s*(sudo\s+)?tar", s)
            racine = re.search(r"(gestion\.luminose\.fr|(?:/|~)luminose\.fr)/?(\.)?(\s|$|\"|')", s)
            if recursif and racine:
                refuse("copier un dépôt entier vers un autre dossier.")

    # 2. master du site = production.
    if vise_site:
        branche = branche_du_site()
        for s in segments:
            if re.search(r"\bgit\b.*\bpush\b", s):
                if re.search(r"\bmaster\b|--all\b|--mirror\b", s):
                    refuse("envoyer vers master du site, c'est publier en production.")
                # git push sans destination, depuis master : même effet.
                apres = re.sub(r".*\bpush\b", "", s)
                args = [a for a in apres.split() if not a.startswith("-")]
                if len(args) <= 1 and branche == "master":
                    refuse("git push depuis master du site, c'est publier en production.")
            if re.search(r"\bgit\b.*\b(merge|commit|cherry-pick|revert|am|rebase)\b", s) and \
               (branche == "master" or re.search(r"\b(checkout|switch)\s+master\b", cmd)):
                refuse("fusionner ou committer sur master du site, c'est préparer la production.")
            if re.search(r"update-ref\s+(refs/heads/)?master\b", s):
                refuse("déplacer master du site à la main.")
            if re.search(r"\bgh\s+pr\s+merge\b", s) or re.search(r"\bgh\s+api\b.*(merges|git/refs/heads/master)", s):
                refuse("fusionner sur GitHub vers master du site.")


if __name__ == "__main__":
    main()
