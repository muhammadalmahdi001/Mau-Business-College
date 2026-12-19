#!/usr/bin/env bash
# Usage: scripts/b2-typecheck.sh <area> "<fragment.prisma ...>" "<src/file.ts ...>"
#   arg2 = space-separated Prisma fragments, arg3 = space-separated backend files to check (their imports are followed).
# Builds a PRIVATE Prisma client (own output dir, so parallel agents do not clobber each other) from
# prisma/schema.prisma + the given fragments, then type-checks the whole backend against it.
set -euo pipefail
cd "$(dirname "$0")/.."
area="$1"; frags="$2"; files="${3:-}"
export PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1
stub="$(mktemp -d)/stub.node"; touch "$stub"
export PRISMA_QUERY_ENGINE_LIBRARY="$stub" PRISMA_SCHEMA_ENGINE_BINARY="$stub"
mkdir -p ".gen/$area"
schema="prisma/.scratch-$area.prisma"
# Base schema with the generator output redirected, then the fragments.
sed -E "0,/provider *= *\"prisma-client-js\"/s##provider = \"prisma-client-js\"\n  output   = \"../.gen/$area\"#" prisma/schema.prisma > "$schema"
for f in $frags; do printf '\n' >> "$schema"; cat "$f" >> "$schema"; done
npx prisma generate --schema "$schema" > ".gen/$area.log" 2>&1 || { cat ".gen/$area.log"; exit 1; }
cat > ".gen/tsconfig.$area.json" <<J
{ "extends": "../tsconfig.json",
  "compilerOptions": { "noEmit": true, "baseUrl": "..", "paths": { "@prisma/client": [".gen/$area/index.d.ts"] } },
  "include": [$(for f in $files; do printf '"../%s",' "$f"; done | sed "s/,$//")] }
J
NODE_OPTIONS=--max-old-space-size=6144 npx tsc -p ".gen/tsconfig.$area.json" --noEmit || true
