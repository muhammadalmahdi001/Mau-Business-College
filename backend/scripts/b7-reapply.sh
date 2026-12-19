#!/usr/bin/env bash
# Drops every B7 table and re-applies the B7 migration SQL (development database only).
set -e
cd "$(dirname "$0")/.."
psql -q -h localhost -p "${PGPORT:-5439}" -U postgres -d "${PGDATABASE:-mau}" -c "do \$\$ declare r record; begin for r in select tablename from pg_tables where schemaname='public' and tablename like 'B7%' loop execute 'drop table \"'||r.tablename||'\" cascade'; end loop; end \$\$"
psql -q -h localhost -p "${PGPORT:-5439}" -U postgres -d "${PGDATABASE:-mau}" -v ON_ERROR_STOP=1 -f prisma/migrations/20270901110000_b7_portal_extension/migration.sql
