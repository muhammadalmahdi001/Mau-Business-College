# Test execution and results (cumulative through Batch 4)
Run: `npm test` (= `tsx --test tests/*.test.ts`); typecheck: `npm run typecheck`. Raw output: `registry/test-results.txt` (written by every register build, never hand-edited).

| Item | Result |
|---|---|
| Unit tests | 549 run, 549 passed, 0 failed, 0 skipped (includes 6 server-side React render tests) |
| Typecheck (tsc strict) | clean (with `types/shims.d.ts` standing in for @types/node/react) |
| Services with >=1 named test | 535 of 535 |
| Gateway role-enforcement test | every role-restricted service rejects a role outside its list |
| Test files | b1: core-id-map, evid-qual-fol, asmt-cont-assr-ver, domain-b, domain-c, gateway, frontend-lib; b2: b2-a, b2-b, b2-c, b2-d; b3: b3-a, b3-b, b3-c; b4: b4-a … b4-g (services), b4-h (React render) |

Two Batch 2 tests initially failed because my test expectations were wrong (VER-009 ratio logic with a single evidence item; NITA-019 counted two instrument issues; CDACC-021 date arithmetic); one (ASMT-022) had badly designed fixture data. In each case the service behaviour was correct and the test was corrected - recorded here for transparency.

Batch 3 test corrections are listed in `docs/BATCH3_NOTES.md`; Batch 4 corrections, bugs found and tooling fixes are in `docs/BATCH4_NOTES.md`.

## NOT run / not covered (stated plainly)
SQL migrations (no PostgreSQL), integration tests (no host repo), browser, keyboard, screen-reader and mobile tests (components are only rendered server-side with react-dom in b4-h), load/concurrency tests, backup-restore drills, host LMS regression suite (POE-TST-026). No result for any of these is claimed.
Test names start with the feature code they verify; the register marks a feature BUILT only if such a test passed.
