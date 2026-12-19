# Batch A19 report

**32 rows turned blue** (560 -> 592 of 829 Built; 237 not yet blue). Short of the 50–100 target and of the 75 planned rows.

| Group | Rows marked |
|---|---|
| Admin overview | DASH003 ADM001 ADM021 ADM022 ADM023 ADM025 ADM026 ADM030 ADM037 ADM039 |
| Admin configuration | ADM002 ADM004 ADM005 ADM006 ADM019 ADM031 |
| A18 edge | LMS031 |
| Data import/export | DATA001 003 006 013 014 015 016 017 018 022 023 025 027 029 031 |

## Built
Admin overview service/route/panel; audit search + admin-action history + CSV; user access review (new table `AccessReviewDecision`); import preview/mapping/validation/duplicates/error CSV/templates for students, courses, questions, results, staff; grade and anonymised analytics exports; export permission matrix; retention days as a setting.

## Bugs fixed
Unread `academic.rules` settings now used; PRINCIPAL 403 on audit; REGULATORY_INSPECTOR blocked by the audit screen; ICT_ADMIN/finance roles shown import/export pages that always returned 403; single integration requeue not audited; import row errors displayed as "Unknown error" (and only the first 10 were kept); courses imported twice silently; staff import changed roles without an audit entry.

## Not verified / not done
- **Nothing was compiled or run against a database.** No `node_modules`, no Prisma client, no network. 28 rule tests pass under `tsx` (`lms-a19-admin-overview`, `-access-review`, `-data-import`). Services, routes and screens are read against the schema, not executed.
- `applyRetentionSetting` has no test yet.
- Not traced, so not marked: ADM003, ADM013, ADM014, ADM017.
- Not started: ASN054, CMP032, QA011, QA017, REG008, student enrolment screen, all WP5 (DEV/REL/PERF) and WP6 (SIM) rows.
- The `EXPORT_MATRIX` is used by the new routes and the screen, not yet by the older `requireRole` gates (values match).
