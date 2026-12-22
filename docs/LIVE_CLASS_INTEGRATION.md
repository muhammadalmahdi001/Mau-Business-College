# Live Class integration

The Live Class (`live class/`) is a separate service with its own address, login page and data store. It is connected to this portal in three ways.

| Piece | Where | Notes |
|---|---|---|
| Portal contract (`POST /auth`, `GET /sync`, `POST /timetable-update`, `POST /results`, `POST /attendance-batch`) | `backend/src/routes/integration-live.ts`, mounted at `/api/sync/live` (from `sync-contract.ts`) | header `X-Portal-Key`; write-backs are timestamped, HMAC-signed and idempotent |
| OpenID Connect provider (code + PKCE, `client_secret_post`) | same router, `/api/sync/live/oidc/*` | browser step is `frontend/public/oidc/authorize.html` |
| Portal launch and results | Student/trainer Live Class Room and admin Running Live Classes screens | SSO is checked against the Live Class service; results are role-filtered |

## Sign-in paths
1. **Live Class login page** – person types their student/staff number (or e-mail) and portal password; the Live Class forwards it to `POST /auth`. If the portal cannot be reached, students and trainers who signed in before (within `LC_FALLBACK_DAYS`, default 14) can still sign in (`B13-001`).
2. **Sign in with the main portal** – `…/api/v1/auth/oidc/start` → portal `/oidc/authorize.html` → back with a one-time code. This is the OIDC flow shown on the Live Class login screen and used by the portal launch card. People with portal MFA or a forced password change must use this path (`/auth` refuses them).

## Portal API environment (Render: mau-business-college-api)
Set `LIVE_CLASS_URL`, `LIVE_CLASS_PORTAL_KEY` (≥24 chars, same value as `LC_PORTAL_KEY`), `LIVE_CLASS_OIDC_CLIENT_SECRET` (≥24 chars, same value as `LC_OIDC_CLIENT_SECRET`), `PORTAL_API_PUBLIC_URL`, `FRONTEND_ORIGIN`, and a stable `OIDC_SIGNING_KEY_B64` (base64 PKCS#8 RSA PEM). Production SSO is not advertised unless this stable signing key is configured. `LIVE_CLASS_OIDC_CLIENT_ID` defaults to `mau-live-class`; `LIVE_CLASS_OIDC_EXTRA_REDIRECTS` is optional. The portal launcher checks the Live Class OIDC configuration before advertising SSO.

## Live Class environment
Set `LC_ENV=production`, `LC_PORTAL_URL=<api>/api/sync/live`, `LC_PORTAL_KEY`, `LC_ORIGINS=<portal web origin>`, `LC_PUBLIC_URL`, `LC_TOKEN_SECRET`, and the deployment storage/security settings. For the main-portal SSO button, set `LC_OIDC_ISSUER=<api>/api/sync/live/oidc`, `LC_OIDC_CLIENT_ID=mau-live-class`, `LC_OIDC_CLIENT_SECRET` to the same value as `LIVE_CLASS_OIDC_CLIENT_SECRET`, and `LC_OIDC_REDIRECT_URI=<live>/api/v1/auth/oidc/callback`. Set `LC_OIDC_ID_CLAIM=sub`; set `LC_OIDC_TRUST_MFA=1` only when the portal enforces MFA for the Live Class admin/auditor roles. The separate `LC_SSO_*` callback is not the portal login button's flow. Use `LC_TRUST_PROXY=1`, `LC_PG_URL` + `LC_PG_PRIMARY=1` for durable PostgreSQL storage.

## Data mapping
Students = active students with an in-progress enrolment; cohort = `<unit code>-<semester>`; trainers come from `Course.trainerId`; timetable = scheduled `LiveClassSession` rows in the next 60 days (`ref = LCS-<id>`). Cancel/reschedule write-backs update the portal session. Admins can send B5-102 grade summaries and B5-103 final attendance batches; the portal stores them as advisory results and shows each student their own data, trainers their assigned cohorts, and authorized staff the oversight view. These do not overwrite official LMS grades or attendance.

## Known limits
Auth-code replay protection and the timetable write-back ledger use `SystemSetting` rows (no migration). Live Class result batches use a dedicated database table. Not run against a live database in CI. Media is WebRTC mesh without TURN until `LC_TURN_*` is set. Real SMTP/SMS/TURN are not configured.
