# Batch A7 — assignments, scheduled grade release, moderation, gradebook visibility

**Blue this batch: 39** (ASN 35, GRD 4). Total blue is now 218 of 2,010. **Gap found (stay green): ASN033, ASN054.**
Below the 50–100 target: every row was traced screen → API → database and fixed where wrong; no rows were marked on reading alone. Next: GRD (rest), QUIZ, STU, TRN.

Blue: ASN001–005, 008–013, 016–021, 024–027, 029–031, 036–038, 043, 046–050, 052, 053 · GRD017–020.

## Bugs fixed
| Area | Problem | Fix |
|---|---|---|
| Group files | A group member could not open a teammate's file | `lib/assignment-access.ts` `canOpenAssignmentFile` |
| Held grades | Legacy `my-submission` returned score, feedback, marker id | `studentSubmissionView` |
| Uploads | `.txt` rejected although selectable as an accepted type | `text/plain` rule in `media-policy.ts` |
| Grade release | No scheduling | `Assignment.gradesReleaseAt`, time-aware visibility, `releaseScheduledGrades` job (skips if moderation pending), trainer field |
| Resubmission | Invitation raised the limit for the whole class; could not reopen a closed deadline | `Submission.extraAttempts`, `resubmitUntil`; 1–60 days |
| Groups | No trainer screen to place students | Panel in `TrainerAssignments` |
| Legacy create | No creator, audit or notice | `content.ts` |
| Peer review | Any account could review any submission | `peerReviewVerdict` (still no allocation/screen) |
| Gradebook | Student view ignored a quiz's own visibility | `lib/grade-visibility.ts` |
| Data export | Included held and hidden marks | masked in `self-service.ts` |
| Moderation | No screen for QA/exam staff; no "final mark" button; adopted mark left stale penalty fields | `/admin/assignment-moderation`, `GET /assignments/moderation/queue`, adopt checkbox, consistent fields + notice |
| Reports | Similarity, moderation and analytics shown as raw JSON | tables / labelled grid |

## Verification and limits
* 25 new tests (`tests/lms-a7-assignments.test.ts`) pass. Full backend run: 336 pass; the same 9 files fail on missing packages (zod, Prisma, express, jsonwebtoken), not assertions. Route audit and ownership audit pass (923 routes).
* **Not compiled against Prisma, not run against a database or browser.** Screens were syntax-checked only. Run `npm ci`, `prisma generate`, `tsc`, apply migration `20261018090000_assignment_grade_release_schedule`, then build the frontend.
* Plagiarism check is word overlap on typed answers only.
* Status looks understated: ASN040–042 (inline, audio, video feedback) exist in code but are marked Not built; not touched.
* Access to an assignment is by unit enrolment, not course.
