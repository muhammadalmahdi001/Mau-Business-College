#!/usr/bin/env bash
# usage: withapi.sh "<command to run while API is up>"
cd /home/claude/w/b6/backend
export DATABASE_URL=postgresql://postgres@localhost:5439/mau PRISMA_PG_ADAPTER=1 JWT_SECRET=testsecret-testsecret-testsecret-1234 PORT=4040 NODE_ENV=development BASE=http://localhost:4040 API=http://localhost:4040
pg_isready -p 5439 -q || su postgres -c "$(ls -d /usr/lib/postgresql/*/bin)/pg_ctl -D /home/claude/pgdata -o '-p 5439' -l /tmp/pg.log start" >/dev/null
npx tsx src/index.ts >/tmp/api.log 2>&1 &
APIPID=$!
for i in $(seq 1 60); do curl -sf localhost:4040/api/health >/dev/null && break; sleep 1; done
curl -sf localhost:4040/api/health >/dev/null || { echo "API did not start"; tail -20 /tmp/api.log; kill $APIPID; exit 1; }
bash -c "$1"
rc=$?
kill $APIPID 2>/dev/null; wait $APIPID 2>/dev/null
exit $rc
