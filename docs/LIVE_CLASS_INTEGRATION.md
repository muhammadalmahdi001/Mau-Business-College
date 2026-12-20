# Live Class integration

The Live Class (`live class/`) is a separate service with its own address, login page and data store. It is connected to this portal in three ways.

| Piece | Where | Notes |
|---|---|---|
| Portal contract (`POST /auth`, `GET /sync`, `POST /timetable-update`) | `backend/src/routes/integration-live.ts`, mounted at `/api/sync/live` (from `sync-contract.ts`) | header `X-Portal-Key`; write-back is HMAC-signed and idempotent |
| OpenID Connect provider (code + PKCE, `client_secret_post`) | same router, `/api/sync/live/oidc/*` | browser step is `frontend/public/oidc/authorize.html` |
| Launch | `/oidc/launch.html` (portal) or the Live Class address directly | SSO needs an existing portal session |

## Sign-in paths
1. **Live Class login page** – person types their student/staff number (or e-mail) and portal password; the Live Class forwards it to `POST /auth`. If the portal cannot be reached, students and trainers who signed in before (within `LC_FALLBACK_DAYS`, default 14) can still sign in (`B13-001`). Admins/auditors sign in with the Live Class's own MFA.
2. **Sign in with the main portal** – `…/api/v1/auth/sso/start` → portal `/oidc/authorize.html` → back with a one-time code. People with portal MFA or a forced password change must use this path (`/auth` refuses them).

## Portal API environment (Render: mau-business-college-api)
`LIVE_CLASS_URL`, `LIVE_CLASS_PORTAL_KEY` (≥24 chars, same value as `LC_PORTAL_KEY`), `LIVE_CLASS_OIDC_CLIENT_SECRET` (≥24 chars, same as `LC_SSO_CLIENT_SECRET`), `PORTAL_API_PUBLIC_URL`, `OIDC_SIGNING_KEY_B64` (base64 PKCS#8 RSA PEM), optional `LIVE_CLASS_OIDC_CLIENT_ID` (default `mau-live-class`), `LIVE_CLASS_OIDC_EXTRA_REDIRECTS`. Without them every endpoint answers 503.

## Live Class environment
`LC_ENV=production`, `LC_PORTAL_URL=<api>/api/sync/live`, `LC_PORTAL_KEY`, `LC_ORIGINS=<portal web origin>`, `LC_PUBLIC_URL`, `LC_TOKEN_SECRET`, `LC_BACKUP_KEY`, `LC_SSO_AUTH_URL=<web>/oidc/authorize.html`, `LC_SSO_TOKEN_URL=<api>/api/sync/live/oidc/token`, `LC_SSO_USERINFO_URL=<api>/api/sync/live/oidc/userinfo`, `LC_SSO_CLIENT_ID`, `LC_SSO_CLIENT_SECRET`, `LC_SSO_REDIRECT_URI=<live>/api/v1/auth/sso/callback`, `LC_SSO_ID_FIELD=sub`, `LC_TRUST_PROXY=1`, `LC_PG_URL` + `LC_PG_PRIMARY=1` (durable copy in PostgreSQL, restored on start by `deploy/docker-entrypoint.sh`).

## Data mapping
Students = active students with an in-progress enrolment; cohort = `<unit code>-<semester>`; trainers come from `Course.trainerId`; timetable = scheduled `LiveClassSession` rows in the next 60 days (`ref = LCS-<id>`). Cancel/reschedule write-backs update the portal session.

## Known limits
Auth-code replay protection and the write-back ledger use `SystemSetting` rows (no migration). Not run against a live database in CI. Media is WebRTC mesh without TURN until `LC_TURN_*` is set. Real SMTP/SMS/TURN are not configured.
