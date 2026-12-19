# Batch A24 report
Blue rows: 699 -> 716 of 829 (17 added). Not 50-100: tracing found real gaps (no public course-certificate verify, no counsellor screen, no booking for published office hours, no learning-history API), each needing schema, service, route, screen and tests.

New/changed files (all untyped; esbuild syntax OK; pure tests pass):
- Backend: `lib/learning-history-{rules,service}.ts`, `lib/wellbeing-{rules,service}.ts`, `lib/office-hour-booking-{rules,service}.ts`, `routes/office-hours.ts` (new), `routes/wellbeing.ts`, `routes/me.ts`, `routes/credentials.ts`, `lib/course-certificate-rules.ts`, `index.ts`, `prisma/schema.prisma`, migrations `20261024120000_a24_wellbeing_workflow`, `20261024130000_a24_office_hour_bookings`.
- Frontend: `pages/admin/CounsellorQueue.tsx`, `pages/student/StudentLearningHistory.tsx`, `pages/Privacy.tsx`, `components/portal/OfficeHourBookings.tsx`, `lib/student-links.ts`, edits to `StudentWellbeing`, `StudentMessages`, `TrainerCommunication`, `App.tsx`, `Footer.tsx`, `role-access.ts`, `a19-links.ts`.
- Tests: `lms-a24-learning-history`, `lms-a24-wellbeing`, `lms-a24-office-hours`, + 1 in `lms-a23-course-certificate`.
- Bug caught in own code: `User` has no `fullName` (office-hour service) — fixed before marking.
Not run: tsc, prisma generate, migrations, any browser or DB flow.
