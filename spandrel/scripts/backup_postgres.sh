#!/usr/bin/env bash
# Nightly PostgreSQL backup with retention. Needs pg_dump and SILAS_DATABASE_URL.
set -euo pipefail
DIR=${SILAS_BACKUP_DIR:-data/backups}; KEEP=${KEEP:-14}; mkdir -p "$DIR"
F="$DIR/silas_pg_$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --format=custom --file="$F" "$SILAS_DATABASE_URL"
sha256sum "$F" > "$F.sha256"
ls -1t "$DIR"/silas_pg_*.dump | tail -n +$((KEEP+1)) | xargs -r rm -f
echo "backup written: $F"
