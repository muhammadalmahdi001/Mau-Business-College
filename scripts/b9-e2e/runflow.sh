#!/usr/bin/env bash
# usage: runflow.sh <flow script path under backend/> [more...]  — resets DB, starts API, runs each flow once against a fresh DB
cd /home/claude/b8/b6
for f in "$@"; do
  bash scripts/b8-e2e/resetdb.sh >/dev/null 2>&1
  echo "=== $f"
  bash scripts/b8-e2e/withstack.sh "cd /home/claude/b8/b6/backend && DATABASE_URL=postgresql://postgres@localhost:5439/mau PRISMA_PG_ADAPTER=1 JWT_SECRET=testsecret-testsecret-testsecret-1234 npx tsx $f 2>&1 | tail -\${TAILN:-25}" 2>&1 | grep -v "agent-proxy\|fonts.g\|Allowed domains\|If a host\|Use the Read"
done
