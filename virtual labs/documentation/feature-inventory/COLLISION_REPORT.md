# Collision Report (produced before any file was placed)

Computed from the two extracted archives (`virtual-business-lab-batch57.zip`: 307 files; `vtl-batch6.zip`: 535 files), not assumed.

| Check | Finding | Resolution |
|---|---|---|
| Filename collisions (same relative path) | `README.md` only | Each stays in its own subsystem root (`vbl/README.md`, `vtl/README.md`); a new root `README.md` documents the platform. |
| Same basename, different directory | `README.md`, `app.js`, `index.html` | No collision: VBL's are under `vbl/backend/vbl/static/app/` (served at `/app/...`), VTL's under `vtl/web/` (served at `/vtl/...`). |
| Python module imports vs Node modules | Different runtimes, no shared import space | Nothing to resolve. |
| Environment variables | VBL reads `VBL_*` plus unprefixed `PORTAL_SSO_SECRET`, `PORTAL_WEBHOOK_SECRET`, `PORTAL_WEBHOOK_URL`; VTL reads `VTL_*` plus generic `PORT`, `NODE_ENV`. | The launcher gives each process only its own variables (`PORT` is set per process; VBL's `PORTAL_*` are not passed to VTL). New platform variables are all `MAU_*`. Compose sets them per service. |
| Port collisions | VBL default 8000, VTL default 4100, gateway 8080 | None; all configurable (`MAU_*_PORT`). |
| Route collisions | 708 VBL route templates checked against gateway-owned prefixes (`/platform`, `/health`, `/vtl`, `/vbl`, `/api/v1/integration`, `/api/v1/vbl`, `/api/v1/vtl`) | **0 collisions.** VBL's only non-`/api/v1` routes are `/app`, `/app/{asset}`, `/lab`, `/integration/v1/*`; they keep their original paths. |
| CSS collisions | VBL `app.css`, VTL `styles.css`: different pages, never loaded together | Injected shell uses its own `mau-*` class prefix in `/platform/shell.css`. |
| JavaScript global collisions | Each frontend is an ES module app | Shell defines one guard global `window.__mauShell`, nothing else. |
| Dependency conflicts | VTL: zero dependencies (Node >= 20). VBL: Python stdlib; optional `cryptography` (required in production) and PDF extras. Gateway: zero third-party packages, needs Node >= 22.5 (`node:sqlite`). | Dependency sets stay separate; Docker images are separate per runtime. |
| Database configuration | VBL: SQLite via `VBL_DB`; VTL: JSON store via `VTL_DATA`; gateway: its own SQLite via `MAU_INTEGRATION_DB` | Three separate paths under `data/`; no schema is shared or merged. |
| Workers and schedulers | VBL has separate worker scripts (`webhook_worker`, `email_worker`, `sync_worker`, `sis_worker`); VTL runs an in-process autopilot (`VTL_AUTOPILOT`) | No conflicts. Launcher starts VBL's webhook worker in production (needed to push events to the gateway). Other VBL workers are optional and documented in the deployment guide. |

## Version-labelling notes (unmodified upstream)

* The uploaded VTL archive is **Batch 6** (`package.json` version `6.0.0-batch6`; README "Batch 6"). The brief names `vtl-batch5.zip`; the batch-6 archive was used because that is what was supplied. `vtl/core/app.mjs` still exports `VERSION = '5.0.0-batch5'`, so `/api/v1/system/status` reports that string. This was left untouched (INT preservation rule).
* VBL's README states test files from batches before 44 are not in this copy; the 305 tests present are what exists.
