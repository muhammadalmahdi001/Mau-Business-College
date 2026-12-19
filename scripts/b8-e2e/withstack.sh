#!/usr/bin/env bash
# API on 4040 + vite dev on 5173 (proxying to API); runs $1 while both are up
cd /home/claude/w/b6/backend
export DATABASE_URL=postgresql://postgres@localhost:5439/mau PRISMA_PG_ADAPTER=1 JWT_SECRET=testsecret-testsecret-testsecret-1234 PORT=4040 NODE_ENV=development
pg_isready -p 5439 -q || su postgres -c "$(ls -d /usr/lib/postgresql/*/bin)/pg_ctl -D /home/claude/pgdata -o '-p 5439' -l /tmp/pg.log start" >/dev/null
npx tsx src/index.ts >/tmp/api.log 2>&1 & APIPID=$!
cd ../frontend && VITE_API_PROXY=http://localhost:4040 npx vite --port 5173 --host 127.0.0.1 >/tmp/vite.log 2>&1 & VPID=$!
for i in $(seq 1 90); do curl -sf localhost:4040/api/health >/dev/null && curl -sf localhost:5173/ >/dev/null && break; sleep 1; done
curl -sf localhost:4040/api/health >/dev/null && curl -sf localhost:5173/ >/dev/null || { echo "stack did not start"; tail -5 /tmp/api.log /tmp/vite.log; kill $APIPID $VPID; exit 1; }
bash -c "$1"; rc=$?
kill $APIPID $VPID 2>/dev/null; wait 2>/dev/null; exit $rc
