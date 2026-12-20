#!/usr/bin/env bash
# Consistent copy of the data directory. The server keeps a journal that is append-only, so a copy taken while it runs is usable, but a
# snapshot is cleaner: this script asks for a compaction-free copy by copying the journal and snapshot files first, then the blobs.
#   POE_DATA_DIR=/var/lib/poe BACKUP_DIR=/var/backups/poe KEEP=14 ./bin/backup.sh
set -euo pipefail
DATA="${POE_DATA_DIR:-./data}"; DEST="${BACKUP_DIR:-./backups}"; KEEP="${KEEP:-14}"
[ -d "$DATA" ] || { echo "data directory $DATA not found" >&2; exit 2; }
mkdir -p "$DEST"; STAMP="$(date -u +%Y%m%dT%H%M%SZ)"; OUT="$DEST/poe-$STAMP.tar.gz"; TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
# State files first (small, changes often), evidence files second (large, written once, never modified).
mkdir -p "$TMP/poe-$STAMP"
for f in "$DATA"/*; do case "$(basename "$f")" in blobs|LOCK|*.lock) ;; *) cp -a "$f" "$TMP/poe-$STAMP/";; esac; done
[ -d "$DATA/blobs" ] && cp -a "$DATA/blobs" "$TMP/poe-$STAMP/blobs"
tar -C "$TMP" -czf "$OUT.partial" "poe-$STAMP"; mv "$OUT.partial" "$OUT"
# Prove the archive can be read before trusting it.
tar -tzf "$OUT" > /dev/null || { echo "backup archive is unreadable" >&2; rm -f "$OUT"; exit 1; }
SIZE="$(du -h "$OUT" | cut -f1)"; echo "backup written: $OUT ($SIZE)"
# Keep the newest $KEEP archives.
ls -1t "$DEST"/poe-*.tar.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f
