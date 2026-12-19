# B12 batch notes

Result: 17 of the 19 Partial rows are now Done (register updated). DOC-003 and SCR-001 stay Partial, with reasons below.

## What was added
- Migration `20271212000000_b12`: B12DocumentExpiry, B12CriticalAlert, B12CareerSlot, B12CareerBooking, B12ContextRule, B12RefreshToken, plus roles `mau_app` and `mau_readonly`.
- `backend/src/lib/b12-rules.ts` (pure rules, unit tests in `backend/tests/b12-rules.test.ts`), `b12-guards.ts` (request guards), `b12-identity.ts` (refresh tokens, step-up), `b12-service.ts`, `routes/registry-b12.ts`.
- Guards are mounted on `/api` in `index.ts`: outputGuard (redaction and export bounds), accessGuard (context rules, RESOURCE.ACTION denials, step-up), refreshCookies (on `/api/auth`).
- Frontend: `lib/token-store.ts` (access token in memory; all former `localStorage` token use now goes through it), step-up dialog and 401-refresh retry in `lib/api.ts`, screens under `components/portal/b12/`, pages under `pages/b12/`, trainer desk tab "Open the LMS".

## Behaviour changes to know about
- The sign-in token is no longer in localStorage. A page reload signs in again from the HttpOnly cookie. Old tokens in localStorage are deleted on load.
- Every CSV is cut to 10,000 rows by default and loses password/secret columns. Change at /admin/service-assurance, Export limits.
- Every GET response hides secret-named keys and password-hash-shaped strings.
- Risky operations (permission changes, user role/status changes, destroy, revoke, data export reads) ask for an authenticator code if the person has one; the policy "ask everyone" uses the password.
- IAM-016 is a deny layer: role lists still grant, `RolePermission` rows with `isGranted=false` named RESOURCE.ACTION override them.

## Running as the restricted database role (SCR-026)
```
psql -c "alter role mau_app login password '<secret>'"   # and mau_readonly for reporting tools
DATABASE_URL=postgresql://mau_app:<secret>@host/db   # runtime
# migrations and seeds still run as the owner role
```
Proof C runs the whole app as `mau_app`; Proof A was re-run that way and passed.

## Proofs (scripts/b10-e2e, run on a freshly reset DB with withstack.sh)
- `proof_b12a.py`: IAM-007, IAM-016, IAM-022, IAM-024, IAM-035, ICT-032, RPT-012, TKT-015 (8/8).
- `proof_b12b.py`: AUD-011, CAR-002, DOC-008, NTF-002, NTF-007, QMS-018, RIN-009, TRO-022 (8/8). Needs the stand-ins in `sinks.py` and: `SMTP_HOST=127.0.0.1 SMTP_PORT=8025 SMTP_FROM=lms@mau.test AFRICASTALKING_API_KEY=k AFRICASTALKING_USERNAME=mau SMS_GATEWAY_BASE_URL=http://127.0.0.1:8026 OUTBOUND_ALLOW_HOSTS=127.0.0.1,localhost`.
- `proof_b12c.py`: SCR-026 and the scanner check, `MODE=superuser` and `MODE=restricted` (needs `APP_DATABASE_URL`, `CLAMAV_HOST=127.0.0.1`).
- `scripts/b12-e2e/idor.py` (SCR-001): `VICTIM=trainer@b4.test PEER=trainer2@b4.test` and the default student victim. Needs `/tmp/routes.json` from `backend/scripts/route-inventory.mjs`.
- Lesson: seed SQL must use `now() at time zone 'utc'`; the dev Postgres runs in Africa/Nairobi and the columns are UTC.

## Still Partial
- DOC-003: the adapter and the status/self-test screen work against a real clamd, but only with a one-signature test database. Run `freshclam` somewhere with network access, then re-run proof C.
- SCR-001: the sweep runs and finds no unaccepted leaks (accepted: profile name by design, instructor ids on a course record). Coverage is thin with the current seed data. Add richer seeds and keep widening; also add write-side probes.

## Stand-ins and limits
- NTF-002 / NTF-007 e-mail and SMS were proven against local aiosmtpd and a local SMS gateway.
- The step-up dialog is a plain DOM dialog in `lib/api.ts`.
