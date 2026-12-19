# Batch A11 — trainer authoring and delivery (TRN)

**Verified (blue) this batch: 4 rows** — TRN008, TRN014, TRN025, TRN048. Blue total: 312 → 316 of 2,010.
Far below the 50–100 target. Every row traced turned up real faults, so each took a fix and a service; rows were not marked on a read-through. TRN005–007 and TRN041 (lesson/version routes in `content.ts`) were read in full and showed no fault on the server side; they stay unmarked because the LessonBuilder screen was not traced.

**Not compiled against Prisma, not run live** (no `node_modules`, no network). Done: new libraries unit-tested (22 tests incl. relative-imports guard pass), `scripts/audit-routes.mjs` passes (936 routes, +1 DELETE). Run `npx prisma generate && npx tsc --noEmit` in both apps first. `docs/openapi.json` was not regenerated; run the generator. No migration.

## Faults found and fixed
| Row | Fault | Fix (service) |
|---|---|---|
| TRN008 | Deleting a file checked lessons only: a file used as a lesson attachment, student submission, marker feedback or evidence could be deleted, leaving dead links. A filename with an en dash or accent made the Content-Disposition header throw, so the file could not be opened. | `lib/media-usage(.db).ts`; `lib/content-disposition.ts` |
| TRN014 | **Any trainer could overwrite any assessment's rubric; any signed-in user could read any rubric.** Totals compared with `!==`; blank/duplicate names accepted (marking matches by name); rubric rewritable after marking; builder always opened blank, no remove button. | `lib/rubric-rules.ts`; `routes/rubrics.ts`; `TrainerRubrics.tsx` |
| TRN025 | Withdrawn students markable; a duplicate student gave a 500; time-of-day created extra sessions; future days accepted; history returned whole student records. | `lib/attendance-rules.ts` |
| TRN048 | Hours 1.5 (integer column) gave a 500, 1e9 accepted; `javascript:` evidence links; no remove; GET open to any user. | `lib/cpd-rules.ts`; DELETE route; screen |

## Behaviour changes
- Rubric: locked once any submission is marked against it (409). Students see it only for published assessments of courses they can open.
- Files in use by student work or evidence can no longer be deleted by anyone, admins included.
- Attendance: no future dates; one session per UTC day. CPD hours are whole numbers, 1–200.

## Spotted, not fixed (next batch)
- `POST /interventions` lets any trainer write a note about any student, and `GET /interventions/student/:id` lets any trainer read any student's notes (same class of fault as A10 STU033/STU048). Belongs to the at-risk rows.
- `POST /timetable` (registrar) does not check the course exists or that end is after start.

## Not reached
TRN005–007, 010, 011, 013, 016–020, 022, 023, 026, 033–035, 041 and the other unmarked Built rows.
Tests: `tests/lms-a11-trainer.test.ts` (22).
