#!/usr/bin/env bash
# B4: type-check a list of backend files (and everything they import) against the installed Prisma client, with a big heap.
# The whole backend (1,000+ models) is too large for a default Node heap, so check by slice:
#   scripts/b4-typecheck.sh src/routes/registry-b4-*.ts src/lib/b4-*.ts
# Run scripts/b4-runtime-generate.sh first whenever schema.prisma changes.
set -euo pipefail
cd "$(dirname "$0")/.."
cfg="$(mktemp -p . tsconfig.b4check.XXXXXX.json)"
trap 'rm -f "$cfg"' EXIT
python3 -I - "$cfg" "$@" <<'P'
import json, sys
cfg, files = sys.argv[1], sys.argv[2:]
json.dump({"extends": "./tsconfig.json", "compilerOptions": {"noEmit": True, "incremental": False}, "include": [], "files": files}, open(cfg, "w"))
P
NODE_OPTIONS="--max-old-space-size=${HEAP:-5000}" npx tsc -p "$cfg"
