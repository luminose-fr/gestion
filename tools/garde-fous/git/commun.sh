# Fonctions partagées des crochets git de Luminose (gestion et site).
# Un seul jeu de crochets sert les deux dépôts : installer.sh les relie dans .git/hooks de chacun.
# Né de la rétro-analyse du 19/12/2026. Contourner : réservé à Florent (GARDE_FOUS_BASCULE=1).

refuse() {
  printf '\n\033[1;31mREFUSÉ par le garde-fou Luminose :\033[0m %s\n' "$1" >&2
  printf 'Un seul dossier par projet ; master du site = production (accord écrit de Florent).\n\n' >&2
  exit 1
}

est_site() { git config --get remote.origin.url 2>/dev/null | grep -q 'luminose-fr.github.io'; }

# Le dossier de travail est-il le dossier principal (Mac : ~/Sites/X, VM : ~/Shared/Sites/X) ?
dossier_principal() {
  local haut; haut="$(git rev-parse --show-toplevel 2>/dev/null)"
  case "$haut" in
    */Sites/gestion.luminose.fr|*/Sites/luminose.fr) return 0 ;;
  esac
  return 1
}

# Exception écrite : l'arbre de LuminoseApp/construire.sh, qui embarque `main` de gestion
# dans l'app Mac (SPEC §17). Il ne commite jamais.
arbre_autorise() {
  case "$(git rev-parse --show-toplevel 2>/dev/null)" in
    */Sites/LuminoseApp/console) return 0 ;;
  esac
  return 1
}

bascule() { [ "${GARDE_FOUS_BASCULE:-}" = "1" ]; }
