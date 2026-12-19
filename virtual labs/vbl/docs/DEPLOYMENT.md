# Deploying the Virtual Business Lab

What was checked (batches 55 to 57) and what was **not**. Read the last section before going live.

## 1. Before every start: `python3 backend/tools/preflight.py`
Exits 1 if anything unsafe is set. It checks `VBL_SECRET` (32+ random characters), a separate `VBL_DATA_KEY`, that `VBL_ALLOW_PLAINTEXT_SECRETS` is off,
HTTPS (`VBL_REQUIRE_HTTPS=1` plus `VBL_PUBLIC_HOST`), rate limits not raised to meaninglessness (`VBL_USER_RATE`, `VBL_LOGIN_IP_RATE`, ...), webhook
switches (`VBL_WEBHOOK_ALLOW_HTTP/PRIVATE` off), `VBL_DB` on a real folder, `VBL_BACKUP_DIR` writable and on a different volume, stored-file encryption on.
Generate secrets with `python3 -c "import secrets;print(secrets.token_urlsafe(48))"` and a data key with `python3 -c "from vbl.crypto import generate_key;print(generate_key())"`.

## 2. Process layout
`python -m vbl` (wsgiref, threaded) is fine for a classroom or a pilot. For anything public run `vbl.api.wsgi:WsgiApp` under a production WSGI server
(gunicorn/uwsgi, several workers is NOT safe with the default SQLite file for writes: use one worker with threads) behind a TLS proxy.
Set `VBL_TRUST_PROXY=1` only when every request comes through your own proxy and the app port is firewalled.
**Do not deploy `backend/vbl/api/app.py` (FastAPI) as the API.** It declares 27 of the 804 routes. It is a partial front kept for experiments; the full API is the WSGI app.
(tests/test_batch55_deploy.py fails if the adapter declares a route the table does not have.)

## 3. Backups and restore
* `POST /platform/backups` (platform staff only) copies the live database into `VBL_BACKUP_DIR`, hashes it and opens the copy to check table counts. `{"encrypt": true}` seals it with the data key.
* `POST /platform/backups/{id}/verify` re-checks hash and integrity. `POST /platform/backups/{id}/restore-copy` writes a readable, checked copy; **the live database is never touched**:
  to restore, stop the server, replace the database file with the copy, start it, run `preflight.py` and open `/api/v1/health`.
* Drill (tested every run): back up, add data, restore-copy, confirm the copy holds only the earlier state; corrupt the backup and confirm verify reports it and restore refuses.
* Keep the data key apart from the backups: a sealed backup is unreadable without it, and so is the key's owner's data if the key is lost.
* Not automated: there is no scheduler. Run the backup route from cron with an API key or a service account, and test a restore each quarter.

## 4. What the tests prove (backend/run_tests.sh)
305 unit and HTTP tests; a sweep that calls 763 of the 804 routes with schema-built bodies and fails on any 5xx or unreadable refusal; success-path tests for every one of the 804 routes
(`tools/prove_routes.py --all`; 26 + 49 + 97 tests in batches 55, 56 and 57) that save and read back, with local fakes standing in for outside systems; security tests (no route answers without a token, forged tokens, platform routes closed to students, injection strings, malformed and
oversized bodies, path traversal, headers, HTTPS redirect target from config not from the Host header, login rate limit with `Retry-After`).
`python3 tools/load_smoke.py`: 25 users x 80 reads: ~1,000 requests/s, p50 24 ms, p95 33 ms, p99 39 ms; 200 concurrent writes at ~750/s, none lost or duplicated.
Batch 55 measured p99 at ~1 s: the listen backlog of the standard-library server was 5, so a burst of connections overflowed it and each overflow waited a 1 s TCP retry.
It is now 256 (`tests/test_batch56_load.py` guards it). Under a real WSGI server and proxy this setting is theirs, not ours.

## 4b. Portal settings (batch 57)
The portal integration needs `VBL_DEFAULT_INSTITUTION_CODE`, `PORTAL_SSO_SECRET`, `PORTAL_WEBHOOK_SECRET` and `VBL_WEBHOOK_SECRET` together. With any missing, its routes answer 503 (they used to crash with 500) and `preflight.py` warns. Leave all four unset if the portal is not connected.

## 5. NOT verified: do these before real users
* The FastAPI adapter was only compared with the route table (FastAPI is not installed in the build environment).
* No external service has run against this build: portal, OneRoster, LTI, OIDC providers, payments, SMTP, meeting platforms: only local fakes (batch 57 drives each of these routes through a fake, which proves our side of the conversation, not the real provider's).
* The browser crawl and browser tests were not run in batch 57. Four screens added in batch 57 (document search, reorder requisition, edit supplier, edit product) are checked by a text test only; click through them before use.
* No penetration test, dependency audit (the app has no third-party runtime packages; `cryptography` and `reportlab` are optional) or TLS configuration review of your proxy.
* Load was measured on one machine with SQLite, with the per-user limit lifted. It says nothing about many institutions, large data, or a slow disk. The 1 s p99 tail was not investigated.
* Backup restore is a manual swap of the database file; there is no point-in-time recovery.
* Tests from batches before 44 are not in this copy (see README). Regressions in those areas are covered only by the sweep and the new success tests.
