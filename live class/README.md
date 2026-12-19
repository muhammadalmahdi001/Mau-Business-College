# MAU Business College Live Class — Batch 3 (includes batches 1 and 2)

Batch 10 notes: see BATCH10.md (`npm run smoke10`).

Zero-dependency Node (>=20) subsystem. Own server, own data store, own audit ledger, simulated portal for local development.

    npm start            # http://localhost:4300  (demo IDs TR001, TR002, ADM001, AUD001, ST001-ST030, password demo123)
    npm run smoke        # end-to-end backend smoke test (boots on a temp dir)
    npm run register     # regenerates REGISTER.html + registry/features.json

Open `REGISTER.html` for the green / yellow / blank register (also in the app under "Feature register").
Green = code exists, yellow = partial, blank = not built. Nothing is marked VERIFIED: only `tools/smoke.js` has run.

## Layout
- `src/core` — HTTP router, JSON store, loader (refuses duplicate feature codes), config
- `src/services/*.js` — one file per service; each declares the LC codes it owns and registers its own routes
- `frontend/` — vanilla ES-module SPA; `views/` pages, `panels/` classroom tabs, all wired to `/api/v1/*`
- `data/` (created at runtime) — db.json, ledger/, anchor/, keys/, recordings/, materials/, outbox/ (git-ignored)

## Key honest limits
- Single Node process: seat admission is race-safe because it is a synchronous critical section; multi-instance needs a DB lock (LC-005/087 partial).
- Media is browser WebRTC mesh with server signaling; no SFU, not load-tested at 21, TURN not provided (set LC_TURN_URL/USER/PASS).
- Recording is composited in the trainer's browser (MediaRecorder) and uploaded in checksummed chunks; no server recording worker. Files are not encrypted at rest.
- Audit ledger: hash chain + ed25519-signed checkpoints, keys are local files, anchor dir is on the same host unless LC_ANCHOR_DIR points elsewhere. A fully privileged host admin can still rewrite everything.
- Portal adapter is simulated (`src/services/b01-portal-adapter.js`); the HTTP adapter to the real portal is not built.
- Malware scan is signature/header screening only. Email is a simulated outbox file. No WebSocket, PDF export, transcripts/captions, data-subject workflows, SSO, or load/DR tests yet.
- Browser UI was syntax-checked only; camera/mic/screen-share/recording were not exercised on real devices.

## Added in batch 2
Quiz engine (timed, autosave, auto-submit), quick checks, captions/transcripts (WebVTT upload, search, correction), incidents, class-end checklist, class audit view, privileged-access logging, chat export, library links, data-subject requests, compliance register, evidence export with custody log, break-glass/second-approver access (admins no longer have standing recording access), integration API (service key, replay authz, attendance export, timetable import with conflict detection), signed portal event outbox with retries/reconcile, TOTP MFA, encrypted backups + restore test, measured service objectives, schema migrations, Dockerfile/.env.example, offline `tools/verify-ledger.js`.
Still not built: ASR captions, WebSocket, PDF export, SSO, real portal adapter, at-rest encryption of recordings/materials, SFU, load/DR drills, redaction/watermarking, whiteboard-over-PDF annotation, notification channels beyond portal/email-sim.

## Batch 3
See `BATCH3.md` (conventions, limits) and `REGISTER.html` (green/yellow/blank register). Run `npm start`, `npm run smoke`, `npm run smoke3`, `npm run register`.


## Batch 4
112 more single-purpose services (`src/services/b4`), a portal embed SDK (`integration/portal-sdk`, JS/TS/TSX/JSX) and `npm run smoke4`. See BATCH4.md for the index, limits and test status, NEXT_BATCH.md for what to do next, REGISTER.html for the green/yellow/blank register.

119 more single-purpose services (`src/services/b5`), two new live modules and `npm run smoke5`. See BATCH5.md for the index, limits, black-box test list and test status, NEXT_BATCH.md for what to do next, REGISTER.html for the green/yellow/black/blank register.

## Batch 6
See BATCH6.md. `npm run smoke6` runs the batch 6 checks; `npm run register` rebuilds REGISTER.html.


## Batch 7
See BATCH7.md (107 features, 17 black boxes to test in a browser/on a phone/against outside services). Run `npm run smoke7`.

## Batch 8
122 more features (B8-001…B8-122): scheduling checks, attendance, assessment, live-class, communications, reports, security, operations and in-browser helpers. See BATCH8.md and REGISTER.html. Run `npm run smoke8`.


## Batch 12
See `BATCH12.md`. New: encryption at rest (`LC_AT_REST_KEY`), tenants, split processes (`node tools/split-run.js`), audit service (`tools/audit-service.js`), unit tests (`npm run unit`), release gate (`npm run gate`), key rotation, governance workflows.
