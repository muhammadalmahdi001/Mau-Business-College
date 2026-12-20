# Batch 6 notes

**Result:** the last 35 catalogue codes now have a dedicated service. Register after Batch 6: **BUILT 768, BLACK 16, PARTIAL 0, UNBUILT 0 of 784 codes.**
Tests: 810/810 passing, 0 failing, 0 skipped (`npm test`). Typecheck clean (`npm run typecheck`). `python3 tools/build_register.py --check` confirms the register matches the code and the stored test output.

There were 35 codes left (25 unbuilt, 10 partial), not 100. This batch finishes them rather than inventing extras; none is CRUD, and every test below exercises real behaviour (real HTTP server, real files, real PostgreSQL, real Chromium).

## What was built (35 services)
| Group | Codes | What it does |
|---|---|---|
| Acceptance probes | TST-004, 006-017, 020, 024 | Each builds a throw-away instance and runs checks on the live code: decision rules, restart persistence, HTTP upload/download, submissions, assessor review, verification, gradebook and VBL mocks, notifications, export/restore, cross-learner and unauthorised-change attempts over HTTP, evidence versions, rollback on real PostgreSQL 16, retention and disposal. Reports are HMAC-signed and stored. |
| Browser probes | TST-021, 022, 023 | Real Chromium: keyboard and screen-reader structure, contrast, 320 px layout, phone-size upload, throttled network and resume. |
| Test integrity | TST-027, 028, 029, 030 | Report and CI check; detect edited reports or over-claiming registers; standards entries stay unverified until a named reviewer verifies; per-feature acceptance sign-off with a second person for any change of decision. |
| Documentation from code | DOC-009, 011, 012, 015, 016 | Configuration reference (`docs/CONFIGURATION.md`, with a drift check), regulatory traceability, official sources and editions, storage and backup sizing, integration dependencies with a live reachability check. |
| Host integrations (black) | VBL-001, DEC-013, APPEAL-014, TST-026, DOC-003 | Documented-contract integrations with the Virtual Business Lab, the gradebook, the complaint system and the host regression suites; host repository gap matrix. |
| Rig | OPS-019 to 022 | Written earlier; now covered by passing smoke tests (`tests/b6/ops.test.ts`). |

## BLACK (fully coded, tested only against mocks)
VBL-001, DEC-013, APPEAL-014, TST-026 and DOC-003 are complete. They are black because the real Virtual Business Lab, gradebook, complaint system, host test endpoint and host repository were not available. Each refuses to act until its contract is documented and verified from a real sample, and each says "unknown" rather than guessing. Together with INT-001 to 010 and SEC-001 that is 16 black features; what remains for them is a run against the real system.

## Bugs found by the new tests and fixed in the product
Returning a portfolio was open to any assessor; reviews stayed open after return or verification; a portfolio could be verified with undecided mandatory criteria; the outcome vocabulary was not enforced; corrections after verification were unregulated; the chain check missed portfolio-level tampering; a malformed VBL activity crashed the whole pull; a lab failure was an untyped error; disposal left file metadata behind; resume of an interrupted upload did not work after a page reload; an unhandled error in the file download path. Outcome name `not yet competent` is now `not_yet_competent` everywhere.

## Added
* `restore` command: `POE_SECRET=... POE_DATA_DIR=<new empty dir> tsx src/backend/runtime/main.ts restore <backup file>`; verifies the backup before touching anything and refuses a non-empty target.
* 32 panels in "Quality assurance" and "Host integrations" groups, console rebuilt in `dist/`.
* `tools/build_register.py --check`, `tools/ci-report.ts`, `.github/workflows/ci.yml`.
* `docs/CONFIGURATION.md` (generated), `docs/ACCESSIBILITY_TESTING.md`.

## Limits
Browser probes need Chromium and Playwright (`POE_PLAYWRIGHT_PATH`); the PostgreSQL probe needs PostgreSQL binaries (`POE_PG_BIN`). Without them the probe reports the check as skipped, never as passed. Automatic accessibility checks do not replace testing with a screen reader (see `docs/ACCESSIBILITY_TESTING.md`).
