#!/bin/bash
# Construit Luminose.app et l'installe dans ~/Applications (SPEC §17.1).
# Sur le Mac seulement : une app Mac ne se construit pas sur la VM, et SwiftPM
# n'écrit rien dans node_modules.
#
#   ./construire.sh            construit, signe, installe
#   ./construire.sh --sans-installer
set -euo pipefail
cd "$(dirname "$0")"

swift build -c release --arch arm64
BIN="$(swift build -c release --arch arm64 --show-bin-path)/LuminoseMac"

APP="construit/Luminose.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/Luminose"
cp Info.plist "$APP/Contents/Info.plist"

# La signature « Apple Development » du Mac, s'il y en a une : le trousseau
# attache ses éléments à la signature, et une signature stable évite qu'il
# redemande l'accès à chaque construction. Sinon, une signature locale.
IDENTITE="$(security find-identity -v -p codesigning | sed -n 's/.*"\(Apple Development[^"]*\)".*/\1/p' | head -1)"
codesign --force --options runtime --sign "${IDENTITE:--}" "$APP"
echo "Signée : ${IDENTITE:-signature locale}"

if [[ "${1:-}" != "--sans-installer" ]]; then
  mkdir -p "$HOME/Applications"
  rm -rf "$HOME/Applications/Luminose.app"
  cp -R "$APP" "$HOME/Applications/"
  echo "Installée : ~/Applications/Luminose.app"
fi
