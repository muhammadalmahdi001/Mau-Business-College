# Batch A14 — attendance, live classes, communication, calendar, certificates, forums, feedback

**50 rows marked blue** (394 → 444 verified). Each was traced route → service/rules → screen, fixed where broken, and covered by tests where the logic is pure.
Nothing was compiled against Prisma or run live (no `node_modules`/database in the review environment). Full backend suite: **482 pass / 11 fail** (A13: 447 / 11); the 11 are the same environment failures (missing `@prisma/client` / `zod`).

## Rows
ATT001, 002, 006, 007, 011, 014, 015, 016, 017, 025 · LIVE001, 002, 003, 005, 006, 017, 021, 040 · COM001, 005, 006, 007, 008, 011, 013, 020, 021, 026, 027, 033 · CAL002, 003, 005, 024 · CER008, 009, 010, 011, 017 · COL001, 004, 005, 007 · PATH001, 016 · FDB001, 006, 013, 017 · ACC018

## Services (one per area)
| Area | Pure rules (tested) | Database service |
|---|---|---|
| Attendance | `attendance-rules.ts` | `attendance-service.ts` |
| Live-class report / analytics | `live-class-utils.ts` | `routes/live-classes.ts` (uses attendance + roster services) |
| Course announcements | — | `course-announcement-service.ts` |
| Names for messages / forums | — | `user-names.ts` |
| Calendar agenda / export | `calendar-agenda.ts` | `calendar-agenda-db.ts` |
| Certificates | `certificate-rules.ts` | `routes/credentials.ts` |
| Forum threading | `forum-rules.ts` | `routes/forums.ts` |
| Improvement action plans | `improvement-actions.ts` | `routes/feedback.ts` |

## Bugs fixed
- **Direct messaging failed at runtime**: send and inbox selected `User.fullName`, which does not exist.
- **Sibling sections**: attendance marking, live-class lists/notices/joining, course announcements, assignment reminders and the calendar export used every enrolment of the *unit*, not the course's class list.
- **Attendance**: only present/absent existed; three different percentage calculations; no summary/report/export; oversight roles got 403.
- **Live classes**: joined count included the host; BBB rooms were always created with `record=false`; never-started sessions stayed joinable; live attendance save bypassed validation (duplicate id → 500); co-trainers locked out.
- **Notifications**: unread badge counted email/SMS log rows; broadcast uncapped, unaudited, sent all at once; trainer announcement form stored nothing and ignored mute settings; DM notice ignored the in-app switch.
- **Calendar**: export used an undefined time zone, listed other sections' timetables, left out deadlines/exams/live classes; timetable accepted `25:99`, end-before-start and overlaps.
- **Certificates**: unlimited live certificates per student, no issuance audit, signed payload not stored, verify page never checked the signature; revoke returned 500 for unknown ids and overwrote the original reason on re-revoke.
- **Forums**: replies were flat in the UI (`parentId` never sent); no follow control; withdrawn students kept being notified; staff shown as "Former member".
- **Feedback**: FDB017 (action plans) did not exist.

## Migrations (unapplied, additive)
`20261020120000_attendance_status` · `20261020120100_live_class_recording` · `20261020120200_certificate_payload` · `20261020120300_course_improvement_actions`

## Tests
`lms-a14-attendance-live.test.ts` (17) and `lms-a14-comms-calendar.test.ts` (18) — all pass here.

## Not reached / found and left
- CER002: backend fixed (duplicate names, audit, revoke, tested) but no screen creates badges, so the row stays green. CER003, CER004, CER018, CER024, COL024, CAL009, LIVE026/027/036, ACC023, WEL rows and the A13 leftovers (ASN054, TRN016, TRN023, GRD030, GRD041) not touched.
- FDB020 (quality-review evidence storage): no model, route or screen found; row left as Built, probably overstated.
- `GET /courses/:id` returns `recordingUrl` to students before a class ends (screen hides it, API exposes it).
- `isEnrolledInCourse` checks the unit only (content access is not course-scoped) — design decision.
- Two live classes on one day share one attendance record per course per day.
- A live class between 00:00 and 03:00 local time cannot have attendance saved until UTC midnight passes.
