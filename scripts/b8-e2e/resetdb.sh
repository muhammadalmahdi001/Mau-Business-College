#!/usr/bin/env bash
cd /home/claude/w/b6
pg_isready -p 5439 -q || su postgres -c "$(ls -d /usr/lib/postgresql/*/bin)/pg_ctl -D /home/claude/pgdata -o '-p 5439' -l /tmp/pg.log start" >/dev/null; sleep 2
su postgres -c "psql -p 5439 -q -c 'drop database if exists mau' -c 'create database mau'"
for d in $(ls backend/prisma/migrations | grep -v lock | sort); do f=backend/prisma/migrations/$d/migration.sql; [ -f "$f" ] && su postgres -c "psql -p 5439 -q -v ON_ERROR_STOP=1 -d mau" < "$f" >/dev/null 2>&1 || true; done
cd backend; export DATABASE_URL=postgresql://postgres@localhost:5439/mau PRISMA_PG_ADAPTER=1 JWT_SECRET=testsecret-testsecret-testsecret-1234
for s in b4-seed b5-seed b6-seed; do timeout 200 npx tsx scripts/$s.ts >/tmp/seed-$s.log 2>&1; echo "$s rc=$?"; done
