#!/bin/bash
# Construit Luminose.app et l'installe dans ~/Applications (SPEC §17).
#
# Sur le Mac seulement : une app Mac ne se construit que sur un Mac, et Cargo
# n'écrit rien dans node_modules. L'interface embarquée est celle de
# apps/manager/dist : la construire d'abord sur la VM (npm run build -w apps/manager),
# ce que ce script fait par ssh quand on lui passe --interface.
set -euo pipefail
cd "$(dirname "$0")/src-tauri"

if [[ "${1:-}" == "--interface" ]]; then
  ssh -o BatchMode=yes flornet@192.168.64.4 'cd ~/Shared/Sites/gestion.luminose.fr/apps/manager && npm run build'
fi

# Hors du dépôt : le dossier est partagé avec la VM, et des bibliothèques
# construites à travers le partage sont sorties abîmées (01/12/2026).
export CARGO_TARGET_DIR="$HOME/Library/Caches/luminose-mac-target"

# `cargo tauri build` abîme les macros procédurales avec l'éditeur de liens de
# macOS 27 ; construire puis empaqueter en deux temps passe.
cargo build --release --features tauri/custom-protocol
cargo tauri bundle
APP="$CARGO_TARGET_DIR/release/bundle/macos/Luminose.app"

# La signature « Apple Development » du Mac, s'il y en a une : le trousseau
# attache ses éléments à la signature, une signature stable évite qu'il
# redemande l'accès à chaque construction.
IDENTITE="$(security find-identity -v -p codesigning | sed -n 's/.*"\(Apple Development[^"]*\)".*/\1/p' | head -1)"
codesign --force --deep --sign "${IDENTITE:--}" "$APP"

pkill -f 'Luminose.app/Contents/MacOS/luminose' || true
rm -rf "$HOME/Applications/Luminose.app"
cp -R "$APP" "$HOME/Applications/"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$HOME/Applications/Luminose.app"
echo "Installée : ~/Applications/Luminose.app ($(du -sh "$HOME/Applications/Luminose.app" | cut -f1))"
