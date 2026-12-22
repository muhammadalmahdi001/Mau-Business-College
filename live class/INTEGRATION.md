# Integrating MAU Business College Live Class into the main portal

Verified in this batch: portal contract (sign-in, sync, timetable update) against `tools/mock-portal.js`, production boot with a portal, cross-origin iframe embed with the shipped SDK (`npm run e2e:embed`).
NOT verified here (needs your real portal): the real portal's responses, real TURN/SFU servers, real SMTP/push.

## 1. Environment (see `deploy/production.env`)
| Variable | Purpose |
|---|---|
| `LC_ENV=production` | production profile. The server REFUSES to start on the demo directory (everyone has `demo123`) unless `LC_PORTAL_URL` is set; `LC_ALLOW_DEMO=1` overrides for a rehearsal with no real data |
| `LC_PORTAL_URL`, `LC_PORTAL_KEY` | the portal's HTTP contract below |
| `LC_OIDC_ISSUER`, `LC_OIDC_CLIENT_ID`, `LC_OIDC_CLIENT_SECRET`, `LC_OIDC_REDIRECT_URI` | main-portal OIDC sign-in; use `<api>/api/sync/live/oidc`, client id `mau-live-class`, and `<live>/api/v1/auth/oidc/callback` |
| `LC_OIDC_ID_CLAIM`, `LC_OIDC_TRUST_MFA` | identity claim defaults to `sub`; trust MFA only when the portal enforces it for these roles |
| `LC_ORIGINS` | portal origin(s) allowed to frame the app and send the sign-in token, e.g. `https://portal.example.ac.ke` |
| `LC_INTEGRATION_KEY` | secret held ONLY by the portal server, used to mint embed tokens |
| `LC_BACKUP_KEY`, `LC_TLS_CERT/KEY`, `LC_TURN_URL/SECRET`, `LC_WITNESS_DIR`, `LC_ANCHOR_DIR` | production hardening (see `docs/`) |

## 2. Portal HTTP contract (the portal implements; header `X-Portal-Key` on every call)
- `POST /auth` `{externalId,password}` -> 200 `{externalId,name,role}` or 401
- `GET /sync` -> `{version,users,cohorts,trainerAssignments,timetable}`
- `POST /timetable-update` (live class -> portal)
- `POST /results` signed advisory grade/attendance summaries (live class -> portal)
- `POST /attendance-batch` signed final attendance records (live class -> portal)
Run `node tools/mock-portal.js` to see an example. After setting the variables, an admin runs "Portal contract suite" and "Portal live verifier" (B11-048 / B11-049) against the real portal.

Grade summaries and attendance batches appear in the portal's Live Class screens, but are not silently copied into official gradebook or attendance records. The portal validates the sender, cohort membership, signature, checksum and duplicate event id before storing each batch.

The portal login button uses the Live Class `LC_OIDC_*` settings above. The separate `LC_SSO_*` callback is for a different identity-provider flow and does not enable the main-portal login button.

## 3. Embedding in the portal page
1. Portal server: `mintEmbedToken(baseUrl, LC_INTEGRATION_KEY, externalId)` (`integration/portal-sdk/server-token.ts`). Admin/auditor roles are refused: they sign in directly (MFA).
2. Portal browser: `mountMeasurLive(el, { baseUrl, sessionId, getToken })` from `integration/portal-sdk/measur-live.js` (or the React wrappers).
3. Reverse proxy must pass WebSocket upgrades and not add its own `X-Frame-Options`.
`npm run e2e:embed` reproduces this flow with a stand-in portal on a second origin.

## 4. Deploy
`docker build` then run with the env above and a persistent volume on `/app/data` (db, recordings, backups). Health: `GET /api/v1/ready`. Release gate: `node tools/release-gate.js`.

## 5. Checks to run before go-live
`npm run unit`, `npm run smoke` .. `smoke12`, `npm run ui:board`, `npm run a11y`, `npm run e2e:embed`. Browser suites need Playwright + Chromium; `ui:board` needs jsdom and @napi-rs/canvas installed in `/tmp/uitest` (or set `UI_NODE_MODULES`).
