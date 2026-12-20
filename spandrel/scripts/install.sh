#!/usr/bin/env bash
# S.I.L.A.S. installer. Usage: bash scripts/install.sh [--check] [--hf] [--prod] [--offline <wheelhouse-dir>]
set -euo pipefail
cd "$(dirname "$0")/.."
CHECK=0; HF=0; PROD=0; WHEELS=""
while [[ $# -gt 0 ]]; do case "$1" in --check) CHECK=1;; --hf) HF=1;; --prod) PROD=1;; --offline) WHEELS="$2"; shift;; *) echo "unknown option $1"; exit 2;; esac; shift; done
PY=${PYTHON:-python3}
$PY - <<'PYV' || { echo "Python >= 3.11 required"; exit 1; }
import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)
PYV
if [[ $CHECK -eq 1 ]]; then $PY -m silas.cli check-deps; exit 0; fi
[[ -d .venv ]] || $PY -m venv .venv
source .venv/bin/activate
PIPARGS=(); [[ -n "$WHEELS" ]] && PIPARGS=(--no-index --find-links "$WHEELS")
pip install "${PIPARGS[@]}" -r requirements.txt
[[ $PROD -eq 1 ]] && pip install "${PIPARGS[@]}" -r requirements-prod.txt
[[ $HF -eq 1 ]] && pip install "${PIPARGS[@]}" -r requirements-hf.txt
mkdir -p data/documents data/backups data/hf
[[ -f .env ]] || { cp .env.example .env; echo "created .env - edit secrets (python -m silas.cli genkeys)"; }
set -a; source .env; set +a
python -m silas.cli migrate
python -m silas.cli check-deps
echo "Installed. Create an admin token:  python -m silas.cli create-admin"
echo "Run all services:                 python -m silas.services.runner serve --service all"
[[ $HF -eq 1 ]] && echo "Download models:                  python scripts/download_models.py --register"
