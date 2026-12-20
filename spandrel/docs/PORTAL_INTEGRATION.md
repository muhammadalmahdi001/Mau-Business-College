# Integration with the MAU BUSINESS COLLEGE portal

**SILAS will be fully integrated into the portal.** This document is the contract between the two systems.

## 1. Single sign-on
The portal (already authenticating the user) creates a short-lived (≤ 5 min) signed assertion and passes it to SILAS:
```json
{"iss": "mau-portal", "aud": "silas", "sub": "<portal user id>", "role": "student|trainer|staff|registrar|admin",
 "name": "...", "email": "...", "exp": 1760000000}
```
* Signature: **HS256** with the shared secret `SILAS_PORTAL_SSO_SECRET`, or **RS256** (recommended) verified with `SILAS_PORTAL_SSO_PUBLIC_KEY_PEM`. Algorithm-confusion attacks are rejected (tested).
* Roles map: learner→student, lecturer/instructor→trainer, administrator→admin; unknown roles are denied.
* Browser/widget flow: server-side portal calls `POST /api/v1/auth/portal {"assertion": "..."}` and hands the returned bearer `token` (8 h) to the front-end; or send the assertion per request in `X-MAU-Portal-Assertion`.
* First login provisions the SILAS user (stable id per portal `sub`); role changes in the portal apply at next login.

## 2. Calls the portal makes
Chat: `POST /chat/messages` (JSON) or `POST /chat/stream` (SSE events: `meta`, `sources`, `delta`, `replace`, `verification`, `done`, `error`). Conversations, search, export, sharing, feedback, memory: see `docs/API.md`. Knowledge: upload/approve/search/ask. Admin: models, providers, keys, config, health, audit. CORS origins are configured on the gateway (`create_wsgi(cors=[...])`).

## 3. Calls SILAS expects from the portal (later INTG batch)
User/role sync webhooks, course/programme/calendar feeds, notification delivery. Batch 1 needs none of these: SSO provisions users on demand.

## 4. Embedding checklist (verifies BLK-PORTAL)
1. Portal issues assertions as above; set the secret or public key in SILAS env.
2. `curl -X POST …/auth/portal -d '{"assertion":"…"}'` returns a token; `GET /me` shows the right role.
3. Register the portal origin for CORS; place SILAS behind the same TLS terminator (`/api/v1`).
4. Ingest the college's handbooks under a source with `allowed_roles` and classification; approve them as registrar.
5. Ask a policy question in the portal chat widget; confirm cited sources open the right document.

## DOC and RES (batch 3) in the MAU Business College portal

SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL. The portal calls the same `/api/v1` gateway with the user's SSO token; nothing in DOC/RES trusts a user id supplied by the browser.

* **Documents (DOC):** `POST /api/v1/doc/documents` (multipart `file`, optional `title`, `classification`) → use the returned `id` for summaries, Q&A, extraction, conversion, search, sharing and history. Share with portal roles
  (`POST …/share {principal_type:"role", principal_id:"trainer", permission:"view"}`). Confidential/restricted documents cannot be shared tenant-wide or with roles.
* **Research (RES):** `POST /api/v1/res/projects` creates a workspace; members are portal users. Sources can come from DOC documents (`…/sources/from-document`) and the knowledge base (`…/sources/from-knowledge`).
  The portal should show `GET /res/notifications` (comments, mentions, assignments, reviews) in its bell menu and render `…/gantt` and `…/timeline.ics` for supervisors.
* **Downloads:** conversion, table export, project export and archive download return `Content-Disposition: attachment` bodies; the portal should stream them rather than embed them.
* **Models:** all generation endpoints return 503 `no_model_available` until a Hugging Face model is pulled and registered (`python -m silas.cli hf-pull`); deterministic endpoints work without any model.
* **Egress:** external scholarly search is off by default (`res.external_search=false`); enabling it sends only sanitised query text to Crossref/OpenAlex.


## ANA (batch 4)

* Gateway: `ana` is mounted at `/api/v1/ana/*` (upstream `http://ana:8817`, listed in `SILAS_UPSTREAMS`; see `deploy/docker-compose.yml`). All routes require the portal SSO token and the `ana.use` permission (every role).
* Suggested portal screens: dataset upload and preview (`POST /ana/datasets`, `GET .../preview`), "analyse this dataset" (`POST .../analyse`, `GET .../plan`), chart gallery (`POST .../charts/recommend` then `POST .../charts/svg` -> `<img>`/inline SVG), a "ask your data" box (`POST .../nlq`), KPI tiles and dashboards (`/ana/kpis`, `/ana/dashboards/<id>/render`), report download (`POST /ana/reports`, `GET /ana/reports/<id>`), and a "verify this number" button (`POST /ana/runs/<id>/verify`).
* Show `result.headline` / `answer` text and the `caveats` fields next to every number; show `run_id` and `result_hash` in a details drawer so staff can cite and re-run a figure.
* Datasets belong to the user who uploaded them; share with `POST /ana/datasets/<id>/shares`. Confidential datasets are never shareable.
