# Batch A6 report — lessons, files, curriculum approval

**Result (A6 + A6b): 88 features marked blue — 36 in the first pass and 52 in the continuation (A6b, below). Total blue is now 179 of 2,010.** A further 4 rows were traced and marked "Gap found" (ENR005, CMP032, CMP034, CMP035): they were overstated as Built and stay green. Partial and Not built rows were not touched.

## What "blue" means here
Traced from the screen to the API to the database. Where I found a gap it was fixed, given its own service file and tested. **Nothing was compiled against Prisma or run against a live database** (no dependencies or network in the sandbox). Pure rules run under `tsx --test`; route and UI edits were syntax-checked and type-checked only against stubs.

## Bugs found and fixed
| # | Where | Problem | Fix (service) |
|---|---|---|---|
| 1 | complete / uncomplete / offline sync | Any student could mark any lesson complete (other courses, drafts) | `lib/lesson-completion.ts` |
| 2 | QA reject | A never-approved edit was **published** on reject; reject also rolled back already-approved lessons | `lib/lesson-approval.ts` + audit, notice to trainer, optional reason |
| 3 | schedule | Old `publishAt` survived publish → unpublish; sweeper re-published the lesson | `lib/lesson-publication.ts` |
| 4 | version restore | Deleted file in the snapshot caused a 500 | `lib/lesson-restore.ts`, warnings shown in builder |
| 5 | staff completion view | `canTeachCourse(...) \|\| roles` un-awaited; oversight roles never admitted; any student id accepted | `canViewCourseAsStaff` + enrolment check |
| 6 | duplicate lesson | Lost tags/category/offline flag; SCORM copy was an empty player | `lib/lesson-copy.ts` |
| 7 | broken links | Only library resources were checked | `lib/lesson-links.ts`, `POST /content/course/:id/link-check`, `LessonLinkCheck.tsx` |
| 8 | media library | Co-trainers/assistants could not see course files | `teachingCourseFilter` |
| 9 | curriculum | Semester beyond programme length; duration cut below existing units; duplicate code reported as "programme doesn't exist"; code/semester not editable | `lib/curriculum-rules.ts` |
| 10 | programme approval | No UI; stackable approvals | `ProgrammeApproval` panel + guard |

A regression I introduced mid-batch (a plain save cancelling a draft's schedule) was caught and fixed before packaging; it is covered by a test.

## Blue this batch (36)
CNT001–007, 010, 012–014, 017, 020–022, 024, 028, 029, 031, 033, 035, 036, 041, 047 · FIL001–004, 013, 014, 016, 017 · CRS026, CRS037 · CMP001, CMP021.

## Not marked, and why
- **CNT026/027** — no next/previous navigation and no enforced sequencing in the student course page; **CNT049** not traced.
- **CRS008–010, 027, 031, 038, 041, 042** and **CMP003–035 (other)** not yet traced.
- **ENR, LIB** not started.
- **Learning-outcomes API** (`routes/learning-outcomes.ts`): no validation, any trainer can edit any unit's outcomes, raw Prisma errors returned. Belongs with the EXM batch; not fixed.

## Tests
`backend/tests/lms-a6-content.test.ts` — 8 tests, passing. Existing suites run alongside (tp-libs, lms-a5, static-guards, course-pacing) passed before changes; not re-run after.

## Files
New: `lib/lesson-{publication,approval,restore,completion,copy,links}.ts`, `lib/curriculum-rules.ts`, `components/lesson/LessonLinkCheck.tsx`.
Changed: `routes/content.ts`, `routes/lms-extras.ts`, `routes/media.ts`, `routes/curriculum.ts`, `lib/course-access.ts`, `CurriculumTools.tsx`, `AdminCurriculum.tsx`, `TrainerLessonBuilder.tsx`, `AdminQaGovernance.tsx`.


---

# Batch A6b — course, enrolment, library and competency rows (52 blue)

**Blue (52):** CRS008, 009, 010, 027, 031, 038, 041, 042 · CNT026, 027, 049 · ENR001–004, 009–011, 021, 023, 024, 026 · LIB001, 004, 006, 007, 009, 010, 011, 014, 016–020, 025, 036, 041, 043 · CMP003, 005, 009, 012, 014, 015, 016, 023–026, 028, 033.
**Gap found, not blue (4):** ENR005 (no enrolment approval workflow exists), CMP032 (RPL has no link to evidence or students), CMP034 (programme review is a log, not a workflow), CMP035 (no regulation source/version or curriculum mapping).

## Bugs found and fixed
| Area | Problem | Fix (service) |
|---|---|---|
| Curriculum | The previous pass overwrote `curriculum-rules.ts` and dropped four exports `routes/curriculum.ts` imports | restored; `tests/relative-imports.test.ts` now fails on any missing named import |
| Courses | Live courses could be re-pointed to another unit; unknown unit/trainer gave raw FK errors; description could not be cleared | `course-mapping(.ts,-db.ts)` |
| Grades | Weights editable after results approval | `grading-config(.ts,-db.ts)` |
| Announcements / certificates | Errors returned as `{error}`, which the UI never reads | `course-announcements.ts` |
| Progress / analytics | Percentages above 100%; withdrawn students counted | `course-progress`, `lesson-analytics` |
| Evaluations | Open to anyone forever; no anonymity threshold | `course-evaluation(.ts,-db.ts)` + `CourseEvaluationSetting` |
| Learning paths | Drafts visible to learners; no edit | `learning-path-rules.ts` |
| Lessons | Sequential order only cosmetic | `lesson-sequence(.ts,-db.ts)` + `Course.sequentialLessons` |
| Enrolment | Registrar path skipped Moodle sync and courseId; re-registering after withdrawal hit the unique key (raw 500); withdraw accepted completed/failed rows; roster mixed other courses and withdrawn students; no export | `enrolment-eligibility.ts`, `enrolment-service-db.ts` (single, bulk, withdraw, roster), CSV export, bulk panel |
| Student course list | Hid completed courses, listed archived/template/draft courses | `studentCourseList` |
| Library | Restricted links and excerpts leaked via federated search, bookmarks, reading lists, semantic search and the AI librarian; connectors ran serially with no timeout; no citation generator; bookmarks never counted as usage; reading lists could not hold anything from the UI; no edit/delete of resources | `library-access`, `library-metadata`, `library-catalogue`, `library-citation`, `library-analytics`, `library-db`, `repositories/run-connectors` |
| Competency | Evidence could be reviewed twice; any employer could verify any student; duplicate records; any trainer could rewrite another unit's mappings; outcome routes open to any trainer and students could read questions with answer keys | `curriculum-coverage(.ts,-db.ts)`, `learning-outcomes-db.ts` |
| New reports | None existed for outcome coverage, competency completion, gaps, evidence sufficiency, outcome attainment | `routes/curriculum-reports.ts`, `CurriculumCoverage.tsx` |

## Verification and limits
* New tests: `lms-a6b-courses` (19), `lms-a6b-lessons` (9), `lms-a6b-enr` (10), `lms-a6b-lib` (17), `lms-a6b-cmp` (14), `relative-imports` (1) — all pass. Full backend run: 311 pass; the 9 failing files all stop at `Cannot find package` (zod, Prisma, express, jsonwebtoken are not installed here), not at assertions.
* The route audit (`audit-routes.mjs` and `--ownership`) passes with the new routes.
* **Not compiled against Prisma, not run against a database or a browser.** Route and screen edits were syntax-checked only. Run `npm install`, `prisma generate`, `tsc` and the two new migrations (`20261017090000`, `20261017100000`) before relying on any of it.
* The library connectors were not called (no network). Their orchestration, timeout, redaction and de-duplication are tested; each external API's response shape is as before. EPrints/Greenstone (OAI-PMH) still filter only the first harvested page.
* CMP009 maps evidence to a competency, not to a specific practical activity.
