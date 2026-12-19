# Batch A65: notes

**Result:** 48 desk folders (`components/portal/*65`), 102 routed pages (52 admin, 31 trainer, 19 student). **35,168 physical lines of hand-written frontend code** in the desk folders (not counting 2,300 lines of generated route tables, 1,428 lines of thin pages, tests or docs).
**How to read that number (honest):** while writing, the code was dense (about 11,500 lines in the last four segments' style; the whole batch was about a third of the final figure). Before the final checks I ran Prettier (`--print-width 100`) over every `*65` `.tsx` file, which unfolds one-line JSX and handlers into normal multi-line layout. Nothing functional changed (tsc, tests and build all pass after it), but the line count is a formatting-driven figure, not a measure of 35k lines of distinct logic. Judge the batch by the 102 screens and the route coverage.
Register (`fe-register.py --batch A65`, then `recalc.py`): features Done 1478 → 1897, Partial 430 → 83, Unbuilt 82 → 10; routes on a hand-built screen 3890 → 4428 of 4493 (98.6%); 65 routes remain generated-only.
Checks run: `npx tsc --noEmit` clean, `npx vitest run` 547 pass (new `lib/routes65.test.ts`), `npx vite build` passes. **No screen was run against a live backend**; all response shapes are read defensively and are unverified.

## Desks (folder: backend router → page)
Earlier segments: `qbk65` exams (question bank), `lib65` registry-lib, `cba65` registry-cba, `fdb65` registry-fdb, `ux65` registry-ux40, `cal65` registry-cal40, `ana65` registry-ana41/42, `sec65` registry-sec37, `acl65` access-ops, `stu65` registry-stu, `trn65` registry-trn, `wel65` registry-wel41, `crr65`, `ai65`, `bkp65`, `com65`, `int65`, `port65`, `ins65`, `sre65`, `cnt65` (see `CODEMAP.md`), plus `clc65` course lifecycle, `rsh65` research, `mdl65` early-warning model, `dsh65` role dashboards, `cmy65` competency catalogue, `reg65` compliance evidence, `pth65` learning paths, `qrv65` quality reviews, `att65` attendance cases, `qbn65` question quality, `sca65` scans/privacy, `gov65` data ownership, `fil65` file operations, `ext65` extension tools, `quz65` quiz tools, `asg65` assignment release, `pol65` policy compliance, `rgs65` registrar actions.
This segment:
| Folder | Router(s) | Pages |
|---|---|---|
| `ovr65` | admin-overview, analytics-compare, governance | admin `/admin/institutional-oversight-desk` |
| `cdk65` | credentials, documents, knowledge-base | admin `credentials-desk`, `knowledge-sources-desk`; trainer `knowledge-sources-desk`; student `my-documents-desk` |
| `lbx65` | library, self-service-2 (mount `/api/self`), lms-extras (mount `/api/lms`) | admin `library-staff-desk`; trainer/student `my-reading-desk`, `course-extras-desk` |
| `exd65` | registry-exam-ops, quiz-attempts, support-workflow | student `my-exam-day-desk`; admin/trainer `exam-day-office-desk`; admin `support-actions-desk`; trainer `referrals-desk` |
| `mfk65` | kuccps, ledger, media | admin `kuccps-codes-desk`, `books-of-account-desk`, `media-library-desk`; trainer `media-library-desk` |
| `rep65` | regulatory-reports, xapi, reports, search | admin `regulator-returns-desk`, `scheduled-reports-desk`; trainer `reports-activity-desk`; student `my-learning-record-desk` |
| `gbd65` | registry-quiz (grade boundaries, review rules) | trainer/admin `grade-boundaries-desk`; student `my-review-rules-desk` |
| `xex65` | registry-ext (trail, export) | admin `examiner-trail-desk`, `examiner-export-desk` (examiners only) |
| `lku65` | learning-analytics, security-events, access-review, registry-iam, courses, curriculum, results-approval, role-permissions (literal paths, no tables) | admin `people-lookup-desk`, `result-approval-watch-desk`; trainer `learner-insight-desk` |

## Things that went wrong and were fixed (read before the next batch)
- **Wrong mounts.** `lms-extras` is mounted at `/api/lms` and `self-service-2` at `/api/self`, not at their file names. The first tables used the wrong mounts; the register showed those routes as still Unbuilt, which exposed it. Always read `app.use` in `backend/src/index.ts`.
- **Bare page paths.** For the later segments `wire-desk.py` was given `path` without the portal prefix, so routes, links and role entries were written as `"slug"` instead of `"/admin/slug"` (role checks would have denied everyone but SUPER_ADMIN, and links would resolve relative to the current page). Found by the new route test, fixed everywhere in `App.tsx`, `role-access.ts` and the three links files. **Always pass `path` as `/admin/...`, `/trainer/...`, `/student/...`** (or fix `wire-desk.py` to prefix it).
- Two admin desks had no role line (`access-operations-desk`, `scheduled-reports-desk`); added.
- Smaller ones: `StatusPill status=` not `tone=`, `Field area` not `multiline`, `TickGroup legend=`, page/desk name clashes (rename the desk component), unused `send` in read-only route tables (delete line 3, but regenerate if the table has writes).

## Not done / limits
- Nothing was exercised against a live backend. Shapes of: audit rows, comparison groups, ratifications, knowledge-source detail, forum posts, gradebook cells, timetable rows, diagnostic results, ledger trial balance, examiner trail, learner mastery, role-permission checks are guessed from the backend code and rendered with `AutoTable`/`FactList` fallbacks.
- Push subscription is not built. Research: no list route for conference submissions (status patch needs a reference code). Paths: diagnostic "confirm skips" not built (no list of diagnostic results). Employer portal `industry-verify` not covered. `GuardianDashboardDesk` exists but is not wired. `/me` (enrolments, notebook, register-unit) are served by older pages. Registry-data37 migration reconcile needs pasted extracts, so it was not built as a picker-only screen.
- Ten features are still Unbuilt and 83 Partial; see the register.
