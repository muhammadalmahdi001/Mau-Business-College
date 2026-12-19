#!/usr/bin/env bash
# API on $API_PORT + vite dev on $WEB_PORT (proxying to the API); runs "$1" while both are up.
source "$(dirname "$0")/env.sh"; [ -n "$APP_DATABASE_URL" ] && export DATABASE_URL=$APP_DATABASE_URL
export PORT=$API_PORT NODE_ENV=development NODE_OPTIONS=--max-old-space-size=1536
pg_isready -p 5439 -q || su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /home/claude/pgdata -o '-p 5439 -c timezone=Africa/Nairobi -c max_connections=300 -c fsync=off' -l /tmp/pg.log start" >/dev/null
cd $ROOT/backend; setsid npx tsx src/index.ts >/tmp/api-$SLOT.log 2>&1 & APIPID=$!
cd $ROOT/frontend && VITE_API_PROXY=http://localhost:$API_PORT setsid npx vite --port $WEB_PORT --strictPort --host 127.0.0.1 >/tmp/vite-$SLOT.log 2>&1 & VPID=$!
for i in $(seq 1 150); do curl -sf localhost:$API_PORT/api/health >/dev/null && curl -sf localhost:$WEB_PORT/ >/dev/null && break; sleep 1; done
curl -sf localhost:$API_PORT/api/health >/dev/null && curl -sf localhost:$WEB_PORT/ >/dev/null || { echo "stack did not start"; tail -8 /tmp/api-$SLOT.log /tmp/vite-$SLOT.log; kill -- -$APIPID -$VPID 2>/dev/null; exit 1; }
bash -c "$1"; rc=$?
kill -- -$APIPID -$VPID 2>/dev/null; pkill -f "vite --port $WEB_PORT" 2>/dev/null; wait 2>/dev/null; exit $rc
