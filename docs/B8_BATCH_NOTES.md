# B8 — live browser verification of the portal extension register

## Result
`PORTAL_EXTENSION_REGISTER.xlsx`: Partial 188 → 174 (Done 449 → 463). 14 rows flipped to Done after being exercised in Chromium against the live API and PostgreSQL:
QMS-013, 020, 029, 033 · CNL-008, 009, 010 · ATT-010, 011, 012, 014 · TVC-017, 028, 033.
Two B7 rows stay Partial with an honest gap: ATT-003 (employer verification not completed end to end), TVC-030 (clause-to-assessment mapping not run).

## Code change
`backend/src/routes/courses.ts` — GET /api/courses/:id now applies the active finance access policy (`view_content`) to learners: 403 `FINANCE_ACCESS` when blocked, `financeNotice` in the response on "warn". Staff are never gated; if the policy check throws, the learner is let through and the error is logged.
Not typechecked with tsc (out of memory on a 4 GB box); verified by behaviour only.

## How it was run
- PostgreSQL 16 on :5439, all 55 migrations applied in order with psql.
- Prisma engine cannot be downloaded here: `npm i --no-save prisma@6.19 @prisma/client@6.19 @prisma/adapter-pg@6.19 pg`, then generate from a copy of schema.prisma with `engineType = "client"` and `PRISMA_SCHEMA_ENGINE_BINARY=/bin/true PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1`.
- `scripts/b8-e2e/withstack.sh "<cmd>"` starts API :4040 + Vite :5173, runs the command, stops both (background jobs do not survive between shell calls). `h.py` is the Playwright harness (login via API, token in localStorage).

## Known open items
- Flow scripts failing against a freshly seeded DB: b4-flows-qa-hod 9/40, b6-flows-qms 54/67, b7-flows-qa 84/90, b4-flows-executive 33/34; b6-flows-eng and b4-flows-b4 crash. Causes not yet confirmed (several look like missing fixture data).
- ~100 of the remaining Partials name a real missing capability and need code, not testing.

## Bug fixed (found by clicking)
`"HOD"` is not a Role (the enum value is `DEPARTMENT_HEAD`). It sat in QMS_READ (b6-obj-service.ts), the ODeL read list (b6-ode-service.ts) and ATT_READ (b6-agr-service.ts). Prisma rejected the `in:` list, so GET /registry-b6-qms/objectives/owners returned 500 (no one could set a quality objective) and heads of department were refused on those screens. Fixed in all three. On a freshly rebuilt DB: b6-flows-qms 67/67, b6-flows-att 62/62, dpr 71/71, ict 78/78. b6-flows-eng still crashes (not diagnosed).

## Browser harness notes
- Playwright auto-dismisses confirm() dialogs; h.py now accepts them (needed for "Run the sweep").
- Reset the test DB with scripts/b8-e2e/resetdb.sh; many flows pollute shared fixtures (e.g. accepted completions end the shared placement), so rerun flows on a clean DB.

## Code added in B8 (each proven by a live script)
| Row | What was built | Proof |
|---|---|---|
| IAM-036 | `lib/jwt-claims.ts`: tokens carry iss/aud/exp, every verify point enforces them | `scripts/b8-jwt-flow.ts` 12/12 |
| NTF-010 | `lib/subject-redaction.ts` applied in `notify.ts` (dispatchRaw), `delivery-core.ts` (push) and `gov-common.notify()` | `scripts/b8-ntf-unit.ts` 10/10 + live log line |
| SCR-009 | (no code change needed) path-traversal / zip-slip / symlink tests | `scripts/b8-scr-path-flow.ts` 28/28 |
| SCR-031 | **Bugs fixed** in `b5-std-service.ts`: award overselling (advisory lock) and duplicate-apply 500s (409/retry) | `scripts/b8-scr-race-flow.ts` 6/6 |
| ADS-011 / APP-008 / APP-009 | `SMS_GATEWAY_BASE_URL` override; SMS no longer repeats the subject | `scripts/b8-sms-flow.ts` 15/15 (local gateway) |
| SCR-027 | `scripts/review-migrations.py`, `backend/prisma/migration-reviews.json`, `docs/MIGRATION_REVIEW.md` | exit 0 clean, exit 1 on a planted DROP TABLE |
| DPR-041 | `lib/b4-dpr-odpc.ts`, route `GET /notification-assessments/:id/odpc-draft`, `OdpcNoticeBox` on the assessment screen | `scripts/b8-odpc-flow.ts` 18/18 + Chromium |

New optional env vars: `SMS_GATEWAY_BASE_URL`, `COLLEGE_NAME`, `ODPC_REGISTRATION_NO`, `DPO_NAME`, `DPO_EMAIL`, `DPO_PHONE`, `JWT_ISSUER`, `JWT_AUDIENCE`.
NOTE: tokens issued before this batch have no iss/aud and are refused, so everyone signs in once after deploy.

## Other bugs found by clicking and fixed
- `"HOD"` is not a Role: fixed in b6-obj-service, b6-ode-service, b6-agr-service (backend) and role-access.ts (frontend, two desks).
