# Batch A20 report

Progress: 592 -> **623 of 829** Built rows blue (+31). Nothing was compiled or run against a database (no `node_modules` here). New rule tests: `tests/lms-a20-*.test.ts` (appeals, notification audience, integration admin, env/policy, migrations, route inventory, dependency health, SIM reconcile, SIM completion) — all pass under `tsx`. Full runnable suite: 613 pass, 11 fail; every failure is a missing package in this sandbox (`zod`, `express`, `jsonwebtoken`, `@prisma/client`) except `lms-a3-api-shape` "LMS008", a source-text check on `routes/media.ts`, which A20 did not touch.

## Blue this batch (31)
ADM013 ADM014 ADM017 · DEV001 DEV002 DEV007 DEV008 DEV009 DEV012 DEV014 DEV015 DEV021 DEV026 · REL006 REL011 REL017 · PERF009 PERF011 PERF012 PERF028 PERF030 · SIM001 SIM010 SIM011 SIM014 SIM018 SIM019 SIM024 SIM025 SIM026 SIM027

## Bugs fixed and features built
- Notification broadcast: raw user-ID box replaced by role/course/people audience, recipient preview, delivery summary; ICT Admin and Deputy Principal added to the API gate and UI; form hidden for roles the API rejects.
- Integration Centre: Virtual Lab queue card, health banner, per-source fault isolation, dependency health card (AI, Moodle, library sources).
- OpenAPI: schema was stale (789 paths); route inventory missed default-exported and multi-router files. Now 964 paths, served at `/api/developer-docs/openapi.json`, CI `--check`.
- CI: static migration check, `migrate deploy` on an empty database, `migrate diff --exit-code`.
- Env check: Virtual Lab URL without its two secrets is an error in production.
- Security panel: effective policy values shown (password, hashing, lockout, session).
- Appeals: staff notified on filing; student notified when a non-exam appeal is decided. (ASN054 still open: no assignment link.)
- Virtual Lab: `simulation.completed` now resolves the student, is stored as an activity, notified once; unit reconciliation report with fixes.
- Generated `docs/ROUTE_MAP.md`; replaced `CODEMAP.md` and `NEXT_BATCH.md`.

## Open
- `/admin/virtual-lab` UI roles are wider than the API gate (trap 1 in CODEMAP).
- Rows traced but not blue: ASN054, SIM012, SIM021, SIM022, DEV006, REL001, REL004, ADM003, CMP032, QA011, QA017, REG008, student enrolment-request screen. See NEXT_BATCH WP1.
- Never run: CI additions, `callDependency` (only `recordOutcome` is wired into callers), all new routes and screens.
