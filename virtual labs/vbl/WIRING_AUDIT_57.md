# Wiring audit, batch 57

Starting point: batch 56 (208 tests; 295 of the 350 routes called unproven had a recorded success; 55 had none, listed in `audit56/without_a_success.txt`).

## Result
* `sh backend/run_tests.sh`: **305 tests pass**, route sweep 763 of 804 routes driven, 0 problems. JavaScript unit tests (`node --test backend/tests/js/*.mjs`, 44) pass; they are not part of `run_tests.sh`.
* `python3 backend/tools/prove_routes.py --all /tmp/left.txt`: **all 350 baseline routes and all 804 routes have a recorded HTTP success** (`audit57/without_a_success.txt` is empty). A "recorded success" means a test called the route over real HTTP, got a 2xx, and read the result back; the 41 routes the sweep skips on purpose are covered by these tests.
* New tests: `backend/tests/test_batch57_success.py`, 97 tests. Where a route needs an outside system the test plays it with a local fake: a language model, a payment provider, an LTI platform, an OIDC provider, OneRoster, Zoom, an ISBN catalogue, a TOTP code computed from the enrolment secret, a mail row marked FAILED. No real external service has been contacted.

## Defects found and fixed (each has a test)
1. **Portal routes crashed with HTTP 500 when the server was not set up for them** (`VBL_DEFAULT_INSTITUTION_CODE`, `PORTAL_SSO_SECRET`, `PORTAL_WEBHOOK_SECRET`, `VBL_WEBHOOK_SECRET`). They now answer 503 in words, without naming the setting to the public; the log line names it (`errors.NotConfigured`). `tools/preflight.py` warns when only some of the four are set.
2. **SSO hid that same problem as "invalid assertion" (401)**: the secret is now read before the signature is checked.
3. **`GET /approvals/approver` answered `{"status":"done"}` when no rule applied.** It now says so (`rule_id: null`, with a sentence). The service still returns nothing in that case, because internal callers rely on it.
4. **`POST /workflows/{id}/advance` answered `{"status":"done"}`** and nothing about where the workflow got to. It now returns the status and stage.
5. **`GET /sales/targets?period=October` answered an empty list.** A period must be `YYYY-MM`.
6. **A test helper counted "no such route" as a valid refusal.** The batch 55 check of `POST /integration/v1/courses` had therefore never reached the route. The helper now rejects that answer; the route has real tests.
7. **Two measuring errors in the tools**, not in the server: `route_for` matched `/placements/{id}/{kind}` before `/placements/{id}/summary`, and the recorder double-prefixed `/api/v1` on some paths.

## Routes that had no screen (static scan, `audit57/unreferenced_routes.txt`)
The scanner found 65 routes with no frontend reference. Most are reached through addresses the screens build at run time (searched by keyword in the screen code; **not clicked through in a browser**). Four were real gaps and now have a screen, protected by a text test (`T28`), **not** a browser test:
* search documents (`GET /documents/search`): search box on `/c/:cid/documents`
* raise a requisition for items below reorder level (`POST /purchasing/requisitions/reorder`): button on `/c/:cid/inventory/reorder`
* edit a supplier and edit a product (`PUT /suppliers/{id}`, `PUT /products/{id}`): two forms on the "More tools" screen

## Behaviour worth knowing (not changed)
* An incident goes REPORTED to INVESTIGATING through the generic `/institution-records/{id}/transition`; there is no attachments route for that step.
* A proposer may reject (withdraw) their own curriculum reference; verifying needs a different person.
* Staff can read the coach-hint log and persona sessions (that is how reliance on hints and role-plays are assessed).
* `GET /scenarios/templates/{id}` does not exist; the list and `/preview` are the reads.

## Still not verified (unchanged by this batch)
FastAPI adapter (FastAPI not installed here); any real portal, LTI, OIDC, payment, SMTP, OneRoster, Zoom or meeting service; a penetration test; load beyond one machine with SQLite; point-in-time backup recovery; the browser crawl was not re-run in this batch (no browser here), so the 27 screens that need a sample record are as unverified as before; tests from before batch 44 are still not in the zip.
