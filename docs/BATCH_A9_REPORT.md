# Batch A9 — student experience and trainer workspace (first part)

**Blue this batch: 25** (STU 16, TRN 9). Total blue is now 298 of 2,010. Short of the 50–100 target: every row was traced screen → API → database, and tracing found a real fault in most of them, so each took a fix and a service rather than a mark.

Blue: STU001–005, 007, 008, 016, 018, 021–024, 031, 047, 050 · TRN001, 002, 004, 009, 028, 029, 031, 037, 039.

## Bugs fixed (each with a dedicated service)
| Area | Problem | Fix |
|---|---|---|
| Dashboard / progress | Course list, progress and deadlines were built from the unit alone: draft, archived and template courses appeared; course-level enrolments ignored | `lib/student-course-scope(.db).ts`, used by `/me/dashboard`, `/lms/progress/me`, `/self/announcements` |
| Learning paths | A withdrawn attempt hid a completed one; any programme's path readable by id; no progress or next step | `lib/learning-path-progress.ts`, Roadmap shows "x of y required steps · Next: …" |
| Lesson un-complete | In-order course kept later lessons complete while locked | `completionsToClear` in `lesson-sequence.ts` |
| Course overview | Description and unit loaded but never shown | `StudentCourses.tsx` |
| Bookmarks | Showed lessons rejected on review | `lms-extras.ts` |
| Study journal | No edit, search, limits; unknown unit id crashed (500) | `lib/study-journal(.rules/.db).ts`, edit + search on Notebook |
| Portfolio | `javascript:` links accepted and rendered as href; no edit; no cap | `lib/student-portfolio(.db).ts`, `lib/web-link.ts`, edit on screen |
| Announcements | All-courses feed showed scheduled and cancelled notices | `lib/announcement-visibility.ts`, used by all learner lists |
| Results | `/me/results` returned marker id, integrity flag, similarity score, AI flag | `lib/student-results.ts` (explicit projection; "Awaiting marking") |
| Data export | Nothing the student wrote or did while learning | `lib/student-learning-export(.db).ts` |
| Trainer dashboard | Head-count by unit; ungraded included drafts and withdrawn | `lib/trainer-workload.ts` |
| At-risk / analytics / per-student | Withdrawn students counted; raw marks compared as %; pass rate fixed at 50 (pass mark 40); any student id readable | `lib/trainer-insights.ts` (atRiskFlags, cohortStats, engagementStats), roster check |
| Office hours | Anyone could create slots; invalid/overlapping times; `javascript:` join links | `lib/trainer-student-comms.ts` |
| Messaging | Any user could message any user id; no limit; no notification; students pasted a trainer user id | same service + `lib/trainer-student-comms-db.ts`, `GET /trainer-self/my-trainers`, trainer picker |

## Verification and limits
* `tests/lms-a9-student.test.ts`: 21 tests, pass. Full backend run: no regressions; the 10 files that fail need zod, Prisma, express or jsonwebtoken (not installed here).
* A script matched 339 student/trainer API calls to backend routes: none dead (the few it flagged are default-exported routers it could not parse; each was confirmed by hand).
* **Not compiled against Prisma or run against a database or browser; screens not type-checked.** Run `npm ci`, `prisma generate`, `tsc`, `npm test`. No migration.
* **Behaviour changes:** `completedUnitsCount` on the dashboard counts distinct programme units; trainer "ungraded" and head-counts are lower where they used to include withdrawn students; students can no longer message anyone but the trainers of their courses.
* Zod schemas in the new services (journal, portfolio) were not executed here; their pure rules were.

## Found, not fixed
* Raw `<a href={stored url}>` remains on several admin and trainer screens, including `TrainerEvidenceReview.tsx` (matters for TRN034). Use `safeWebLink` from `lib/web-link.ts`.
* Not traced, left green: STU009, 013, 017, 019, 020, 025, 027, 028, 032, 033, 036, 037, 039, 041, 042, 044, 048 and TRN005–008, 010, 011, 013, 014, 016–020, 022, 023, 025, 026, 033–035, 041, 048.
