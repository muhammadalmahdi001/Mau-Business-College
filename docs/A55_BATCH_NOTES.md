# A55 batch notes

## Backend type errors
`tsc` reports ~4,400 errors when the Prisma client has not been generated; with the client generated the real count was 123. All 123 are fixed; `tsc -p tsconfig.json --noEmit` now exits 0 (needs ~3.4 GB heap: `NODE_OPTIONS=--max-old-space-size=3400`).
Several were runtime bugs, not just typing: User.fullName selects (assignment export, assignments-v2 "marked by"), portfolio review student name, invigilator clash check + "my invigilation" (no Prisma relation to Assessment), examiner evidence review (no course relation on ExaminerAssignment), orderBy on Assessment.createdAt (no such column), primaryOrigin() called without its argument, course-review `unreviewed.length` on an object, `if (false)` dead block in exam-service.
Shared fixes: `fail()` narrowing (return fail), generic `alternativesFor` / `buildRoster`, `courseRoster` rows carry `userId: string`, `ep()` accepts sync handlers, `releasedAnnouncementWhere` typed as a Prisma where.

## Frontend
- New designed screen: /admin/quality-control (QualityControlDashboard.tsx) replacing generated forms for 29 A45/A46 test packs: release verdict, pack grid with state filters, run-history chart, resolvable findings, record-a-run, self-check.
- New designed screens: /trainer/live-room and /student/live-room (shared components/portal/LiveClassRoom.tsx) replacing the generated forms for LIVE013 breakout rooms, LIVE014 polls and live quizzes (vote, open, close, result bars), LIVE016 shared files, LIVE034 class feedback (rating form for students, averages and comments for trainers) and LIVE035 problem reports (report form, trainer queue with resolve).
- New designed screens (round 3):
  - /student/study-groups (StudentStudyGroups.tsx + components/portal/GroupWorkspace.tsx): find or start a study group, shared task board with columns, group chat, shared documents, brainstorm wall with votes, people and contributions, and the community-guidelines acceptance banner.
  - /trainer/discussion-desk (TrainerDiscussionDesk.tsx): create topics with a prompt-quality check, pin/lock, resolve or dismiss reported posts, hidden posts and moderation log, graded-discussion averages, participation balance and learners not yet in a conversation, community guidelines (publish, who has accepted, remind).
  - /trainer/lesson-quality (TrainerLessonQuality.tsx): course accessibility overview, per-lesson accessibility findings, learning objectives with unit-outcome coverage, further reading with a link checker, course glossary.
  - /student/study-aids (StudentStudyAids.tsx): flip flashcards sorted into got-it and again, revision summaries, worked examples revealed step by step (approved content only).
- Native confirm() removed everywhere (ActForm, useUnsavedChanges, ten student/trainer/admin pages now use confirmAction); hintless empty states given hints.

## Tests
Backend: 1,909 tests, 1,908 pass. Two stale tests updated to match the code: LMS008 (media delete now goes through removeFile) and QZ035 (rules now carry poolId).
Still failing: TST030 - prisma/migrations contains a42_registry_ops and a42b_diagnostic_and_runner, which are not timestamp-named. Not renamed: databases that already applied them record those names in _prisma_migrations. Rename only together with a data fix on each database.
