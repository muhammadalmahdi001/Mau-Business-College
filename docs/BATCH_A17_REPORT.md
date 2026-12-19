# Batch A17 — course reports and analytics (ANA, RPT)

**29 rows marked blue** (506 → 535 verified): ANA001, 002, 003, 004, 006, 008, 013, 016, 017, 023, 025, 034, 036, 042; RPT002, 003, 004, 005, 006, 009, 010, 013, 014, 015, 016, 029, 033, 034, 039.
Short of the 50–100 target. The existing report code covered four institution tables only (students, invoices, compliance, research), so these rows needed building, not tracing, and I mark only rows I traced UI → route → service → rules. Nothing was compiled against Prisma or run live (no `node_modules`/database here). Backend suite: **532 pass / 11 fail** (A16: 514 / 11); the 11 are the same files that cannot load `zod`, `express`, `jsonwebtoken` or `@prisma/client` here. New tests: `lms-a17-reports` (18, pass).

## Service
| Area | Pure rules (tested) | Database service | Route | Screen |
|---|---|---|---|---|
| 14 course reports, CSV, anonymised export, templates | `lib/report-rules.ts` | `lib/report-service.ts` | `routes/course-reports.ts` (`/api/course-reports`) | `CourseReportsPanel` on Trainer › Cohort analytics |
| Subscriptions and scheduled delivery | `nextDueAt`, `parseTemplateFilters` | `scheduledReportsJob` (`lib/reminder-jobs.ts`) | `routes/reports.ts` | same panel |

Reports: course progress, enrolment, course completion, assignment submissions, assessment performance (with trend), grade distribution, attendance, inactive learners, missing work, at-risk learners, competency achievement and gaps, learning-support interventions, trainer activity, learning difficulty.

## Bugs fixed
- Report builder stored `filters` and never applied them; an unknown entity silently returned research projects.
- Any signed-in user, students included, could list every saved report, and could subscribe to any report id (the job then skipped them silently). Subscriptions now need an existing report and a role allowed to run it; one subscription per person per report; subscriptions can be cancelled.
- Course reports are gated by role, then by `canViewCourseAsStaff` (a stranger gets 404, not 403); reports that name struggling learners (at-risk, interventions, inactivity, missing work) are limited to the teaching team and academic leadership. Scheduled delivery re-checks the subscriber's access each time.
- Class lists use the course roster, not every enrolment of the unit, so other sections' learners no longer appear; unpublished lessons and handed-in drafts no longer distort progress or "missing" counts; excused sessions are not held against attendance.
- Downloads that name learners are written to the personal-data export audit; anonymised files are not, and are refused for classes under 5 learners.

## Not reached / not marked
ANA007, RPT011 (curriculum-reports route and screen exist, not re-traced), ANA010, ANA021, RPT012 (library usage), ANA014/ANA015 (alerts: only reports exist), ANA020, ANA027, ANA041, ANA043, RPT001, RPT017, RPT018, RPT023–025, RPT038 (delivery is an in-app notice only; email is never sent), all ADM, QA and SIM rows, and the A13–A16 leftovers.

## Notes
- No migration. Templates reuse `SavedReport` (`entity = "course:<key>"`).
- The screen is on the trainer portal; oversight roles (QA, deputy principal, etc.) can use the API but have no screen yet.
- `docs/openapi.json` was not regenerated (`npm run docs:openapi` needs dependencies).
