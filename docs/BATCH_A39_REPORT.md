# Batch A39 report — 79 rows (65 blue, 14 black)

Register after A39: Built 1491 · blue 1420 · black 71 (A38 ended Built 1412 · blue 1355 · black 57).

| Cluster | Rows | Blue | Black | Notes |
|---|---|---|---|---|
| BKP backup and recovery | 20 | 15 | 5 (001, 002, 004, 009, 019) | job scheduling per kind, config snapshots, retention, integrity, drills, PITR, procedures, RTO/RPO, exercises, alert escalation, dependencies, failover readiness, continuity documents |
| ADM admin console | 14 | 14 | 0 | categories, grading policy, AI budget, privacy policy versions, backup dashboard, failed jobs, task pause/resume, maintenance dashboard, flag management, course archival, accessibility tracker, config approvals, area delegation, config export |
| PERF performance and monitoring | 20 | 14 | 6 (003, 004, 006, 008, 019, 024) | alerts (latency, errors, backlog, resources, availability), SLOs, capacity, degradation, circuit breaker, cache strategy/invalidation, role rate limits, perf test reports |
| ONB onboarding and help | 25 | 22 | 3 (004, 017, 018) | role checklists, tutorials, guidance with acknowledgement, search, FAQ, videos, downloads, revisions, review schedule, escalation; learner page `/student/guides` |

## Bugs found and fixed on the way
- `backup-access` location mask leaked the path (caught by a test) — fixed.
- `BackupRun.sizeBytes` and capacity byte counts were 32-bit integers (overflow above 2 GB) — widened to double precision.
- `scripts/gen-ops-config.py` generated 0 actions for routes written with the full router name — fixed.
- `scripts/run-checks.sh` did not run the A38 tests (and now runs A39) — fixed.
- Learner side of SUP028 (duplicate prompt before submit) and SUP029 (confidential toggle) added to `StudentSupport.tsx`.
- `ai-gateway` had no budget stop; `job-runner` could not skip a paused task; `requireTeaches` allowed trainer writes on archived courses — all now handled.

## Verification
`sh scripts/run-checks.sh` → ALL TEST FILES PASS (a39: bkp 18, adm 9, perf 18, onb 10 tests, including a real local HTTP probe, a real process/disk sampler, a circuit breaker that trips and recovers, the schema parser on the real 600-model schema, and validation of every starter help article/checklist). Route inventory, OpenAPI (3101 operations), ops-config (1571 actions) and prisma-field audits: 0 mismatches. No database, browser or `prisma generate` was available, so service-level code is verified by syntax checks, the audits and rule tests only.

## Not done in A39
Cluster 5 of the plan (calendar and dashboards) and the remaining PERF/UX/RPT/APL rows moved to A40 — see `docs/NEXT_BATCH.md`.
