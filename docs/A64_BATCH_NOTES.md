# Batch A64: notes

**Result:** 15 desk folders, 42 pages in 3 portals, **15,748 lines of new frontend code** (15,160 in components and 588 in pages; 632 of those lines are generated route tables, so 15,116 are hand-written). No tests or docs are counted. Sixteen router files were covered end to end. Nothing in `backend/` was changed.
Register (`python3 scripts/fe-register.py --batch A64`, then `recalc.py`): features Done 1317 → 1478, Partial 520 → 430, Unbuilt 153 → 82; routes on a hand-built screen 3507 → 3890 of 4493 (87%).
Check: `npx tsc --noEmit`, `npx vitest run` (443 pass, 64 new in `lib/routes64.test.ts`) and `npx vite build` all pass. **Screens were not run against a live backend.**

## Desks (folder, lines, router, pages)
| Folder | Lines | Router | Pages |
|---|---|---|---|
| `asn64` | 3,164 | registry-assignments (48 of 48) | admin, trainer `/…/assignments-desk`; student `/student/coursework-desk` |
| `mob64` | 2,359 | registry-mob43 (54) + registry-mob44 (28) | student `/student/mobile-desk`; trainer `/trainer/mobile-tools`; admin `/admin/mobile-ops` |
| `vbl64` | 1,190 | integration-vbl (47 at `/api/integration/v1`) | admin, trainer, student `/…/business-lab` |
| `fil64` | 1,021 | registry-fil38 (33 of 33) | admin, trainer, student `/…/files-library` |
| `qa64` | 1,130 | registry-qa (47 of 47) | admin, trainer `/…/qa-peer-review` |
| `enr64` | 878 | enrolment-ops (33 of 33) | admin, student `/…/enrolment-desk` |
| `apl64` | 708 | registry-apl40 (31 of 31) | admin `/admin/appeals-office`; trainer, student `/…/appeals-help` |
| `grd64` | 730 | grade-ops (27 of 27) | admin `/admin/grading-office`; trainer `/trainer/grading-tools`; student `/student/special-consideration` |
| `att64` | 545 | attendance-ops (24 of 24) | admin `/admin/attendance-office`; trainer `/trainer/attendance-tools`; student `/student/my-attendance` |
| `crt64` | 546 | certificate-ops (22 of 22) | admin `/admin/certificate-office`; trainer `/trainer/certificate-tools`; student `/student/my-certificates` |
| `skl64` | 849 | registry-skl42 (31 of 31) | admin, trainer, student `/…/skills-practice` |
| `exm64` | 594 | exam-ops (28 of 28) | admin `/admin/exam-security-desk`; trainer `/trainer/exam-day-tools` |
| `cmp64` | 665 | registry-cmp38 (37 of 37) | admin, trainer `/…/competency-curriculum`; student `/student/my-competence` |
| `liv64` | 302 | live-ops (16 of 16) | admin, trainer `/…/live-class-tools`; student `/student/live-class-help` |
| `sim64` | 479 | registry-sim37 (28 of 28) | admin, trainer, student `/…/simulation-labs` |

Each folder holds a generated route table (`*Routes.ts`), shared pickers (`*Shared.tsx` where needed), panel files and one `*Desks.tsx` with the tabs. Each panel file lists its real routes in its header.

## Things that went wrong and were fixed (read before the next batch)
- **Wrong mount path.** `integration-vbl.ts` is mounted at `/api/integration/v1` (see `backend/src/index.ts`), not `/api/integration-vbl`. The first route table used the wrong mount and the scanner showed 0 of 46 routes covered. `scripts/gen-route-table.py` now takes the mount as an argument: **look the mount up in `backend/src/index.ts` (or `app.ts`) before generating a table**, never assume it equals the file name.
- **Page-name collisions.** Two new pages first reused existing names (`AdminQualityDesk`, `AdminExamOffice`) and one reused an existing path (`/admin/quality-reviews`). The first collision overwrote a page; it was restored from the zip. `scripts/wire-desk.py` now refuses to overwrite a page that was not written by the same batch. **Check `ls pages/*/` and `grep path= App.tsx` for a name and a path before wiring.**
- A learner-side student picker did not exist. `enr64/enrShared.tsx` (`StudentFinder`, `EnrolmentPicker`) searches `GET /students?q=` and `GET /students/:id` and is reused by att64, crt64, skl64, cmp64, sim64. `grd64/grdShared.tsx` (`AssessmentChoice`, `SubmissionChoice`) is reused by exm64.

## Helpers added (committed in `scripts/`)
- `gen-route-table.py <router.ts> <mount> <out.ts> <ExportName>`: writes a literal route table (`get()`/`send()`, as in A63) from a backend router so every route is a plain string the scanner can see.
- `wire-desk.py <batch> '<json>'`: creates the page wrapper, lazy route in `App.tsx`, nav link and (admin) role entry. Run from the repo root.

## Unverified response shapes (all panels read defensively with `rec`, `asArr`, `str`, `num`, `AutoTable`, `ResultView`)
- asn64: shape of `GET …/guide` (`items` + `version`), `GET /allocations/mine` (`submissionId`, `role`, `status`), `GET …/draft-copy` (`text`, `fileAssetIds`, `revision`), `POST /allocate` result (`perMarker`), late-request rows (`reason`, `tier`, `grantedUntil`). Submission text for inline comments comes from `GET /assignments/submissions/:id` (`textAnswer`).
- mob64: dashboard keys (`continueLearning`, `deadlines`, `nextLive`), upload start (`uploadId`, `chunkSize`) and resume (`receivedChunks`), offline manifest items (`id`, `etag`, `bytes`), sync conflict rows (`mine`/`server`). The offline cache uses the Cache Storage API, so saved lessons are not readable by the existing lesson pages yet.
- vbl64: `GET /health`, lookups/units/:id (`assessments[].rubric.criteria`, `learningOutcomes`), credential secret field name (`secret`/`token`/`plaintext`), lab-result rows. Two routes are called by the Lab's servers, not people (`POST /sso/assertion`, `POST /webhooks/vbl`); they are in the route table but have no screen.
- fil64: preview payload (`mode`, `url`, `text`), citation result (`inText`, `reference`), guide detail (`steps`, `done`), translation preview (`options`, `fallback`), coverage (`approved`, `missing`).
- qa64: pack shapes for moderation, rubric and resource reviews (shown with `ResultView`); change-request rows (`steps[].outcome`, `proposal`); `course_review` and `external_examiner` have no submit route in registry-qa, so the workspace shows the checklist only.
- enr64: allocation summary (`cohorts[].classGroups`), history rows, policy keys, access-log rows.
- apl40: eligibility `problems`, deadline `daysLeft/open/closesAt`, case/candidate rows (`conflicts`), report `rows`, retention plan (`eligible`, `years`, `cutoff`).
- grd64: submissions list (`studentUserId`, `score`), import preview (`ok`, `errors`, `id`), borderline rows (`passMark`), lock report counts.
- att64/crt64/skl64/exm64/cmp64/liv64/sim64: list endpoints are read as arrays or `{items|<name>}`; response keys used for display are guesses listed in the code (search for `str(r.` fallbacks). skl64 learner players assume `config.questions/pairs/items/blanks` and an `attemptState.canAttempt` flag; the quick-hand-in and code-submit flows assume `attemptId`.
- liv64/sim64: launch result URL key (`url` / `redirectUrl` / `destination`) and a `?state=` return parameter handled by `LabReturn`.

## Not done / caveats
- Lessons, library resources, questions and policies are chosen by a pasted reference where no list endpoint was found (qa64 `SubjectPick`, cmp64 lesson reference, liv64 lesson reference). A lesson picker for these would be a good small follow-up.
- Staff-only screens that call routes with role checks in services (apl40, qa) rely on the server to refuse; the desks show the server's message.
- `mob64` registers a service worker at `/api/registry-mob43/pwa/sw.js` with scope `/`; this needs the backend `Service-Worker-Allowed` header, and was not run.
