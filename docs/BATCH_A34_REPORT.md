# Batch A34 report

**Result: 73 rows finished — 71 blue, 2 black.** Register now: Built 1114  Verified(blue) 1108  Black(built, untested) 6  Built-not-marked 0.
(61 pre-planned rows: QUIZ 13, QA 12, TRN 19, STU 17; plus 12 CAL rows taken from the next-best module so the 70 target was met.)

## Black rows (built end to end, not testable here)
| Row | What could not be tested |
|---|---|
| QUIZ029 Code questions | No sandboxed code runner. Questions, authoring, rubric-check suggestions and the marking-queue hook work; running test cases needs `CODE_RUNNER_URL`. Without it the suggestion says "tests were NOT run". |
| STU043 Offline sync | No browser / service worker / unreliable network. Server sync (idempotent, conflicts, results) and `frontend/src/lib/offlineQueue.ts` exist; only the rules are unit-tested. |

## What was verified, and how (be honest about the limit)
* Pure rules for every cluster have unit tests: `backend/tests/lms-a34-{quiz,qa,trn,stu,cal}.test.ts` (15+10+16+12+8 tests, all passing).
* Whole-repo guards pass: route inventory, ops-config ↔ routes (393 actions, 0 mismatches), migration/schema consistency, API guard allow-list, relative imports, and the new `scripts/audit-prisma-fields.py`.
* **Not run:** `tsc` (no `node_modules`/network), a database, a browser. Services and routes were syntax-checked and field-audited only. The first agent with a database should run the migration `20261101090000_a34_registry_ops` and smoke-test one endpoint per cluster.

## Bugs found and fixed along the way
* Duplicate Prisma model: A34 first re-declared `StudyGroup`/`StudyGroupPost` (already existed) → removed, rebuilt STU030 on the existing tables + `StudyGroupMeta`, hooked its rules into `routes/content.ts`.
* Wrong field names caught by the new audit: `Course.isPublished`, `Assessment.questions`, `Enrollment.status:"ACTIVE"`, `DirectMessage` relations, `Assignment.isPublished`.
* Route inventory missed routes declared through a router alias (`const R = router`) and through a helper taking a path variable → declared literally; documented in CODEMAP.
* Public `.ics` feed tripped the unguarded-endpoint test → allow-listed with its reason.
* Reminder logic: a late sweep would also create the older 24 h reminder after the 1 h one → nearer reminder now supersedes larger offsets (test added).
* `attemptKey`/timings: timing question ids are validated against the quiz's unit, not the client's claim.
* Auto-submit now respects network grace time; auto-submit sweep and deadline use the same extra-minutes function.
* A few test expectations were wrong (boundary inclusive, overlapping pairs) and were corrected after reasoning, not by loosening.

## Where decisions are switchable
`SystemSetting` keys (default off): `qa.changeApproval.{curriculum,assessment,course}`, `trainer.examCreation.requiresGrant`, `trainer.sensitiveRecords.restricted`, `trainer.capacityHoursPerWeek`. Env switches: `QA_REVIEW_SWEEP_ENABLED`, `HANDOVER_SWEEP_ENABLED`, `REMINDER_SWEEP_ENABLED`, `ASSESSMENT_REMINDER_SWEEP_ENABLED` (set `false` to stop a sweep), `CODE_RUNNER_URL`/`CODE_RUNNER_TOKEN`.

## For the next agent
`docs/CODEMAP.md` (rewritten) and `docs/NEXT_BATCH.md` (A35: FDB 20 + COM 23 + EXT 17 rows with per-row design and the old code path to hook).
