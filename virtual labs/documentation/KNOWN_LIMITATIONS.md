# Known Limitations (read before relying on the platform)

## Not verified in this build
1. **Browser testing is partial (updated).** A real-Chromium suite (`tests/browser`) now covers the platform home, single sign-on across both labs, the injected shell, new-tab hand-off, the expiry banner, the admin console and a 360 px layout. It is not yet in CI, stores no screenshots, and VBL's own `--browser` suite was still not run. Original text: **No browser testing.** The platform home page, the injected navigation shell and their interaction (menu, sign-out button, notification badge, MFA code row) were served and syntax-checked, and HTML injection into both frontends was asserted, but never driven in a real browser. VBL's own browser (Chromium/playwright) test mode was not run either.
2. **Docker, Compose and nginx were written but not executed** (no Docker daemon or nginx in the build environment). Treat them as unvalidated templates.
3. **TLS / reverse-proxy behaviour** (HSTS, WebSocket upgrade through nginx, forwarded headers) is untested.
4. **Real main-portal integration is impossible yet**; all portal-side behaviour is exercised with the portal simulator (`tools/portal-simulator`) and the contract kit (`tools/contract-kit`). Portal-issued sign-in, account lifecycle, official grades and the unit-list rule are built and tested against that simulator only.
5. **MFA path of the unified login** (VBL's "limited" token) is implemented but not covered by a test.
6. **Scale/load:** no load test of the gateway; the VBL/VTL original suites include their own smoke tests only.

## Functional gaps
7. **Automatic publishing is partial (updated).** VBL decisions, VBL evidence references (with VBL's own full hash) and VBL competency codes now flow through the VBL publisher (INT-130 to INT-133), on demand or on a timer. Still not flowing: VTL evidence and submissions (12-character hash only), attendance and notifications from either lab (VBL has no session list or per-institution notification read API to enumerate). Original text: **Automatic publishing is partial.** What flows today: VTL competency decisions (relayed by the poller from VTL's real event feed), every raw VTL event (kept as reference), real VBL webhooks (kept as raw reference). What does **not** flow automatically: VBL assessment decisions and evidence, VTL evidence and submissions (VTL publishes only a 12-character hash prefix, so it cannot satisfy the full-SHA-256 contract), attendance, notifications. The contracts, rules and endpoints for them are built and tested with signed senders; the lab-side emitters still need to be written (or the labs' outbox/webhook payloads enriched). This was deliberately not faked.
8. **VBL webhook payloads are audit metadata** (unchanged; the VBL publisher reads VBL's API instead of enriching webhooks) (`type`, `entity`, `entity_id`, ids), not full records, so they are stored as raw references and cannot yet be converted into `assessment.result` without an authenticated enrichment call.
9. **`unit_ref` is optional** on `assessment.result` because VTL's catalogue marks official unit mapping as pending; it should become required when the portal supplies units.
10. **Single-origin layout:** VBL owns the origin root because its frontend hard-codes absolute paths. A separate subdomain for VTL is possible but then the VTL token must be handed over by redirect/exchange instead of shared `sessionStorage`.
11. **Sign-in dependency:** unified login needs VBL up (it is the credential authority). If VBL is down, VTL users who already hold tokens keep working, but nobody can start a new unified session. VTL's own login remains available only in dev.
12. **Logout** revokes at the gateway; direct access to VTL bypasses it (keep VTL internal). Closing a tab ends the session (sessionStorage), so a second tab must open from the home page.
13. **Rate limiters and the VBL principal cache are in memory**, per gateway process; do not run multiple gateway replicas without a shared limiter.
14. **Gateway secrets are encrypted only when `MAU_SECRETS_KEY` is set** (INT-128). Without a key they are stored in plaintext; production warns, and `MAU_REQUIRE_SECRETS_KEY=1` makes the key mandatory.
15. **Node >= 22.5 is required for the gateway** (`node:sqlite`, prints an ExperimentalWarning). VTL alone still runs on Node >= 20.
16. **Upstream quirks preserved on purpose:** VTL reports `5.0.0-batch5` in `/system/status` although the archive is batch 6; VBL's README says pre-batch-44 test files are not in this copy; VTL has 21 features registered BLACK (built, untested for stated reasons) which this integration does not change.
17. VBL workers other than the webhook worker (`email`, `sync`, `sis`) are not launched automatically.
19. **VBL's read API returns at most the 200 most recent decisions per call**, so the publisher cannot backfill older history through it.
20. **Hand-off codes and the principal cache are in memory** (one gateway process). Do not run several gateway replicas without a shared store.
21. **Portal staff sign-in** needs a VBL staff mapping created by an administrator (VBL's own rule); learners are provisioned just in time.
22. **Docker images were still not built** (compose syntax validated only).
18. The `npm test` full run takes about 6-8 minutes because it includes both original suites.

## Batch 2 update (INT-149 to INT-211): what changed in the list above, and new limits

Changed since batch 1: item 5 (MFA unified login) is now tested (INT-210). Item 6 (load) is now measured (see below). Item 10 (subdomains) is implemented and browser-tested with host names that resolve locally (INT-191); real DNS and TLS are not tested. Item 13 and 20 (in-memory limiters and caches): rate limits can now be shared through the database (`MAU_RATE_STORE=sqlite`) and session revocation is read from the shared database; the one-time hand-over code is still in memory, so a hand-over must hit the same gateway. Item 17 (VBL workers): launcher can supervise them (INT-180) but only the webhook worker is on by default. Item 22 stands (Docker images never built). The browser suites now run here; VBL's own `--browser` suite also ran in the integrated tree.

New limits (each is also in the register, row by row):

23. **Sign-in speed is VBL's.** VBL hashes passwords on one process: about 19 sign-ins/s on the build machine. With the gateway's queue (INT-209) 300 simultaneous sign-ins all succeed, but the last waits about 15 s. VBL also refuses more than 20 sign-ins per minute per address by default (`VBL_LOGIN_IP_RATE`): raise it for a campus behind one NAT address.
24. **Load, soak and capacity numbers describe the build machine**, not your host. The 24-hour soak has not been run (a 3-minute run was).
25. **Erasure keeps the append-only logs.** It removes direct identifiers and redacts notification text and lab-event copies in the mutable tables, but notification text already inside the append-only event log is retained; pruning after archival is not provided. Both are retention-policy decisions.
26. **Attendance bridge not built** (VBL lists attendance per live session only) and **the VTL evidence bridge is dormant** until VTL emits the full SHA-256: both need a change to an original file (your approval).
27. **The notification bridge's field mapping is inferred**; the demo VBL has no notifications to read.
28. **Alert rules and dashboard are untested in Prometheus/Grafana**; systemd units were verified with `systemd-analyze` but not installed or rebooted; CI files have never run on a CI service.
29. **Kiswahili strings need a native-speaker review**; accessibility was audited automatically in light and dark mode, but no screen-reader pass was made.
30. **VBL and VTL do not write the request id into their own logs** (originals); the id is passed to them and echoed to the client, so the trail is gateway log plus the labs' request headers.
31. **OIDC was tested against an in-repo provider only.** Which identity provider the portal uses is still a decision.
32. **Type checking covers the new modules only**; the gateway file is large and was not split.
33. **Mutation testing covers 30 chosen security rules**, not every rule in the gateway or the originals.
