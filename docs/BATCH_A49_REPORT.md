# Batch A49 report
- Goal: give the LMS routes that had no screen a designed page, mark the register, check routes.
- Result: 92 generated pages cover 1,606 routes; with A48's 10 pages, 100 designed pages cover 2,210 routes. Register: 720 rows Confirmed (211 before), 0 Partial.
- Method: generator reads the backend route files and zod schemas, so every form field is a field the backend validates, and every path was checked to exist.
- Not done: no page was opened in a browser; backend tests not run (backend dependencies not installed here). "Confirmed" means every route of the feature is on a designed page, not that it was clicked through.
- Route fixes (found by scripts/check-routes-a49.py): credentials `POST /letters/mine` was hidden by `POST /letters/:studentId` (students got 403); quiz-attempts `/accessibility/mine` (GET, PUT) was hidden by `/:assessmentId/mine`; finance had two `GET /invoices` and the one with the `studentId` filter never ran (merged).
- Kit: `$body` JSON field; records panel shows object answers.
