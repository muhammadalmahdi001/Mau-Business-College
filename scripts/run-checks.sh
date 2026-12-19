#!/bin/sh
# One command for every cheap guard (no database, no node_modules needed beyond `npx tsx`). Prints one line per check. Usage: sh scripts/run-checks.sh
cd "$(dirname "$0")/.."
cd backend
node scripts/gen-openapi.mjs >/dev/null && node scripts/gen-route-map.mjs >/dev/null && echo "openapi + route map regenerated"
fails=0
for t in tests/lms-a30-api-guards.test tests/lms-a30-route-contract.test tests/lms-a30-schema-consistency.test tests/relative-imports.test tests/static-guards.test tests/lms-a31-*.test tests/lms-a32-*.test tests/lms-a33-*.test tests/lms-a34-*.test tests/lms-a35-*.test tests/lms-a36-*.test tests/lms-a37-*.test tests/lms-a38-*.test tests/lms-a39-*.test; do
  for f in $t.ts $t; do [ -f "$f" ] || continue
    out=$(npx --no-install tsx --test "$f" 2>&1 | grep -E "^# (pass|fail)" | tr '\n' ' ')
    echo "$f: $out"; case "$out" in *"fail 0"*) ;; *) fails=$((fails+1));; esac; done
done
node scripts/check-migrations.mjs | head -1
cd .. && python3 scripts/check-ui-api.py 2>&1 | tail -1
python3 scripts/check-ops-configs.py 2>&1 | tail -4
echo "(check-ui-api: the single known mismatch is StudentCourses hand-raise, a DELETE/POST ternary the checker reads as GET — not a bug)"
[ "$fails" = 0 ] && echo "ALL TEST FILES PASS" || echo "$fails TEST FILE(S) FAILING"
python3 scripts/audit-prisma-fields.py
