#!/usr/bin/env bash
# Reset this slot's DB (mau$SLOT on the shared Postgres, port 5439), apply every migration in order, run the seeds.
source "$(dirname "$0")/env.sh"; cd $ROOT
PGBIN=/usr/lib/postgresql/16/bin
pg_isready -p 5439 -q || su postgres -c "$PGBIN/pg_ctl -D /home/claude/pgdata -o '-p 5439 -c timezone=Africa/Nairobi -c max_connections=300 -c fsync=off' -l /tmp/pg.log start" >/dev/null; sleep 1
su postgres -c "psql -p 5439 -q -c 'drop database if exists $DBNAME' -c 'create database $DBNAME'" 2>&1 | grep -v NOTICE
fails=0
for d in $(ls backend/prisma/migrations | grep -v lock | sort); do
  f=backend/prisma/migrations/$d/migration.sql
  [ -f "$f" ] || continue
  su postgres -c "psql -p 5439 -q -v ON_ERROR_STOP=1 -d $DBNAME" < "$f" >/tmp/mig-$SLOT-$d.log 2>&1 || { echo "MIGRATION FAILED: $d"; tail -3 /tmp/mig-$SLOT-$d.log; fails=$((fails+1)); }
done
echo "slot $SLOT: migrations applied, failures=$fails"
cd backend
for s in ${SEEDS:-b4-seed b5-seed b6-seed}; do timeout 300 npx tsx scripts/$s.ts >/tmp/seed-$SLOT-$s.log 2>&1; echo "$s rc=$?"; done
