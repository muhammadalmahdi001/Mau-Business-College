# MAU Virtual Labs on Render (separate backend and frontend)

Two Docker web services, both built from the `virtual labs` directory (Render root directory `virtual labs`):

| Service | Dockerfile | What it is |
|---|---|---|
| `mau-virtual-labs-api` (backend) | `deployment/render/backend/Dockerfile` | VBL (Python) + VTL (Node) + integration gateway, supervised by `launcher/platform.mjs` in production mode. Only the gateway listens publicly. `entrypoint.sh` runs `bootstrap.py` first (first platform administrator + default institution, idempotent). Health check: `/health/live`. |
| `mau-virtual-labs-web` (frontend) | `deployment/render/frontend/Dockerfile` | nginx: serves the MAU labs shell (`integration/gateway/public`) and reverse-proxies `/app`, `/lab`, `/vtl/`, `/api/`, `/integration/`, `/health/` to the backend, so the browser sees one origin. Health check: `/platform/healthz.txt`. |

Users and the main portal only ever use the **frontend** URL.

The repository-root `render.yaml` declares these existing service names and sets them to deploy from `main` after CI checks pass. Changes under `virtual labs/` trigger both services; unrelated LMS-only changes do not. If the VTL services are not yet managed by the Blueprint, sync it and adopt the existing matching services rather than creating duplicates; keep Blueprint auto-sync enabled. Their environment secrets and disk configuration remain Render-side settings and are not stored in this file.

## How the main portal connects
1. A student or trainer clicks **Open the Virtual Labs** (portal pages *Virtual Business Lab*).
2. The portal API (`POST /api/integration/v1/sso/assertion`) signs a 60-second assertion with `PORTAL_SSO_SECRET`.
3. The browser opens `<frontend>/platform/#assertion=…`; the gateway verifies it (`MAU_LOGIN_MODE=both`), VBL burns the one-time nonce, and the person is signed in to **both** labs.
4. Lab results flow back to the portal through VBL's webhook worker (`PORTAL_WEBHOOK_URL`, `VBL_WEBHOOK_SECRET`) and the portal's outbox (`VBL_INTEGRATION_URL`, `PORTAL_WEBHOOK_SECRET`).

## Environment
Backend (`mau-virtual-labs-api`): `MAU_PUBLIC_URL` (frontend https origin), `MAU_PORTAL_URL`, `MAU_LOGIN_MODE=both`, `MAU_PORTAL_SSO_SECRET` (= portal `PORTAL_SSO_SECRET`), `PORTAL_WEBHOOK_SECRET` and `VBL_WEBHOOK_SECRET` (= the portal's), `PORTAL_WEBHOOK_URL=<portal api>/api/integration/v1/webhooks/vbl`, `MAU_VBL_WORKERS=webhooks,sync`, `VBL_DEFAULT_INSTITUTION_CODE`, `MAU_BOOTSTRAP_EMAIL`, `MAU_BOOTSTRAP_PASSWORD`, `VBL_DATA_KEY`, and these random 32+ character secrets: `MAU_VBL_SECRET`, `MAU_VTL_SECRET`, `MAU_VTL_PORTAL_JWT_SECRET`, `MAU_VTL_PORTAL_SECRET`, `MAU_EVENT_SECRET_VBL|VTL|PORTAL`, `MAU_VBL_WEBHOOK_SECRET`. Optional: `MAU_SECRETS_KEY` (encrypt stored webhook secrets). Full list: `documentation/deployment/ENVIRONMENT_REFERENCE.md`.

Frontend (`mau-virtual-labs-web`): `LABS_API_UPSTREAM` (backend host, no scheme), `LABS_API_SCHEME=https`, `MAU_PORTAL_URL`.

Main portal API: `VBL_PUBLIC_URL` and `VBL_INTEGRATION_URL` (= the labs frontend origin), `PORTAL_SSO_SECRET`, `PORTAL_WEBHOOK_SECRET`, `VBL_WEBHOOK_SECRET`.

## Data persistence (important)
The labs keep SQLite databases under `MAU_DATA_DIR` (`/data`). On a plan **without a persistent disk** that directory is wiped on every restart, redeploy and free-plan spin-down: users and lab work are lost, and the bootstrap recreates only the administrator and the institution. For real use, move the backend to a paid plan and attach a disk mounted at `/data`; nothing else changes. Back up `VBL_DATA_KEY` separately.

## Known limits
* Trainers must already be mapped in VBL (portal `staff.assigned` event) before portal sign-in works for them; students are provisioned on first sign-in.
* Not run here: Docker builds themselves (the entrypoint, bootstrap, gateway and nginx config were run directly), VTL WebSocket traffic through nginx, and any load testing.
