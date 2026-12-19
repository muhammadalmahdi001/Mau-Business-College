# Batch A29 report

Started from `measur-lms-batch-A28.zip` (829 Built, 41 not blue). Ended with 808 blue, 21 Built rows left. 20 rows marked blue.

| Area | Rows | What was built or fixed |
|---|---|---|
| Sync contract | INTG001 INTG003 INTG004 INTG005 INTG008 INTG010 INTG034 EXM047 GRD041 | Versioned JSON/CSV export; dry-run, idempotent import for students, staff, enrolments (updates only); results and competencies export-only by design; admin page `/admin/record-exchange` |
| Virtual Lab | SIM021 SIM022 SKL014 INTG011 | Scenario vs accounting activity families in progress and catalogue; student progress line |
| Practical tasks | CBA019 | Per-criterion competent / not-yet wording; assessor sees it while scoring; student rubric endpoint and panel |
| xAPI / SCORM | INTG019 INTG029 INTG030 | Standard-shape xAPI export; trainer scope on statements (was any lesson); SCORM attempt gate (unknown/other-course package) and score range check |
| Verification / traced | INTG025 INTG014 INTG021 | Public verify rate limit + no-store (fix); BBB and AI gateway traced, no change |

Tests: `backend/tests/lms-a29-*.test.ts` (5 files, 20 tests) pass under `npx --no-install tsx --test`. Route docs regenerated (1159 routes); `check-ui-api.py` 0 mismatches.

Not done / not verified: nothing type-checked or run on a DB; outbound calls to the main portal, records system, external LRS and Lab are stubbed (the other side pulls or posts); rate limiter has no unit test; CBA005 needs a migration (see NEXT_BATCH WP-A).
