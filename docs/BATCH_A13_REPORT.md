# Batch A13 — gradebook, grading and results

23 rows traced and marked blue (checklist now 394 blue). Only rows read through route → service → screen were marked.
Rows: GRD001, 002, 004, 005, 007, 008, 011, 013, 023, 026, 027, 028, 029, 031, 032, 043, 044; TRN017–020, 022; RPT008.
Not traced, left green: GRD030, GRD041, TRN016, TRN023.

## Faults fixed
1. Gradebook overall disagreed with the recorded final grade (missed past-due work left out; no-weights case averaged items equally). The gradebook now calls `finalCourseGrade`, the same function that records the grade.
2. Competency-based assignments showed "to mark" for ever; now Competent / Not yet competent, outside the percentage.
3. Held assignment grades counted in the trainer's overall before release.
4. Marks import: rows past 1,000 silently ignored; not transactional; stale late penalty kept; students not told; draft assignments accepted.
5. Result-publication notice sent when quiz visibility still hid scores.
6. Exam statistics and board export used best attempt regardless of grading method.
7. Plain grade left a stale rubric breakdown.
8. CSV formula guard missed tab / carriage-return starts.
9. Grade history closed to oversight roles; course comparison ignored co-trainers; student gradebook ignored the My-courses list; unsafe download filenames; change requests allowed for unapproved results; top/bottom lists overlapped.
10. Trainer gradebook screen: emptied mark box saved 0, max hard-coded 100, no feedback box, one failed save hid the others.
11. Student results had no percentage, letter, pass/fail or rubric breakdown, and no route into a review request.

## New / changed
New: `lib/gradebook-rules.ts` (pure), `lib/gradebook-service.ts`, `lib/course-roster-db.ts`, `tests/lms-a13-gradebook.test.ts` (14 tests).
Changed: `routes/lms-extras.ts`, `routes/exams.ts`, `routes/me.ts`, `lib/exam-service.ts`, `lib/student-results.ts`, `lib/quiz-engine.ts` (toCsv), trainer and student pages listed in the checklist notes.
Additive only: no endpoint removed; response shapes only gained fields (`outOf`, `passed`, `percent`, `letter`, `breakdown`, `states`, `notifiedNote`).

## Verification limits
Full suite 447 pass / 11 fail; the same 11 fail on the untouched A12 upload (missing `@prisma/client` / `zod` in this sandbox). Edited files parse. Nothing was compiled against Prisma types or run against a database: run `npm run build` and the suite in your environment before trusting the blue marks.
