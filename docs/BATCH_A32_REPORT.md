# Batch A32 report

**73 rows moved to Built:** 71 blue, 2 black (ENR007, ENR008 — need a live Moodle). Register: Built 968 · blue 965 · black 3.

| Cluster | Rows | New tables | Services | Rules tests |
|---|---|---|---|---|
| A31 leftovers: scoped access wired (ACL005-008,028) | 5 | — (cohort ancestry added) | 0 new, `scopeProblem` wired in 6 paths | 4 |
| Access ops (ACL013-016,021,030) | 6 | 5 | 7 | 6 |
| Enrolment ops | 17 | 9 | 15 | 11 |
| Exam ops | 12 | 9 | 12 | 9 |
| Grade ops | 10 | 9 | 11 | 9 |
| Attendance ops | 12 | 8 | 11 | 10 |
| Certificate ops | 11 | 6 | 10 | 6 |

**Bugs fixed on the way:** 11 A31 tables (CompetencyElement … AnalyticsAccessLog) existed in the schema without a migration (a fresh database would fail) — SQL added to `20261029090000_a32_registry_ops`; completion sync and sync failures were only logged, now stored and alerted; an admin route would have sent two responses (caught in review, fixed before commit); unused `tell` helper removed.

**Behaviour changes:** see `docs/CODEMAP.md` → "Behaviour changes in A32".

**Verification actually done:** 55 new rules tests (plus the A31 ones) pass (`sh scripts/run-checks.sh`), api-guards / route-contract / schema-consistency / relative-imports / static-guards green, `check-migrations` 0 missing, every touched file parses clean. **Not done (environment):** `tsc`, `prisma generate`, DB tests, running the UI.
