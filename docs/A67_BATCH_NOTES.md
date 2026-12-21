# A67 batch notes — Virtual Technology Labs

## Screens and routes

- Added a shared, hand-built Labs hub for learners and trainers:
  - `/student/technology-labs`
  - `/trainer/technology-labs`
- The hub links to all 18 named VTL areas, the AI and Network consoles, NETLAB projects/review, and both terminal experiences. It reuses the existing VTL catalogue and task screens rather than duplicating their 402 feature pages.
- The learner catalogue now has responsive area navigation and human-readable feature labels; developer identifiers such as `LAB001` and `NET256` are absent from the VTL tree.
- LMS SSO opens a destination in the VTL through a typed target allowlist. The assertion stays in the URL fragment; blocked popups and launch failures are reported.
- Terminal environment now restores its intended PATH after system shell startup, keeping the learner venv ahead of host paths. npm global installs still target the learner workspace without setting NVM-incompatible `NPM_CONFIG_PREFIX`.

## Main files

- `frontend/src/pages/shared/VirtualTechnologyLabsHub.tsx`
- `frontend/src/pages/student/StudentTechnologyLabs.tsx`
- `frontend/src/pages/trainer/TrainerTechnologyLabs.tsx`
- `frontend/src/lib/virtualLab.ts`, `frontend/src/App.tsx`, and student/trainer link files
- `virtual labs/integration/gateway/public/vtl-targets.mjs` and `platform.js`
- `virtual labs/vtl/web/learner/js/pages/labs.mjs` and related catalogue styles/components
- `virtual labs/vtl/microservices/terminal/shellenv.mjs` and `packages.mjs`
- `scripts/a48-spec-paths.mjs` now excludes the shared `tidy.ts` helper and identifies malformed specs explicitly.

The frontend diff contains approximately 350 added and 11 removed lines, including tests. No duplicate LMS screens were generated for the existing VTL feature catalogue.

## Register

`python3 scripts/fe-register.py --batch A67` completed. It refreshed the workbook to 2,030 feature groups and 5,480 routes: 1,987 Done, 42 Partial, 1 Unbuilt; 38 router files still have generated-only routes. No rows improved in this batch because the new hub launches VTL service routes rather than adding calls to the LMS register's backend routes. The optional spreadsheet recalculation script was unavailable, so formula caches were not refreshed.

## Validation and limitations

- Terminal service: 54 passed, 0 failed, 6 skipped (UI tests need jsdom; one ownership test needs root). Real local/global npm, pip/NumPy/SciPy, terminal project, and preview workflows passed.
- AILAB: 52 passed. NETLAB: 84 passed.
- VTL SSO/gateway focused tests: 34 passed. The Render workbench patch smoke test passed in the earlier batch validation.
- Frontend Vitest: 1,101 passed. A targeted TypeScript check covering the VTL screens and tests passed across 172 files.
- Live Render checks against `https://mau-virtual-labs-web.onrender.com` confirmed the health endpoint, learner portal, and labs module respond with HTTP 200. The module still matches the pre-A67 commit after the Blueprint change was pushed, so the live VTL service has not yet adopted the new deployment configuration.
- The root `render.yaml` now declares the existing VTL API and web service names with deploy-after-green-CI settings. The user reports syncing/adopting the existing services, but the public gateway `platform.js` and API-served `labs.mjs` still match the pre-A67 commit. Confirm both services deployed the latest `main` commit (not just the web service); if not, manually deploy the latest commit and check each service's branch, root directory, and build logs. No Render API credential or dashboard session was available here. Keep secrets and persistent disk configuration in Render.
- Render does not allow the terminal's user namespaces; the supervisor therefore keeps full shell sessions disabled there. Do not enable `TERM_ALLOW_UNSAFE=1`: learners would share a system account. Use a namespace-capable host for isolated shells; the guided command terminal remains the safe Render option.
- The local full frontend type-check/Vite build and LMS API Docker build were terminated by the command environment without diagnostics. Both VTL Docker images built locally. CI initially hit Node's default heap limit; the TypeScript step now uses a 4 GB heap, and GitHub Actions on `8394485` passed backend type-check, route/schema checks, unit and database tests, frontend production build, and dependency audit.
- The live LMS-to-VTL SSO assertion exchange, project completion callbacks, and persistence after a Render restart were not exercised. Preserve the matching SSO/webhook secrets and the existing persistent disk settings in Render.
