#!/usr/bin/env bash
# Build a wheelhouse on an internet-connected machine, copy it to the air-gapped server, then:
#   bash scripts/install.sh --offline ./wheelhouse [--hf] [--prod]
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=${1:-wheelhouse}; mkdir -p "$OUT"
for r in requirements.txt requirements-prod.txt requirements-hf.txt; do pip download -r "$r" -d "$OUT"; done
echo "Wheelhouse in $OUT. Models: run scripts/download_models.py on this machine and copy \$SILAS_HF_HOME to the server."
