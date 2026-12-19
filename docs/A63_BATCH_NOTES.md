# Batch A63: notes

**Result:** 9 desks, 15 pages in 3 portals (+ 1 trainer re-route), 16,127 lines of new frontend code (no tests, no docs). Nine router files were covered end to end.
Register (`python3 scripts/fe-register.py --batch A63`, then `recalc.py`): features Done 1173 → 1317, Partial 577 → 520, Unbuilt 240 → 153; routes Done 3143 → 3507 (+364).
Check: `npx tsc --noEmit`, `npx vitest run` (379 pass) and `npx vite build` all pass. **Screens were not run against a live backend.**

## Desks (folder, lines, router, portals, route)
| Folder | Lines | Router | Pages |
|---|---|---|---|
| `perf63` | 2,644 | registry-perf39 (62 of 62) | admin `/admin/reliability-desk` |
| `acc63` | 2,961 | registry-acc42 (54 of 54) | admin, trainer, student `/…/accessibility-desk` |
| `onb63` | 1,283 | registry-onb39 (47 of 47) | admin, trainer, student `/…/onboarding-desk` |
| `int63` | 2,008 | registry-int45 (44 of 44) | admin `/admin/integrity-desk`, trainer `/trainer/honest-assessment`, student `/student/integrity-desk` |
| `sup63` | 1,799 | registry-sup37 (33 of 35) | admin `/admin/support-desk` |
| `gam63` | 1,379 | registry-gam41 (34 of 34) | admin, trainer, student `/…/gamification-desk` |
| `ait63` | 1,361 | registry-aitrust45 (31 of 31) | admin, trainer, student `/…/ai-trust-desk` |
| `srch63` | 1,172 | registry-srch41 (30 of 30) | admin, trainer, student `/…/search-desk` |
| `live63` | 1,212 | registry-live43 (29 of 31) | admin, trainer `/…/live-control` |

Each folder has a literal route table (`*Routes.ts`, using `get()`/`send()` like `perf62/perfRoutes.ts`), panel files whose header comment lists the real routes, and one desk file. Pages are thin `PortalShell` wrappers. Tests: `lib/routes63.test.ts` (routes, links, role entries, two small logic checks).

## Not covered (deliberately)
- sup37 `GET /faq` (learner FAQ list; the existing student support screens read it) and `POST /guides/runs/:id/abandon` (needs the learner's guided-fix runner, which is not built).
- live43 `GET /calendar/feed/:token.ics` (public token feed, opened by calendar apps, no screen) and `POST /sessions/:id/captions/webhook` (called by the caption provider, not by people).
- `/trainer/integrity-desk` already existed (A56), so the new trainer integrity screens are at `/trainer/honest-assessment`.

## Unverified response shapes (read defensively with `rec`, `asArr`, `AutoTable`, `FactList`)
- perf39: `/latency`, `/error-rate`, `/backlog`, `/resources` rows (keys tried: `route|name|queue|kind`, `p95|ratePct|depth|usedPct`); `/degradation` (`effective`, `auto`, `manual`); `/circuits`; `/slo` (`targets`, `met`, `budgetRemainingPct`); capacity snapshots.
- acc42: audit answers (`findings|issues|problems`, `score|passPct`); `/documents/guide` (`checklist` of `{key,label,weight}`); `/at/matrix` (`tools`, `combinations`, `corePages`); `/wcag/latest`; `/alt-text/missing` (`lessons[].blocks[]`).
- onb39: tutorial/guide `GET` (`steps`, `progress.{stepsDone,pct,next}`); checklist `GET` (`items[].done`, `startedAt`, `completedAt`; assumed empty or no items when not started); `/troubleshooting` (`guides[]`).
- int45: case detail/list keys (`title`, `status`, `studentName`); `/cases/:id/decision-readiness` (`ready`, `blockers`); `/evidence/verify` (`intact`); response thread (`kind: request|response`). Confirm word for evidence and enums were copied from `a45-int-rules.ts`.
- sup37: routing rules, `/appointments/queue` (`options[]` of times), chat queue/transcript, `/analytics` (`byCategory`, `byTeam`, medians), `/attachment-retention` (`normalDays`, `confidentialDays`), `/faq/candidates`.
- gam41: `/config?scope=` (`enabled`, `pointsEnabled`, … assumed names), `/rules/defaults` (`points`, `dailyCaps`), `/leaderboard/:id` (`entries`, `myRank`, `hidden`), `/personal/:id`, `/eligibility/mine`.
- aitrust45: `/ai-consent/mine` (`features[]` with `feature`, `version`, `granted`, `required`, `summary`); delete-all confirm word is `DELETE ALL`; `/ai-confidence/calibration` (`bands`, `wrongWhenSurePct`).
- srch41: result rows (`results|hits|items`, each `kind`, `title`, `snippet`, `url`); `/relevance` (map of kind → weights); `/index/stats`.
- live43: session list taken from `GET /live-classes?days=30` (another router; items assumed `id|sessionId`, `title`, `startsAt`); recording downloads log; participation table.
- Admin role lists on new pages are my reading of the router `T`/`ADMIN` sets; the API still enforces the real rule.

## Backend
No backend changes.

## Things the next agent should know
- Do not run `prettier --write` over `src/pages` or other old folders; it rewrites ~270 files. Format only the new `*63` folders and new pages.
- `scripts/fe-register.py` found the literal route tables in imported files, as in A62.
