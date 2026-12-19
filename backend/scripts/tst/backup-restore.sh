#!/bin/sh
# A46 TST022 — backup restoration drill. Dumps SOURCE_DB, restores into a scratch database, compares row counts for every table.
# Usage: PGHOST=... PGUSER=... PGPASSWORD=... sh scripts/tst/backup-restore.sh SOURCE_DB   (prints JSON; exit 1 on mismatch)
set -e; SRC=${1:?source database}; SCRATCH="restore_check_$$"; F=$(mktemp /tmp/dump.XXXXXX)
pg_dump -Fc "$SRC" > "$F"; pg_restore --list "$F" > /dev/null
psql -q -d postgres -c "CREATE DATABASE $SCRATCH" ; pg_restore --no-owner -d "$SCRATCH" "$F"
count() { psql -At -d "$1" -c "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1" | while read t; do echo "$t $(psql -At -d "$1" -c "SELECT count(*) FROM \"$t\"")"; done; }
count "$SRC" > "$F.src"; count "$SCRATCH" > "$F.dst"; psql -q -d postgres -c "DROP DATABASE $SCRATCH"
python3 - "$F.src" "$F.dst" <<'P'
import json,sys
r=lambda p:{l.split()[0]:int(l.split()[1]) for l in open(p) if l.strip()}
a,b=r(sys.argv[1]),r(sys.argv[2]); bad=[t for t in a if b.get(t)!=a[t]]
print(json.dumps({"tables":len(a),"mismatched":bad,"tests":len(a),"failed":len(bad)})); sys.exit(1 if bad else 0)
P
rm -f "$F" "$F.src" "$F.dst"
