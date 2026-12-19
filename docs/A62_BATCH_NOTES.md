# Batch A62 notes

Scope: finish whole routers, in the order of the register's Build queue as it stood at A61 (tst46, tst45, adm39, col44, dev44, perf40, rel41, ai46) plus cnt43 (the lesson authoring router).
Result: **about 20,000 lines of new frontend code** (not tests, not docs), 9 desks, 14 routed pages, 1 shared kit.

## Register movement (`python3 scripts/fe-register.py --batch A62`, then `recalc.py`)
| | A61 | A62 |
|---|---|---|
| Done (blue) | 1003 | 1173 |
| Partial | 636 | 577 |
| Unbuilt | 351 | 240 |

170 features became Done; 181 rows were touched. Routers now fully covered by hand-built screens: registry-tst45 (89 of 89), registry-tst46 (99 of 99), registry-adm39 (52), registry-col44 (116), registry-dev44 (50), registry-perf40 (40), registry-rel41 (56), registry-ai46 (95). registry-cnt43 is 97 of 101; the four left are wildcard routes (`/:x/:id`, `/embeds/:x/check`, `/lessons/:id/:x` GET and POST), which are not real screens.

## Desks (components in `components/portal/<area>/`, pages in `pages/<portal>/`)
| Desk | Router | Pages (routes) | Component files | Lines |
|---|---|---|---|---|
| Testing and Quality Control | tst45 + tst46 | admin `/admin/testing-desk`, trainer and student `/…/acceptance-testing` | `testing/` | 2,232 |
| Lesson Authoring Studio | cnt43 | admin and trainer `/…/authoring-studio` | `authoring/` | 3,538 |
| LMS Administration | adm39 | admin `/admin/administration-desk` | `admin62/` | 2,273 |
| Discussions, Groups and Moderation | col44 | student, trainer, admin `/…/discussion-desk` | `forum62/` | 4,060 |
| Developer and Operations | dev44 | admin `/admin/developer-desk` | `dev62/` | 1,745 |
| Performance and Scalability | perf40 | admin `/admin/performance-desk` | `perf62/` | 1,220 |
| Release Management | rel41 | admin `/admin/release-desk` | `rel62/` | 1,876 |
| AI Content and Review | ai46 | admin and trainer `/…/ai-desk` | `ai62/` | 2,402 |
| Shared kit | | | `ui62.tsx` | 442 |

Every panel file lists its real routes in its header. Wiring (lazy route in `App.tsx`, nav link, `lib/role-access.ts` entry for admin pages) was done by one script; the slugs are in `lib/routes62.test.ts`.

### What each desk does (one line)
- **Testing desk:** health of all 29 test packs at once; per pack: status, run the server-side self-check, run history with a trend, findings, what it checks, record a run from an outside tool. Pack tools: route-map journey check, accessibility and security source scans (files chosen from the device), load and recovery-drill judges, timings, role matrix and coverage, audit-chain verification. User acceptance scenarios for staff, trainers and students.
- **Authoring studio:** pick course then lesson, then 15 tabs: shared editing with heartbeat and merge notice, rich text with safe preview, tables and formulas, notes, version comparison with coloured diff, summary (drafted then edited), glossary, follow and announce, release timing, visibility, expiry, prerequisites, time, ownership, reuse (copy or link, stale copies), licence, credit, citations, quality review, translations and local formats, quick questions and four activity kinds, archive, export and print.
- **Administration:** category tree, course archive, grading rules with preview, AI budgets, privacy policy versions and diff, two-person setting changes, backups, failed jobs, scheduled tasks, maintenance, feature flags, accessibility compliance, delegation, config export.
- **Discussions:** learner view (thread with reply, edit, history, files, report; notifications; search; peer feedback; group work; harassment report) and teacher view (prompts with templates, marking, rubrics, peer reviews, team activities, groups and auto-split, brainstorm, archive, access limits, anonymity and logged unmasking, retention, guidelines, moderation, escalation, harassment cases, downloads).
- **Developer desk:** sign-in and permission audits (with live probes), contract checks, sandboxes, test data, docs and runbooks, error log, usage, dependency, bill of materials, licence, secret, code-quality and static-security reviews, build, releases and rollback, release notes, migrations.
- **Performance desk:** release gate, five kinds of load test (plan, script, result, k6 summary upload, break-point and memory analysis), scaling, balancer, CDN, sessions, queue priority, recovery trend.
- **Release desk:** versions, notes, approval, test and staging deployment, health checks, migrations (dry run, acknowledged risks), secrets, staged rollouts, downtime with clash check, rollback plans, incident rollback with verification, package upgrades, audit.
- **AI desk:** flashcards, summaries, comparisons, worked examples, study notes, lesson drafts (never published automatically), translations, transcripts with line-by-line review, captions, reading suggestions, plan and assessment approvals, outcome mapping, six material checks, learner insight, class insight, support queue, help gaps, language use, fairness.

## Checks run
`npx tsc --noEmit` clean, `npx vitest run` 355 tests pass (12 files, includes the new `ui62.test.ts` and `routes62.test.ts`), `npx vite build` passes. **Nothing was clicked through in a browser or run against a live backend.** All new files were formatted with Prettier at width 100.
A real bug found by a test: the screens first said "thirty" test packs; there are 29 (14 in tst45, 15 in tst46). Text and test were corrected.

## Known gaps and unverified shapes (read before trusting a screen)
1. **Response shapes are read defensively.** Most services return loosely typed records. Where the shape was not read from the service, the screen uses `ResultView` (table and facts) or tries several likely key names. Shapes not confirmed against the services: edit-session save result (cnt43), version compare diff parts, rubric preview, group `members` and `items` arrays on `/groups/mine`, escalation queue rows, plan and assessment approval draft, dependency summary items, release approval status, perf40 verdict keys (`pass`/`ok`/`passed`), coverage-analysis gaps. If a panel shows raw facts instead of a task view, the key name differs.
2. **Places that still ask for a code or JSON** (the design rule says never; each lacks a list route on the server): rollout code and incident-rollback code (rel41), run reference for the release gate and exercise code (perf40), harassment case reference (col44), FAQ and search references, competency code for evidence organisation (ai46), release code for stored release notes (dev44), sandbox key. JSON is pasted or loaded from a file in three places: contract body validation (dev44), the AI approval "corrected draft" (ai46), and the SBOM and k6 summary files (file pick). A small list route on the backend for each would let these become pickers.
3. **Group items and members:** there is no list route, so "Reassign a task" and member roles use whatever `/groups/mine` returns; if it returns no `members` or `items`, those lists are empty.
4. **Assignments for group linking** come from `/trainer-self/course-options`, so administrators see "No assignments found".
5. **Roles:** the desks assume the roles in `role-access.ts` entries written here; the server remains the authority. The rollback button on the developer desk is hidden unless the role is SUPER_ADMIN or ICT_ADMIN (read from `/me/whoami`).
6. **Scanner:** pack routes (tst45/46) and perf40 load routes are written out as literals in `testing/packRoutes.ts` and `perf62/perfRoutes.ts` (with `get()`/`send()` markers) so the register can see them; the components call through those tables.
7. Generated pages `tst45-more`, `tst46-more`, `cnt43-more`, `adm39`, `col44-more`, `dev44-more`, `perf40-more`, `rel41-more`, `ai46-more` were left in place (no longer needed for these routers); remove them in a clean-up batch once the new desks have been checked in a browser.
8. `docs/A61_BATCH_NOTES.md` and earlier notes are unchanged. The backend was not touched.
