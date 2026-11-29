#!/usr/bin/env bash
# Compila la app y arma dist/Retro-Messenger-linux.zip con el instalador para Linux.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="$(node -p "require('./package.json').version")-mejoras"
npm run build
npx electron-builder --linux dir --publish never -c.extraMetadata.version="$VERSION"
OUT=dist/Retro-Messenger-linux
rm -rf "$OUT" "$OUT.zip"
mkdir -p "$OUT"
cp -a dist/linux-unpacked "$OUT/app"
cp build/icon.png LICENSE scripts/linux/instalar.sh scripts/linux/desinstalar.sh scripts/linux/README.md "$OUT/"
chmod +x "$OUT"/*.sh
(cd dist && zip -qry Retro-Messenger-linux.zip Retro-Messenger-linux)
echo "Listo: dist/Retro-Messenger-linux.zip ($VERSION)"
