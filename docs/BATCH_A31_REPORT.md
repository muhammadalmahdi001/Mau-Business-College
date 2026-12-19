# Batch A31 report

Result: 5 green rows -> blue (CBA005, FDB020, SRCH023, EXTN016, EXTN018) + 66 Partial rows built and marked (65 blue, 1 black) = 71 rows. Register: 895 Built, 894 blue, 1 black.

New: black box (`mark-black-file`) = fully built, not testable here (no browser/DB/tsc). Only DASH029 (text-size/density rendering) is black.

Rows: SRCH023 FDB020 CBA005 EXTN016 EXTN018 | DASH015-021,023-026,029 | IAM023,024,025,038 | ACL004,011,012,020,022,023,024 | CMP006,007,008,010,017,019,030 | SUP010,011,013,014,017-021,027,030,033 | LIVE004,011,012,018,019,025,039 | REG014-021 | ANA018,019,029-033,035,045.

Left Partial on purpose: ACL005-008, ACL028 (scope enforcement wired only for workplace assignments; see NEXT_BATCH Step 0).

Existing behaviour changed (review these first if something breaks): routes/auth.ts (security event hooks), routes/workflows.ts (stage skipping), routes/live-classes.ts (co-host, removal, clash check, recording visibility: students no longer see a recording until it is published), lib/support-service.ts + support-rules.ts (configurable SLA, reopen limit), lib/cba-service.ts + curriculum-coverage-db.ts (status history, assessor check), routes/search.ts, HeaderTools.tsx, StudentDashboard.tsx, StudentCourses.tsx, TrainerLiveTeaching.tsx, AdminSupportTickets.tsx, AdminQualityReviews.tsx, AdminCourseEvaluations.tsx, AdminSecurity.tsx, StudentSupport.tsx.

Verification done: 71 new rules tests across 12 files pass under `node --test`; A30 guard tests (api guards, route contract, schema consistency), relative-imports and static-guards pass. NOT done: tsc, prisma validate/migrate, DB runs, browser runs. Expect a few type errors on first compile (most likely Prisma transaction-client typing in `competency-status-history.ts` callers, and select shapes in `dashboard-widgets-service.ts`).

Bugs found/fixed along the way: HeaderTools lacked typo help; API-guard test did not recognise `router.use(requireAuth...)` (guards now inline); `Lesson` has no status field (used isPublished); `User` has no fullName; `Notification` requires channel; competency recommendations order was unstable (sorted by course title); live-class recording was visible to every enrolled student with no publication step.
