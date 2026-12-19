# B4 batch notes

## What was done
1. B2 and B3 run for real: PostgreSQL 16 plus an engine-less Prisma 6.19 client with the pg adapter (official Prisma 5.22 engines cannot be downloaded here). Both migrations applied with psql. Live HTTP flows for all five slices (workflow, HR, governance, executive, applicant) pass, and 37 B2/B3 screens render in Chromium. Re-running the flows is not idempotent.
2. Bugs found and fixed: circular import crash in `a45-ai-catalog.ts` (lazy proxy); HR `/reports/:key` param name; AUDITOR/ICT_ADMIN refused on HR gate coverage routes; governance services used the wrong gate domain (new `governance_registers`); `closeCycle` 500 for unknown cycle (now 404); regulatory deadline routes refused Registrar/QA/Board; `adm-comms` bypassed the A35 delivery pipeline (now `dispatchNotification`, email verified against a local SMTP sink, SMS not tested); `importStaff()` had no actor or gate (added, plus a route gate); Expense had no department (added, migration).
3. assertCapability on thresholds-save, workflow.reverse and admissions.over_capacity: already enforced in the services; verified live.
4. Rule tests added: `backend/tests/b4-rules.test.ts` (28 tests): workflow config, grievance routing, board access, exec trends, exec staff performance, eligibility `evaluateAll`, plus the B4 rules. With B2/B3 rule tests: 79 pass.
5. New features (rows stay Partial, see below): DPR-033, DPR-042, DPR-049, QMS-018, HOD-012, and DIR-007 department spend.

## Verified live (HTTP against PostgreSQL, all checks passed on a first run)
`scripts/b4-flows-b4.ts` (60 checks: DIR-007, DPR-033/042/049), `b4-flows-qa-hod.ts` (40 checks; 38 on the first run, the 2 misses were wrong test expectations, fixed), `b4-flows-import.ts` (5). They cover role refusals, maker-checker, state locks, validation, the 72-hour clock, expiry updates on ProcessorRecord, and department tagging. Screens for all six new pages were opened in Chromium per role with live data; Trainer is redirected from them.

## Not verified
- Forms on the new screens were not clicked or submitted in a browser.
- Official Prisma engines and `prisma migrate` were not run.
- SMS delivery. APP-008/009/ADS-011 email only against a local sink.
- The retention job does not read `heldClasses()` yet, so DPR-033 records exceptions but does not enforce them.
- The B2/B3 rows were not re-marked one by one; their flows pass but they stay at their B3 status.
- Full backend test suite was not run; frontend: tsc clean, 925 vitest pass, vite build ok. `check-migrations.mjs` clean (52 migrations), openapi regenerated (3,671 operations).

## Volume (honest)
New backend source (services, rules, routers): 989 physical lines, plus 193 lines of schema fragments. New frontend screens and pages: 853 lines. Tests and scripts (not counted): about 913. The targets of 10,000 backend and 5,000 frontend lines were not met, and 21 of the 26 Unbuilt rows are still Unbuilt. Of the 26: five built (DPR-033, DPR-042, DPR-049, QMS-018, HOD-012).

## Register
DPR-033, 042, 049, QMS-018, HOD-012, DIR-007: Partial with the gap stated. APP-008, APP-009, ADS-011: evidence updated, Partial. Totals: Done 445, Partial 171, Other module 97, Unbuilt 21. No row was moved to Done.
