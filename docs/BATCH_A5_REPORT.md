# Batch A5 — CRS and CMP verification

**Blue this batch: 37** (CRS 35, CMP 2). Total blue across A1–A5: 91.
This is below the 50–100 target. Blue was only given where the feature was traced UI → API → database and any gap was fixed. CRS008–010, 026, 027, 031, 037, 038, 041, 042 were read but not fully traced, so they stay green. CMP was only started.

## Not yet proven
Nothing has been compiled or run. The review environment had no `node_modules`, database or network.
- Backend files were syntax-checked only; Prisma types were not checked.
- React files were not syntax-checked.
- Before relying on this batch run: `cd backend && npm ci && npx prisma generate && npx prisma migrate deploy && npm run build && npm test`, then `cd ../frontend && npm ci && npm run build`.
- Run here and passing: `tests/lms-a5-course-lifecycle.test.ts`, `tests/lms-a5-curriculum.test.ts`, `tests/static-guards.test.ts` (14 tests). Route audit: 895 routes, no new unguarded routes, 0 ownership gaps.
- `lms-a4-iam` and `lms-a4-notify` could not run here because they need tsx for `.js` import specifiers; this is unrelated to A5.

## Real bugs fixed
1. Course prerequisites were shown to students but never enforced at registration.
2. Registering in a Moodle-delivered course never enrolled the student in Moodle; withdrawing never removed access.
3. Any trainer could issue a course certificate for any course and any student, and request approval for any course.
4. The delete-course message said "archive instead" but no archive existed.
5. Unit prerequisites (`Unit.prerequisiteUnitIds`) had no write path anywhere, so the LMS020 gate could not be configured. Now editable with loop checks. Also, `PATCH /curriculum/units/:id` on a missing unit now returns 404.
6. The course response exposed the manager's account id to learners (now staff-only).

## New (additive only; nothing removed)
- Migrations: `20261016090000_course_lifecycle`, `20261016100000_curriculum_snapshots`.
- Backend: `routes/course-lifecycle.ts`, `lib/course-lifecycle.ts`, `lib/course-ops.ts`, `lib/course-enrolment-sync.ts`, `lib/curriculum-rules.ts`, `lib/curriculum-ops.ts`; edits to courses, me, registry, trainer-self, curriculum, course-access, index.
- Frontend: `CourseLifecyclePanel`, `CurriculumTools`; edits to AdminCourses, AdminCurriculum, StudentCourseRegistration, StudentCourses.

## Known limits
- Course dates in the panel are entered and shown as UTC.
- Duplicated or reused lessons never copy media, attachments or SCORM packages.
- Curriculum snapshots start from the first change after this update; earlier versions cannot be compared.
- Registrar-created enrolments (by unit, no course) count toward capacity but are not blocked by it.
- Trainer "at-risk" and other secondary trainer routes still read only the lead trainer's courses.

## Next
Competency prerequisites (CMP013) and configurable grading scales (CMP031) are still unbuilt. The rest of CMP is unverified. Continue with CMP, then CNT.
