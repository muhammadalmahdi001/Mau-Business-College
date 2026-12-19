# Batch A38 report

**Scope**: 75 rows built end to end (every row has its own service). 57 blue, 18 black. Checklist: Built 1412 · blue 1355 · black 57.

| Cluster | Rows | Blue | Black |
|---|---|---|---|
| LMS platform | 004 005 007 013 016 022 024 025 026 027 029 030 032 034 035 036 037 038 039 040 | 18 | LMS024 (needs the backup job), LMS034 (needs a browser/screen reader) |
| Privacy | 002 003 007 008 009 011 012 013 017 018 019 020 021 022 023 026 027 029 030 | 11 | PRV002 007 008 009 013 017 022 023 (learner page unseen in a browser) |
| Governance | 001 002 003 005 006 008 010 011 012 013 014 015 016 017 019 020 | 15 | GOV017 (needs generated Prisma client) |
| Competency | CMP002 004 011 013 018 027 029 031 | 8 | — |
| Files/library/questions/support | FIL009 015 033 029 030 031, LIB032 033 042, QBN023 024, SUP009 | 5 | FIL029 030 031 (sharp, ffmpeg, LibreOffice), LIB032 033 042 (page), SUP009 (browser) |

**Bugs found and fixed on the way**
1. `/api/media/upload` refused every learner (403), so "attach a file to my ticket" (SUP009) could never work → `?purpose=support` path for any signed-in user, ≤10 MB, no course.
2. Security monitoring's off-hours check assumed East Africa Time (+3) → uses the institution time zone.
3. Settings, security settings and sign-in settings changed with no history → every write now logs before/after (secrets hidden) and can be reverted.
4. Learning-policy defaults (pass mark, attempts, late penalty) were hard-wired in `settings.ts` → LearningPolicy is read first.
5. Competency sign-off ignored prerequisites and could not derive a level from a score → prerequisite gate + `auto` level.
6. Route inventory could not see routers that call `ep(R, …)` with an alias → documented in CODEMAP (use the full router name).

**Verification actually run**: 42 new rule tests (node:test, all pass); syntax check of 98 changed TS files (0 errors); import/export resolution of every new import (0 bad); prisma-field audit (464 files, 0); ops-config ↔ openapi (1301 actions, 0 mismatches); route audit, openapi and route map regenerated (2832 routes); API guards, schema consistency, static guards, migration and relative-import tests (all pass); UI↔API check (1 known false positive). **Not run**: any database-backed code path, `tsc` full type-check, `prisma generate`, a browser.

**New files**: 64 Prisma models + migration `20270201090000_a38_registry_ops`; 5 rule files; 75 services; 5 routes (`registry-lms38/prv38/gov38/cmp38/fil38`, 272 endpoints); 5 generated ops configs; 2 learner pages; `PlatformChrome`; `TicketAttachments`; `scripts/gen-ops-config.py`; 3 rule test files.
