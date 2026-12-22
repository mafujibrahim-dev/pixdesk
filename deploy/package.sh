#!/bin/bash
# Packs a finished build (BUILD_STANDALONE=1 pnpm build) into dist/release.tar.gz + .sha256.
# Usage: deploy/package.sh <release name>
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="${1:?release name}"
BUILD="${NEXT_DIST_DIR:-.next}"
[[ "$NAME" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || { echo "bad release name: $NAME"; exit 1; }
OUT=dist/release
rm -rf dist && mkdir -p "$OUT"

cp -r "$BUILD/standalone/." "$OUT/"
mkdir -p "$OUT/$BUILD" && cp -r "$BUILD/static" "$OUT/$BUILD/static"
cp -r public assets drizzle "$OUT/"
printf '%s\n' "$NAME" > "$OUT/RELEASE"
printf '{"release":"%s"}\n' "$NAME" > "$OUT/public/release.json"
node_modules/.bin/esbuild scripts/release-migrate.ts --bundle --platform=node --format=cjs \
  --target=node22 --log-level=warning --outfile="$OUT/migrate.cjs"

# Next copies .env files into a standalone build. None may ever be in a release.
find "$OUT" -name '.env*' -not -path '*/node_modules/*' -delete
if find "$OUT" -name '*.node' | grep -q .; then echo "compiled files in the release:"; find "$OUT" -name '*.node'; exit 1; fi
if find "$OUT" -type l | grep -q .; then echo "links in the release (install with node-linker=hoisted)"; exit 1; fi
for f in server.js migrate.cjs RELEASE public/release.json drizzle/meta/_journal.json assets/fonts "$BUILD/static"; do
  [ -e "$OUT/$f" ] || { echo "missing in the release: $f"; exit 1; }
done

tar -czf dist/release.tar.gz -C "$OUT" .
(cd dist && sha256sum release.tar.gz > release.tar.gz.sha256)
echo "packed $NAME: $(du -sh "$OUT" | cut -f1) unpacked, $(du -h dist/release.tar.gz | cut -f1) to upload"
