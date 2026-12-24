#!/usr/bin/env bash
# Rebuilds web/vendor/ (three.js and Rapier as single ES modules) and the
# display font. Only needed to update them; the results are committed so
# that building the game needs nothing but Go.
set -euo pipefail
cd "$(dirname "$0")"
[ -d node_modules ] || npm install --no-fund --no-audit
out=../web/vendor
mkdir -p "$out"
npx esbuild ./three-entry.js --bundle --minify --format=esm --legal-comments=eof --outfile="$out/three.js"
npx esbuild ./node_modules/@dimforge/rapier3d-compat --bundle --minify --format=esm --outfile="$out/rapier.js"
cp node_modules/three/LICENSE "$out/LICENSE-three.txt"
cp node_modules/@dimforge/rapier3d-compat/LICENSE "$out/LICENSE-rapier.txt"
cp node_modules/@fontsource/lilita-one/files/lilita-one-latin{,-ext}-400-normal.woff2 ../web/fonts/
cp node_modules/@fontsource/lilita-one/LICENSE ../web/fonts/OFL-LilitaOne.txt
