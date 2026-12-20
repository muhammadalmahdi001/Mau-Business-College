# Batch 5 notes

**Result:** 189 new dedicated services (cumulative 724 services: Batch 1 159, Batch 2 120, Batch 3 114, Batch 4 142, Batch 5 189).
Register after Batch 5: **BUILT 738, BLACK 11, PARTIAL 10, UNBUILT 25 of 784 codes.**
Tests: 773/773 passing, 0 failing, 0 skipped (`npm test`). Typecheck clean (`npm run typecheck`).

Batch 5 service code: 189 files, about 3,800 lines. Also added: the AUTO autonomous-operation layer, a runtime server/queue/scheduler/automation set, a 115-panel React console wired to the services, and 23 test files under `tests/b5/`.

## What was built
| Namespace | New | Theme |
|---|---|---|
| AUTO | 25 | Autonomous operation: scheduler, automation rules, job retry, escalation, self-checks, housekeeping |
| INT | 20 | Integration adapters to the main portal/LMS (pull sync, push, webhooks, SSRF guard, circuit breaker) |
| NITA | 18 | NITA assessment/portfolio rules |
| SEC | 14 | Auth, tokens, break-glass, secrets, MIME/content checks |
| STO | 13 | Storage quota, verification, restore, retention |
| CDACC | 12 | CDACC submission rules |
| ADM | 11 | Administration, import/export, notifications |
| OPS | 11 | Operations, health, dependency checks |
| ACC | 10 | Access control |
| FOL | 9 | Folio/verification workflows |
| CONT, REF, REP | 7 each | Continuity, reflections, reports |
| AUD, QUAL | 6 each | Audit and qualification checks |
| EVID | 5 | Evidence pipeline |
| ASMT | 4 | Assessment |
| CORE, ID, MAP, NOT | 1 each | |

## Status colours
- Green BUILT: a service exists and a test named for its code passed in the register's own test run.
- Black: code is fully written but verified only against a mock (INT-001..010 against local mock HTTP servers; SEC-001 with generated HS256 tokens, not the real identity provider or RS256).
- Yellow PARTIAL: 10 older items (DEC-013, TST-015/016/017/020/027/030, DOC-003/011/012).
- Blank UNBUILT: 25 older items, mostly load/integration/acceptance-test features and documentation (VBL-001, APPEAL-014, OPS-019..022, TST-004/006..014/021..024/026/028, DOC-009/015/016).

## Real bugs found by the tests and fixed
1. `canonicalJson` hashed `undefined` fields, so an audit entry with `reason: undefined` no longer verified after persistence (audit chain reported broken). Fixed; regression test added.
2. SEC-012 break-glass link was re-checked by SEC-009 and refused; an approved grant is now itself the authorisation.
3. INT-002 criteria skipped because units were resolved only by local id; now also by code and stored source link.
4. SEC-014 (declared vs sniffed MIME) was wired nowhere, so text declared as image/png was accepted; now enforced in the evidence pipeline.

## Running it
```
POE_SECRET=<32+ chars> POE_DATA_DIR=./data PORT=8080 tsx src/backend/runtime/main.ts serve
POE_SECRET=... tsx src/backend/runtime/main.ts add-user <name> <password 12+> <role,role>
node tools/build-console.mjs        # builds the console
python3 tools/build_register.py     # regenerates the register from code + a real test run
```
`POE_SEED_DEMO=1` with `POE_DEMO_PASSWORD` seeds trial data and is refused when `NODE_ENV=production`.

## Honest limitations
- The real LMS/portal was not supplied; INT adapters are tested against mock servers only (hence black).
- No real browser was used: UI tests run against rendered views/DOM harness, not Chrome. The panels contract test ran clean for 101 of 115 panels.
- Some early tests (e.g. CONT-013, STO-002, parts of INT-013) assert lightly and could be tightened.
- No tests yet for journal crash recovery, blob tamper at the runtime layer, or scheduler misfire.
- Network/TLS/proxy settings were not touched.
