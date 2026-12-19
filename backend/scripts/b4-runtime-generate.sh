#!/usr/bin/env bash
# B4: generate an ENGINE-LESS Prisma client (Prisma >= 6.16, engineType="client") so the app can run against
# a real PostgreSQL where binaries.prisma.sh is blocked. Needs: npm i prisma@6.19.0 @prisma/client@6.19.0
# @prisma/adapter-pg@6.19.0 pg (not in package.json; the repo still pins 5.22 for normal deployments).
# Run the app with PRISMA_PG_ADAPTER=1 DATABASE_URL=postgresql://... .
set -euo pipefail
cd "$(dirname "$0")/.."
stub="$(mktemp -d)/stub"; printf '#!/bin/sh\nexit 0\n' > "$stub"; chmod +x "$stub"
export PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 PRISMA_QUERY_ENGINE_LIBRARY="$stub" PRISMA_SCHEMA_ENGINE_BINARY="$stub" PRISMA_QUERY_ENGINE_BINARY="$stub"
schema="prisma/.scratch-runtime.prisma"
python3 -I - "$schema" <<'P'
import sys
s=open("prisma/schema.prisma").read()
s=s.replace('provider = "prisma-client-js"','provider = "prisma-client-js"\n  engineType = "client"',1)
open(sys.argv[1],"w").write(s)
P
npx prisma generate --schema "$schema"
rm -f "$schema"
