# Batch A8 — quizzes and grade calculation

**Blue this batch: 55** (QUIZ 44, GRD 11 incl. GRD009 built). Total blue is now 273 of 2,010. The two gaps found early (QUIZ053, GRD015) were then built and are blue.
Every blue row was traced screen → API → database and fixed where wrong. Not run live (no database or npm packages in the review environment).

Blue: QUIZ001–003, 005–007, 009, 011–012, 014–024, 026–028, 030, 033–037, 039–043, 045, 047–048, 051–053, 055–056, 058–060 · GRD003, 006, 009, 010, 012, 015, 016, 021, 022, 038.

## Bugs fixed
| Area | Problem | Fix |
|---|---|---|
| Quiz marking | A skipped essay/case-study left the attempt with no score for ever: no row for the marking queue, results could not be released | `settleBlankManual` in `quiz-engine.ts`, used on submit and time-out (`exams.ts`) |
| Question media | Uploaded image/audio/video links expired after 6 hours | stable `/api/media/file/<id>` stored, fresh signed link on delivery (`signed-url.ts`, `quiz-delivery.ts`) |
| Key correction | Regraded approved marks, bypassing the results lock | refused once results are approved (`quizzes-v2.ts`) |
| Time-out | Attempt not recorded for a student with granted extra attempts | extension counted (`exams.ts`) |
| Extensions | Only students who had already attempted could be chosen | `GET /quizzes/:id/eligible-students` |
| Duplicate quiz | Scheduled time not copied | `quizzes.ts` |
| Audit | No record of attempt start, submit or time-out | `attemptAudit`, `GET /quizzes/:id/audit-log`, Audit log panel |
| Submission | Confirmation had no time or reference | receipt line in `StudentExams.tsx` |
| Final unit grade | Ignored category weights and assignments, summed every attempt, ignored work never handed in | `lib/course-final-grade.ts`, used by `results-processing.ts` |
| Forced re-finalize | Looked only for in-progress enrolments, so it skipped every student it was meant to correct | `results-processing.ts` |
| Amendments | Approved amendment never reached the final grade; score could exceed the total; any trainer could request for any course | recompute for that student, ceiling, `canTeachCourse` (`exams.ts`) |
| Manual grade | Accepted a mark above the total | ceiling in `PATCH /exams/submissions/:id/grade` |
| Approval chain | Rejection was a dead end (resubmit gave 409) and another examiner could approve without a fix | sent-back state, resubmit, audit, hidden from examiner queue (`results-approval.ts`) |
| Grade history | Missed all quiz mark changes | `quiz.*` actions included (`lms-extras.ts`) |
| Scheduling | On a practice quiz 'Opens at' did not hold it back, closed it at opening + time limit and disabled the per-attempt timer; five places each carried their own copy of the rule | one rule set in `quiz-engine.ts` used by list, availability, countdown, submit, review; field label explains it |
| Random questions | Topic match was case-sensitive (silently shorter quiz); overlapping rules starved each other; publish check counted rules separately | loose match, overlap-aware draw, `randomShortfalls` at publish |
| Question history (QUIZ053) | API only | History panel with restore in the builder |
| Grade change requests (GRD015) | No way to raise one from the UI | `POST/GET /lms/gradebook/:id/change-request(s)` and a panel in the Gradebook tab |
| Letter scale (GRD009) | Fixed in code | `academic.gradeScale` setting, `getGradeBands`, used everywhere a letter is produced |

## Verification and limits
* 25 new tests (`tests/lms-a8-quiz-grading.test.ts`) pass. `tests/lms-a8-settings.test.ts` needs zod and was not run here. Full backend run: all pure-library tests pass; 10 files fail on missing packages (zod, Prisma, express, jsonwebtoken), including the new settings test. Route audit passes (927 routes).
* **Not compiled against Prisma or run against a database or browser; screens not type-checked.** Run `npm ci`, `prisma generate`, `tsc`, `npm test`. No migration this batch.
* **Behaviour change:** re-running finalization now counts missed work as zero and applies weights. Grades already written change only if finalization is re-run with force.
* Unweighted courses: finalization is marks-weighted, the gradebook overall is a mean of percentages; they can differ.
* Question editor takes a media link; there is no upload button inside it.
* Not traced, left green: QUIZ008, 038, 044, 046 and the rest of GRD; STU and TRN not started.
