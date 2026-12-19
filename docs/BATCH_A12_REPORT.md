# Batch A12 report

55 rows are now blue (verified): 20 EXM, 19 QBN and 16 in TRN, ADM, ANA, RPT, INT, APL, ACC, CBA and EXT that run through the same services. Per-row notes and fixes are in the checklist (Verification notes / Fix made).

**Not compiled or run live.** `npm install` cannot reach the registry here, so there was no `prisma generate`, no full `tsc` and no database tests. What did run: `tsx --test` on the pure rules (5 new tests in `tests/lms-a12-exams.test.ts`, pass), `relative-imports.test.ts` (pass), `scripts/audit-routes.mjs`. Other test files fail here only because packages (`@prisma/client`, `zod`, `express`) are not installed; `lms-a3-api-shape` "LMS008" fails on a regex over `routes/media.ts`, which A12 did not touch.

## Services (every row maps to one)
- `lib/exam-service.ts` (+ `exam-rules.ts`): configuration, sitting, marking, moderation, approval, publication, statistics, export, security, incidents, accommodations, appeals.
- `lib/question-bank-service.ts` (+ `question-bank-rules.ts`): bank, approval, versioning, retirement, history, performance, blueprints, paper drawing.

## Main faults fixed
| Area | Fault | Fix |
|---|---|---|
| Blueprint generate (QBN031) | Created an assessment with no questions of its own, so students were given every approved question | Draws the exact fixed paper; topic/outcome/difficulty weights added |
| Legacy MCQ submit | Score = correct / questions found; repeated or foreign ids could exceed 100% | One answers path with enrolment, window, session, deadline |
| Sessions | `/sessions/start` skipped enrolment/window/attempt checks and a second call reset the timer | Shared `openAttempt`, never restarts |
| Autosave | Accepted answers after the deadline | `assertCanAutosave` |
| Accommodations | Extra time never applied; routes open to any user | Applied everywhere; staff only, enrolment checked |
| Double marking | Same person could be both markers; no mark ceiling | Independence, cap, blind marking |
| Approval | Could proceed with ungraded work or open moderation | Readiness blockers; trainer locked out while under review |
| Appeals | No link to assessment, no window, no outcome; re-decision and 500 on missing id | Migration, 14-day window, outcomes; upheld goes to a different officer as an amendment request |
| Question bank | Author could self-approve; edits changed live exams; no retirement | Second-person approval, versions, retire/restore |
| Security routes | Unbounded logs, re-recorded flags, `{error}` bodies | Capped, deduped, audited, `{message}` |
| Board CSV | Formula injection | Escaped |
| Results approval chain | Any trainer could submit/read any course's chain | Course check |

## Behaviour changes to know about
- `GET /exams/questions/:unitId` is staff only and still returns an array (total in `X-Total-Count`); accepts `?status=`.
- A trainer gets 409 `UNDER_REVIEW` on grading while results sit with the examination office.
- Result appeals (types grade/examination) must use `POST /appeals/exam`; the generic route answers `USE_EXAM_APPEAL`.
- Blueprints: counts of 0 are kept (they used to become defaults); distributions must sum to the Bloom total.

## Migration (unapplied)
`prisma/migrations/20261020090000_exam_bank_appeals`: Appeal link columns, ExamBlueprint weights, Question retirement, ExamIncident resolution. Run `prisma migrate deploy` then `prisma generate`.

## Spotted, not fixed
- EXM044 monitoring page has no UI beyond the existing list; EXM047 (sync to an external records system) not traced.
- Blueprint form in `AdminExams.tsx` does not yet expose the three weight fields (API accepts them); readiness blockers are returned by the API but not yet rendered in the gradebook.
- Email/SMS never actually send (known blocker from earlier batches).

## Not reached
About 460 other Built rows remain green. 41 Built EXM/QBN rows were in scope; 39 are blue, 2 are not (above).
