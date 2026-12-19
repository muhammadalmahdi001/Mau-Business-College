#!/bin/sh
# Non-blank, non-comment-only lines in the files added by batch L6 (frontend only; tests counted separately).
cd "$(dirname "$0")/.." || exit 1
L6="$(cat registers/L6_FILES.txt 2>/dev/null)"
total=0
for f in $L6; do
  [ -f "$f" ] || continue
  n=$(grep -v '^[[:space:]]*$' "$f" | grep -v '^[[:space:]]*//' | wc -l)
  printf '%6d  %s\n' "$n" "$f"; total=$((total+n))
done
echo "------"; echo "$total  frontend lines (non-blank, non-comment)"
