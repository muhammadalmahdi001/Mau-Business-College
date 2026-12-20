# F4 notes: learner, staff and oversight dashboards

F4 adds the screens and BFF routes for every persona. All figures come from real records through the existing services; nothing is faked.

## Learner
- `/learner/dashboard`, `/calendar`, `/results`, `/achievements`, `/timeline`, `/skills`, `/goals`
- `/workplace/*` (placement, logbook, tasks, reflection, completion), `/rpl*` (claims), `/appeals*`

## Staff
- Assessor: `/dash/assessor` (decisions, my learners). Verifier: `/dash/verifier` (consistency, cohort). Trainer: `/dash/trainer`, plus `/supervision/*`.
- Coordinator: `/dash/coordinator` (capacity, SLA, reports with CSV export, appeals queue). Admin: `/dash/admin` (security, storage, quality).

## Layout
- Backend: `src/backend/bff/f4a..f4d`, router files `f4a-learner.ts`, `f4b-workplace.ts`, `f4c-staff.ts`, `f4d-oversight.ts`, helper `dash-kit.ts`.
- Frontend: `src/frontend/app/dash` (widgets), `f4a..f4d`.
- Demo data: `runtime/demo-seed-f4*.ts` (evidence, placement, RPL claim, appeal, reviews). Decisions are never backdated.
- Tests: `tests/f4` (53 tests). Older F1/F2 tests were updated for the new navigation and wording rules.

## Size
About 10,300 lines of TS/TSX (including tests) plus CSS.

## Status
- Green: built, wired to the screens, tested.
- Black (coded, not testable here): referee confirmation by email, real file storage figures and live health data in the admin pages, which need a deployed environment.
- Run `npm test` in a fast machine; the full suite is slow here (a single run exceeds 10 minutes), so batches were run in groups.
