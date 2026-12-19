# Batch 12 — the last 26 partial and not-started rows

**Result:** all 26 rows that were *Partial* (15) or *Not started* (11) at the end of batch 11 now have code behind them. 21 are green (built and proven by tests here) and 5 are black (code complete and wired end to end; only a test that needs a browser, another machine, real media or a live provider account remains). The register now reads **514 built, 104 black box, 0 partial, 0 not started**.

Run: `node tools/smoke12.js` (about 50 s, 258 checks) and `npm run unit` (6 suites, 48 tests, about 25 s, no installation needed). Regenerate the register: `node tools/register.js`.

## Green
| Row | What was built | Service |
|---|---|---|
| LC-380 | Data file and secrets file encrypted at rest (AES-256-GCM, key from `LC_AT_REST_KEY`, rotation with `LC_AT_REST_KEY_PREVIOUS`); live recording chunks sealed as they arrive; finished file encrypted straight after finalize | B12-003, B12-004 |
| LC-382 | Tenants; guard on the authorisation layer, route parameters, platform-only admin pages and list scrubbing; suspension; sweep of 405 session routes from the wrong tenant | B12-001, B12-002 |
| LC-535 | `LC_ROLE=api`; job worker, static UI host and launcher as separate processes (`tools/split-run.js`); internal job API with a key; systemd and nginx output | B12-005, B12-007 |
| LC-316 | `tools/audit-service.js`: separate process that verifies the ledger and holds the checkpoint signing key | B12-006 |
| LC-581 | Ledger on a real full 1 MiB disk: no torn line, health reported, clean resume | B12-008 |
| LC-274 | Recording failure alerts with escalation after 5 minutes and acknowledgement | B12-014 |
| LC-463 | Attendance corrections: batch submit, track, withdraw, decision notices | B12-015 |
| LC-474 | Student class agenda (current item, done, minutes left, timer) | B12-016 |
| LC-344 | LMS lesson links: origin allow-list, id template, tracked redirect, reachability check | B12-012 |
| LC-381 | Key rotation with dual approval; token secret rotated live with a grace period | B12-017 |
| LC-392 | Release gate (runtime, image, dependencies, profile, CI, tests, scans) and a signed-off release record | B12-018 |
| LC-399 | Legal basis assessments with second-person approval and yearly review | B12-019 |
| LC-402 | Cross-border transfer assessments per outside host | B12-020 |
| LC-492 | Audit retention as a proposed, approved and enforced decision | B12-021 |
| LC-591, 594, 596, 599, 600, 603, 606 | Unit-test framework (`tools/unit`, `node:test`) with six suites, runnable from the admin page | B12-022 |

## Black, and what each needs
- **LC-169** annotation over a PDF page: the server composite (page + annotations as one SVG) is tested; the browser overlay `frontend/js/live/b12-annotated-page.js` needs a browser.
- **LC-247** audio/video sync: the calculation and the report are tested with synthetic statistics; reading real `RTCPeerConnection` statistics (`b12-avsync-probe.js`) needs a browser and a media session.
- **LC-356** SMS and WhatsApp: tested against stand-in servers that follow the Africa's Talking and WhatsApp Cloud request shapes; needs live provider accounts.
- **LC-544** audit anchor on another host: run `tools/audit-service.js` on a second machine with the ledger mounted read-only and `--witness` pointing at `tools/witness-server.js`.
- **LC-559** many classes with real media: 30 classes with real event-stream sockets are measured (p95 delivery 48 ms here); real audio and video on a media server across machines is not exercised. `/api/v1/b12/arch/capacity-model` turns class counts into bandwidth, cores and storage from assumptions you set.

## Real findings made while building
- **Ledger on a full disk wrote a half line** (a short write does not throw in Node). That broke the hash chain and would have crashed the next start. The writer now treats a short write as `ENOSPC`, cuts the file back to the last complete event and reports its health.
- **A stopped store's pending flush timer could overwrite a newer data file.** Each flush now cancels it.
- **During a portal outage a page could fail with 503** for a read nobody had asked before the outage (`timetableConfirms`). Uncached reads of predicates and lists now get the cautious answer (not enrolled, not confirmed, empty list).
- **`package.json` allowed Node 20, which reached end of life on 2026-04-30.** `engines.node` is now `>=22`; the release gate checks this.
- The earlier register rows for LC-274, 463, 474, 594, 596 were *working but unclaimed*; they now have dedicated services and tests.

## Existing code changed (smoke 3–11 re-run; same results as on the untouched batch-11 zip)
`core/store.js` (encryption, timer cancel) · `core/config.js` (encrypted secrets, previous token secret) · `core/kit.js` (`LC_ROLE=api` skips timers) · `core/loader.js` (b12) · `a01-audit-ledger` (short write, truncate, health, `LC_LEDGER_DIR`) · `a02-audit-checkpoint` (exports `rotate`) · `b02-identity-auth` (live secret swap, previous-secret grace) · `j04`, `j05`, `b9-128` (chunk I/O through `ctx.recChunks`) · `b7-023` (cautious defaults) · `lib/b9.js` (`childOn` extra env) · `tools/verify-ledger.js` (extra public registries) · five drills and `tests11/17-storage.js` (read encrypted files) · `package.json` (engines, scripts).
Pre-existing failures on the untouched zip, unchanged: `tools/smoke.js` crashes at line 31, `smoke3` "recording not blocked when disk ok: 507" (this sandbox's disk guard), `smoke7` `60-reports.js` crash.

## Notes
- Tests for `LC_AT_REST_KEY` run in-process; `LC_AT_REST_KEY=… node tools/smoke11.js` also passes (405).
- The split deployment keeps the JSON store single-writer in the API process. A second API instance needs PostgreSQL as the primary store (black box from batch 11).
- Whether a legal basis, transfer safeguard or retention period is legally right is for the college's counsel; B12-019, 020, 021 and 018 enforce who decides, what must be written, and when it expires.
