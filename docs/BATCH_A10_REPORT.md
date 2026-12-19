# Batch A10 — student experience (STU) and peer review (ASN033)

**Verified (blue) this batch: 14 rows** — STU013, STU017, STU019, STU020, STU027, STU028, STU033, STU036, STU037, STU039, STU041, STU044, STU048, ASN033. Blue total: 298 → 312 of 2,010.
That is far below the 50–100 target. Every row traced turned up a real fault, so each took a fix and a service rather than a mark; rows were not marked on a read-through alone.

**Not compiled against Prisma, not run live.** The review environment had no `node_modules` and no network. Checks that were possible: the new pure libraries are unit-tested (26 tests, pass), every changed file parses (esbuild), every relative import resolves, every Prisma field name used was checked against `schema.prisma`, `scripts/audit-routes.mjs` passes (931 routes) and `docs/openapi.json` was regenerated. Run `npx prisma generate && npx tsc --noEmit` in both apps before relying on this.

**Migration (unapplied):** `20261019100000_assignment_peer_review`, two additive columns: `Assignment.peerReviewsPerStudent INTEGER NOT NULL DEFAULT 0` (peer review stays off for every existing assignment) and `CompetencyEvidence.fileAssetIds TEXT[]` (existing rows get an empty list).

## Batch numbering
The upload was named A9 and already held the A7, A8 and A9 reports, so this is A10.

## Faults found and fixed
| Row | Fault | Fix (service) |
|---|---|---|
| STU013 | `/exams/available/mine` and `/timetable/mine` walked every enrolment (withdrawn too) and every course of the unit, so draft, archived and template courses appeared. No exam calendar existed. | `lib/student-assessment-scope(.db).ts`; both routes use the "My courses" rule; new `GET /exams/calendar/mine` and `ExamCalendarPanel` on the Timetable page |
| STU017, STU044 | Notes and activity showed titles of lessons later unpublished or rejected; repeated views pushed real work off the feed; downloads were missing | `lib/student-lesson-tools.ts` |
| STU020 | A download of a deleted file was recorded and returned a dead link | `canServeAttachment` (410, not recorded) |
| STU039, STU041 | Saved preferences were never applied anywhere; low-bandwidth changed only after reload; non-boolean values reached Prisma; errors used `{ error }` while screens read `{ message }` | `lib/accessibility-prefs.ts` (backend); `frontend/src/lib/accessibility.ts` applied in `PortalShell`, CSS in `index.css`; cleared on sign-out |
| STU027 | Support page could not list tickets or take a rating; no category or course; ticket response exposed assignee and AI-handling fields; no cap | `lib/learning-support.ts`; category stored as a subject prefix (no migration) |
| STU036, ASN033 | No reviewer allocation, no screen, reviewer ids visible to the author | `lib/peer-allocation(.db).ts`: computed (not stored) allocation, review window after the deadline, anonymous work and reviews, allocated reviewers can open the files; trainer field on the assignment form; `StudentPeerReview` page |
| STU019 | The library showed a star on saved items but never listed them; a refused save was silently swallowed | `SavedResourcesPanel` (list, notes, remove); errors now shown |
| STU028 | **Any signed-in user could start topics and post in any course's forum.** Replies could point at another forum's post; no length limit or removal; raw user ids returned; students had to type a course ID | `lib/forum-rules.ts`; course access on every route, 5000-character cap, 6 posts a minute, 3 topics a day for students, author names, removal (own unanswered post, or course staff), course picker on the student page |
| STU033 | Evidence was a link only. **Every trainer saw and could decide every student's pending evidence.** | `lib/evidence-rules.ts`; photo, video and document upload (5 files, own uploads, not reused, owner/reviewer-only access); trainers limited to students on units they teach |
| STU037 | A student could rate any course of an enrolled unit (including draft, archived, template); two simultaneous submissions both got through | "My courses" rule; the earliest submission wins (`isEarliestResponse`) |
| STU048 | **Any trainer could award any badge to any student in the college**; an unknown id gave a 500; the student was not told | `lib/badge-awards.ts`; a trainer must teach the student, 404 for unknown ids, one notification on first award |
| (no row) | **Assignment Centre never loaded.** It read `.id` from `/me/courses`, which returns `courseId`, so no course was ever selected and no assignments listed. | `StudentAssignments.tsx` |

**Effect on earlier marks:** the ASN rows verified in A7 were traced on the server side, but their student screen could not load a course list until this fix. Their blue marks are unchanged; re-check them in a running build.

Full pure suite here: 410 tests, 400 pass; the 10 failing files all stop at a missing package (`zod`, `@prisma/client`, `express`, `jsonwebtoken`) and none touch this batch.

## Behaviour changes to know about
- With peer review off for an assignment, students can no longer post a peer review on it (before, any classmate could after A7). Trainers switch it on per assignment (0–5 reviews each).
- Peer review opens at the deadline, or at the hard cutoff when late work is accepted.
- Forum topics: students may start 3 a day and post 6 a minute; they can remove their own post only until someone replies.
- A trainer now sees and reviews competency evidence only for students on units they teach; before, all trainers saw all of it.
- Trainers can award a badge only to students on their own courses.
- Students can only flag low, normal or high priority on a ticket; "urgent" is stored as high. A student may hold 10 open tickets.

## Traced, no fix needed, not marked
STU025 (grade breakdown): server side follows the grade-visibility rules; the screen was not traced.
STU032 (competency portfolio): the evidence path is fixed above; the passport display itself was not traced, so it stays unmarked.

## Not reached
STU009, STU025, STU032, STU042 and TRN005–026, 033–035, 041, 048.

## Tests
`tests/lms-a10-student.test.ts` (19) and `tests/lms-a10-peer.test.ts` (7).
