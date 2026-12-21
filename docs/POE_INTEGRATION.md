# Portfolio of Evidence (POE) integration

POE (`mau poe/`) is a separate product with its own API and console, deployed on its own Render services. It shares nothing with the
portal's backend or frontend; it only trusts the portal for identity.

## Sign-in paths
1. **Sign in with the main portal (OIDC)** – the button on the POE login page goes to POE `/api/poe/auth/sso/start`, then the portal's
   provider (`/api/sync/poe/oidc/*`, code + PKCE, client `mau-poe`), then POE `/api/poe/auth/sso/callback`, which verifies the
   RS256 id_token against the portal JWKS and issues a normal POE token.
2. **Launch from the portal** – `/oidc/launch-poe.html` on the portal site opens POE already signed in.
3. **Username and password on the POE link** – POE asks the portal first (`POST /api/sync/poe/auth`, `X-Portal-Key`). If the portal
   cannot be reached (network error, timeout, 5xx) the salted scrypt verifier cached from the last successful portal sign-in is accepted
   for `POE_PORTAL_FALLBACK_DAYS` (default 14). A portal refusal (wrong password, lockout, no POE role) is never overridden.
4. **POE-only accounts** (`node dist-server/main.mjs add-user <name> <password> <roles>`) work with no portal at all.

## Portal environment (service `mau-business-college-api`)
`POE_URL` (POE API origin), `POE_FRONTEND_URL` (POE console origin), `POE_PORTAL_KEY`, `POE_OIDC_CLIENT_SECRET` (both ≥ 24 chars),
plus the existing `PORTAL_API_PUBLIC_URL` and `OIDC_SIGNING_KEY_B64`. Unset → the POE endpoints answer 503.

## POE API environment
`POE_SECRET`, `POE_PUBLIC_URL` (own API origin), `POE_FRONTEND_URL`, `POE_CORS_ORIGINS` (console origin), `POE_PORTAL_API_URL`,
`POE_PORTAL_KEY`, `POE_OIDC_CLIENT_SECRET`, optional `POE_OIDC_CLIENT_ID`, `POE_PORTAL_FALLBACK_DAYS`.

## Persistence on hosts with a throw-away disk
`POE_PG_URL` (+ `POE_PG_SCHEMA`, default `poe`) mirrors `snapshot.json` and `journal.log` into table `poe_mirror` every
`POE_PG_SYNC_SECONDS` (10) and on shutdown, and refills an empty data directory on boot. Evidence files are not mirrored: use
`POE_STORAGE=b2` or a persistent disk for those.

## Frontend build
`POE_API_BASE=https://<api-origin>/api/poe node tools/build-console.mjs` → publish `dist/` as a static site.
