#!/bin/sh
# A44 — proves the whole migration chain on a real PostgreSQL and that the result matches schema.prisma.
# Needs PostgreSQL: `apt-get update && apt-get install -y --no-install-recommends postgresql` then `service postgresql start`.
# Usage (as root in the build sandbox): sh scripts/check-db-chain.sh
cd "$(dirname "$0")/.." || exit 1
DB=${1:-chaintest}
su postgres -c "psql -q -c 'DROP DATABASE IF EXISTS $DB' -c 'CREATE DATABASE $DB'" || exit 1
ok=0; fail=0
for d in $(ls backend/prisma/migrations | grep -v lock | sort); do
  f=backend/prisma/migrations/$d/migration.sql; [ -f "$f" ] || continue
  if su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB" < "$f" > /tmp/mig.out 2>&1; then ok=$((ok+1)); else fail=$((fail+1)); echo "FAILED $d"; grep -v NOTICE /tmp/mig.out | head -3; fi
done
echo "migrations applied=$ok failed=$fail"
su postgres -c "python3 scripts/compare-schema-db.py $DB"; rc=$?
[ "$fail" = 0 ] && [ "$rc" = 0 ] && echo "DB CHAIN OK" || { echo "DB CHAIN PROBLEM"; exit 1; }
