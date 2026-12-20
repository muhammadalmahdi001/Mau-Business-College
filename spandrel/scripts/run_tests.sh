#!/usr/bin/env bash
# Runs the full automated suite, then the register audit. Exit code != 0 on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
python -m unittest discover -s tests -t . -v 2>&1 | tail -n "${TAIL:-25}"
python scripts/verify_register.py
