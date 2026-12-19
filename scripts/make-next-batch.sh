#!/bin/sh
# Rebuilds docs/NEXT_BATCH.md from the head template + the live checklist. Usage: sh scripts/make-next-batch.sh
# NOTE (A32): docs/NEXT_BATCH.md is now written by hand for the next agent — do NOT run this script unless you want to overwrite it.
[ "$1" = "--force" ] || { echo "Refusing: docs/NEXT_BATCH.md is hand-curated. Pass --force to overwrite."; exit 1; }
cd "$(dirname "$0")/.."
BLUE=$(python3 scripts/lms-checklist.py stats | head -1 | sed 's/.*Verified(blue) \([0-9]*\).*/\1/')
LEFT=$(python3 scripts/lms-checklist.py stats | head -1 | sed 's/.*Built-not-blue \([0-9]*\).*/\1/')
sed "s/__BLUE__/$BLUE/; s/__LEFT__/$LEFT/" scripts/next-batch-head.md > docs/NEXT_BATCH.md
python3 scripts/lms-checklist.py todo -n 200 | cut -c1-120 >> docs/NEXT_BATCH.md
printf "\n## Whole-checklist picture (python3 scripts/lms-checklist.py plan)\n" >> docs/NEXT_BATCH.md
python3 scripts/lms-checklist.py plan >> docs/NEXT_BATCH.md
