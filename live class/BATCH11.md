# Batch 11 — finishing the partially built features

**Result:** 108 rows that were *Partial* in batch 10 are finished. 19 are now green (built and proven by tests here) and 89 are black (code complete and wired end to end; only a test that needs a browser, a device, root, another machine or an outside service remains). 15 rows are still partial (listed below, with the reason). 92 new services, each with its own file, routes, validation and tests; 405 targeted checks, all passing.

Run: `node tools/smoke11.js` (about 7 s). Regenerate the register: `node tools/register.js`.

## What is green (built and tested here)
Contrast audit of the real stylesheet (LC-413) · portal contract test suite (LC-532) · allowed-origins list (LC-386) · role-capability matrix, enforced on routes (LC-004, LC-493) · request schemas for the older write routes (LC-371) · generated OpenAPI contract with request fields (LC-512) · API change control and migration guide (LC-530) · notification template approval (LC-496) · environment profiles (LC-498) · recording-consent mode (LC-398) · outbound endpoint resolver (LC-564) · migration rollback (LC-553) · edge upload receiver and drain (LC-561) · real SMTP outage drill (LC-580) · real full-disk drill (LC-578) · failover rehearsal with a second process (LC-579) · reconnection-race drill (LC-570) · acceptance scenarios (LC-616).

## What is black, and what each needs
- **A real browser or phone** (LC-091…098, 101, 103, 105…108, 114…117, 120…122, 124, 125, 131, 132, 011, 149…151, 256, 257, 415, 477…479, 460, 461, 473, 481, 409, 411, 412, 420…422, 424, 426…428, 577, 608): the browser modules are in `frontend/js/live/b11-*.js`; every decision they act on is made by a tested server service and by pure logic in `frontend/js/shared/*.js` (the same file runs in the browser and in the tests).
- **Another machine or real devices** (LC-571…574, 613, 614, 609, 429, 607): `tools/drill-agent.js`, `tools/dr-agent.js` and the lab page (`b11-lab.js`) are the runnable parts; the platform judges their reports.
- **Root or special hardware** (LC-271, 302, 308): `chattr +i` / `+a` sealing; read-only sealing is tested.
- **An outside service** (LC-299, 301, 315 remote witness — run `tools/witness-server.js` on another host; LC-300 KMS; LC-005, 087, 539 PostgreSQL; LC-355 mail provider and DNS; LC-326 ClamAV; LC-379, 494 coturn; LC-012, 057, 511, 017, 513, 055, 514, 515, 516 the college portal and identity provider; LC-016 a production host for deploy and rollback; LC-391 internet for the Node.js release index; LC-404 mailbox and the data protection officer; LC-576 a media server).

Each black service carries a `limit` text (shown in the catalogue) saying exactly what to run and what must be seen.

## Existing code changed (all earlier suites re-run)
`core/store.js` (restore marker at start; flush hook) · `core/kit.js` (non-leader instances skip background jobs) · `panels/media.js` (a bridge for the b11 modules) · `b3-134` WebSocket gateway (client messages, live origin list) · `b3-135` SMTP (DKIM hook) · `r04` portal events (timestamped signature, no file sink in production) · `r08` migrations (snapshot first, step 2 has a down) · `j06/j07` (encrypted recordings) · `tools/mock-portal.js` (/timetable-update). Earlier suites: smoke4, 5, 6, 8, 9, 10 pass. `smoke`, `smoke3` and `smoke7` fail in this sandbox exactly as they do on the untouched batch-10 zip (disk guard returning 507 here; a reports test crash); smoke9’s “23:30 event” check failed on the baseline run and passed on later runs.

## Real findings made while building
- The stylesheet has a real contrast failure: white text on the green “built” badge (`.reg .built`) is 3.47:1; the audit suggests `#212121`.
- 29 older write routes read their body with no validator; they are now covered (3 more validate in their own code).
- `moduleGraph` found no broken import in the app (28 modules reached).
- Two planned services duplicated existing ones (ClamAV scanning, an OpenAPI generator); the first became a go-live check, the second adds the request schemas the old one lacked.

## Still partial (15) and why
LC-169 (PDF rendering) · LC-247 (needs real audio/video offset samples) · LC-344 (by design) · LC-356 (webhook is an optional channel) · LC-380 (finished recordings are now encrypted; the live recording and the JSON data file are still plaintext — use disk encryption) · LC-381 (key custody is people and process) · LC-382 (multi-tenant model not built) · LC-392, 399, 402, 492 (organisational or legal decisions) · LC-535 (background jobs now run on one lease-holding instance; the web and media layers are not yet separate processes) · LC-559 (API-layer capacity only) · LC-581 (the ledger file’s own folder is not drilled with a full disk because the live file is open) · LC-603 (a listing row).

## Notes
- 92 services close 108 rows. A few services close several closely related rows on purpose (B11-019 closes echo, noise and gain; B11-029 closes captions in replay twice; B11-049 and B11-088 close the go-live and the remote-device rows). Everything else is one row per service.
- Nothing here is a demo: where a protocol is involved the real protocol is spoken (SMTP with DKIM, RFC 6455 duplex messages, PostgreSQL wire client, AWS Signature V4 for KMS and object lock, clamd INSTREAM). Tests use stand-ins only for the other end (a local SMTP server, portal, witness, edge, clamd) and the report says so.
