# Deployment Guide

Requirements: Node.js >= 22.5, Python >= 3.10, `pip install -r vbl/backend/requirements-security.txt` (cryptography; required in production). No npm install is needed (zero dependencies).

## A. Try it (demo mode, 1 minute)
```
node launcher/platform.mjs start          # or: npm start
open http://127.0.0.1:8080/               # sign in once; both labs open signed in
```
Demo VBL is **in-memory** with throw-away secrets. Accounts (password `Str0ngPassw0rd`): `student@`, `trainer@`, `assessor@`, `admin@`, `root@demo.test`. Individual targets: `start vbl|vtl|gateway`. `status`, `stop` (or Ctrl-C) shut down gateway, VTL, VBL in that order. Logs: `data/logs/*.log`; set `MAU_VERBOSE=1` to mirror them.

## B. Production (single host, one origin such as `https://vbl.mau.ac.ke`)
1. `cp .env.example .env`; set `MAU_MODE=production`, `MAU_PUBLIC_URL=https://vbl.mau.ac.ke`, and every secret to 32+ random characters (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Generate `VBL_DATA_KEY` with `cd vbl/backend && python3 -c "from vbl.crypto import generate_key; print(generate_key())"`. **Back the key up separately; losing it loses sealed secrets.**
2. First administrator (uses VBL's own `bootstrap_platform_admin`):
   `cd vbl/backend && set -a && . ../../.env && set +a && VBL_SECRET=$MAU_VBL_SECRET python3 ../../deployment/scripts/bootstrap-platform-admin.py you@mau.ac.ke "Your Name"`
3. `node launcher/platform.mjs start all --mode production` (starts VBL on a SQLite file, VTL with `VTL_BASE_PATH=/vtl`, VBL's webhook worker, then the gateway). It refuses to start if a secret is missing or short.
4. Put nginx in front (`deployment/reverse-proxy/nginx.conf`: TLS, WebSocket upgrade, overwritten `X-Forwarded-For`). Bind the gateway to loopback; never expose ports 8000/4100.
5. Create the institution and users in VBL as usual, then give each person their registration number, cohort and programme: `PUT /api/v1/integration/identities`, and push VTL rosters with `POST /api/v1/integration/provision/vtl`.
6. (Optional, for VBL -> gateway event ingest) as institution admin create a VBL webhook subscription whose URL is `https://vbl.mau.ac.ke/api/v1/integration/ingest/vbl` (VBL requires https and a public host), then as platform admin `PUT /api/v1/integration/ingest/vbl-secret` with the `whsec_...` value VBL showed once and the institution id/code.
7. Subscribers (e.g. the future portal) register via `POST /api/v1/integration/subscriptions`; publishers sign with the `MAU_EVENT_SECRET_*` for their source.

Health: `/health/live` (process), `/health/ready` (503 only if both labs are down), `/health/services`, `/health/integration`. Alert on `degraded` and on `dead-letters`.

## C. Docker Compose (written, **not executed here**)
`docker compose config` then `docker compose up --build` with the variables from `.env`. Only the gateway publishes (`127.0.0.1:8080`); VBL and VTL sit on an internal network. Volumes: `vbl-data`, `vtl-data`, `gateway-data`. Compose requires `MAU_VTL_DEV_PASSWORD` (random) so VTL's dev accounts are unusable.

## D. Independent deployment
Each subsystem still runs alone exactly as its own README says (`vbl/README.md`, `vtl/README.md`; VTL alone: `node core/server.mjs`; a single VTL feature alone: `node core/standalone.mjs <ID> <port>`). The gateway tolerates either being absent (503 for that one only).

## E. Operations
* **Backups:** VBL: its own backup tooling/`VBL_DB`; VTL: `VTL_DATA` directory; gateway: `sqlite3 integration.db ".backup file"` while running (WAL mode). Back up all three together.
* **Other VBL workers** (`email_worker.py`, `sync_worker.py`, `sis_worker.py`) are not started by the launcher; run them as separate services if those features are configured.
* **Secret rotation:** change `.env`, restart. Rotating `MAU_VTL_PORTAL_JWT_SECRET` invalidates nothing already issued (VTL tokens are signed by VTL_SECRET); rotating `MAU_VTL_SECRET` signs everyone out of VTL.
* **Upgrades:** replace `vbl/` or `vtl/` with a newer original archive, run `npm run test:regression` and `npm test`.
* **Ports:** `MAU_GATEWAY_PORT` 8080, `MAU_VBL_PORT` 8000, `MAU_VTL_PORT` 4100.
* **Disable the injected nav shell:** `MAU_SHELL_INJECT=0`.
