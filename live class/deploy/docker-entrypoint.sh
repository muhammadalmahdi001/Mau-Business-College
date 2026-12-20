#!/bin/sh
# Render's disk is wiped on every deploy/restart unless a disk is attached. When PostgreSQL is the durable copy
# (LC_PG_URL + LC_PG_PRIMARY=1) bring the data file back from it before the server starts.
set -e
DATA="${LC_DATA_DIR:-/app/data}"
mkdir -p "$DATA"
if [ -n "$LC_PG_URL" ] && [ "$LC_PG_PRIMARY" = "1" ] && [ ! -s "$DATA/db.json" ]; then
  node tools/pg-restore.js "$DATA/db.json" || echo "no snapshot restored (first start, or database empty)"
fi
exec node server.js
