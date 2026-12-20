#!/bin/sh
# MAU Virtual Labs backend (Render). Runs as root only long enough to prepare /data and drop privileges.
#   1. bootstrap VBL once (first platform administrator + default institution; idempotent), as user "mau"
#   2. start the supervisor: core (VBL + VTL + gateway) as "mau", and the workbench services (NETLAB, AILAB, Terminal) as
#      separate low-privilege users that never see the platform secrets
set -eu

export MAU_MODE=production
export MAU_PYTHON=python3
export MAU_DATA_DIR="${MAU_DATA_DIR:-/data}"
export MAU_GATEWAY_HOST=0.0.0.0
export MAU_GATEWAY_PORT="${PORT:-10000}"
export MAU_TRUST_PROXY="${MAU_TRUST_PROXY:-1}"
export MAU_VERBOSE="${MAU_VERBOSE:-1}"            # mirror the core's child logs to stdout so they show in the Render log stream
export VBL_DB="${VBL_DB:-$MAU_DATA_DIR/vbl/vbl.db}"
export VBL_SECRET="${MAU_VBL_SECRET:-}"

mkdir -p "$MAU_DATA_DIR/vbl" "$MAU_DATA_DIR/vtl" "$MAU_DATA_DIR/integration" "$MAU_DATA_DIR/run" "$MAU_DATA_DIR/logs" \
         "$MAU_DATA_DIR/netlab" "$MAU_DATA_DIR/ailab" "$MAU_DATA_DIR/terminal"
# A persistent disk is mounted root-owned: give every service its own directory and keep the others out.
chown mau:mau  "$MAU_DATA_DIR/vbl" "$MAU_DATA_DIR/vtl" "$MAU_DATA_DIR/integration" "$MAU_DATA_DIR/run" "$MAU_DATA_DIR/logs"
chown lab:lab  "$MAU_DATA_DIR/netlab" "$MAU_DATA_DIR/ailab"
chown term:term "$MAU_DATA_DIR/terminal"
chown -R mau:mau "$MAU_DATA_DIR/vbl" "$MAU_DATA_DIR/vtl" "$MAU_DATA_DIR/integration" 2>/dev/null || true
chmod 711 "$MAU_DATA_DIR"
chmod 700 "$MAU_DATA_DIR/vbl" "$MAU_DATA_DIR/vtl" "$MAU_DATA_DIR/integration" "$MAU_DATA_DIR/run" "$MAU_DATA_DIR/logs" "$MAU_DATA_DIR/netlab" "$MAU_DATA_DIR/ailab" "$MAU_DATA_DIR/terminal"

cd /app/vbl/backend
setpriv --reuid=mau --regid=mau --init-groups python3 /app/deployment/render/backend/bootstrap.py
cd /app
exec node /app/deployment/render/backend/supervisor.mjs
