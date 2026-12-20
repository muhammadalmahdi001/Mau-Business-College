#!/bin/sh
# MAU Virtual Labs backend (Render): bootstrap VBL once, then run the platform launcher in production mode.
# One container, three supervised processes: VBL (Python, 127.0.0.1:8000), VTL (Node, 127.0.0.1:4100) and the
# integration gateway (Node, 0.0.0.0:$PORT). Only the gateway is reachable from outside.
set -eu

export MAU_MODE=production
export MAU_PYTHON=python3
export MAU_DATA_DIR="${MAU_DATA_DIR:-/data}"
export MAU_GATEWAY_HOST=0.0.0.0
export MAU_GATEWAY_PORT="${PORT:-10000}"
export MAU_TRUST_PROXY="${MAU_TRUST_PROXY:-1}"
export MAU_VERBOSE="${MAU_VERBOSE:-1}"            # mirror the child logs to stdout so they show in the Render log stream
export VBL_DB="${VBL_DB:-$MAU_DATA_DIR/vbl/vbl.db}"
export VBL_SECRET="${MAU_VBL_SECRET:-}"

mkdir -p "$MAU_DATA_DIR/vbl" "$MAU_DATA_DIR/vtl" "$MAU_DATA_DIR/integration" "$MAU_DATA_DIR/run" "$MAU_DATA_DIR/logs"
# A persistent disk is mounted root-owned: fix ownership, then drop privileges for everything that follows.
chown -R mau:mau "$MAU_DATA_DIR" 2>/dev/null || true
run() { setpriv --reuid=mau --regid=mau --init-groups "$@"; }

cd /app/vbl/backend
run python3 /app/deployment/render/backend/bootstrap.py
cd /app
exec setpriv --reuid=mau --regid=mau --init-groups node launcher/platform.mjs start all --mode production
