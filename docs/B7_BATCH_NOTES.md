# Batch B7 notes

Base: measur-lms-batch-B6.zip. Scope: build the 20 remaining Partial rows in quality, counselling, attachment and TVETA/CDACC compliance, then add five watch services. Result: 4 rows Done, 16 Partial (see Status). No Unbuilt rows.

## Built (19 services plus 5 watch services, 35 tables, 13 pages)
| Rows | Backend (`backend/src/lib/`) | Router (`/api/registry-b7-*`) | Screens (`components/portal/b7*/`) |
|---|---|---|---|
| QMS-007 delivery observations, planner | `b7-tdr-*`, `b7-ocp-*` | `qa` | ObservationsPanel, ObservationPlanPanel, TrainerObservationsScreen |
| QMS-013 results checks | `b7-rqc-*` | `qa` | ResultsChecksPanel |
| QMS-020 policy reviews | `b7-prc-*` | `qa` | PolicyReviewsPanel |
| QMS-027 equality monitoring | `b7-eqm-*` | `qa` | EqualityMonitoringScreen, StudentEqualityScreen |
| QMS-029 audit closure | `b7-acv-*` | `qa` | AuditClosurePanel |
| QMS-033 evidence records | `b7-evr-*` | `qa` | EvidencePanel |
| CNL-006 support plans, caseload | `b7-spl-*`, `b7-cld-*` | `cnl` | SupportPlansPanel, CaseloadPanel, StudentSupportPlanScreen |
| CNL-008 case closure | `b7-ccl-*` | `cnl` | ClosuresPanel |
| CNL-009/010 statistics, wellbeing reports | `b7-cst-*` | `cnl` | StatisticsPanel, ReportsPanel |
| ATT-003 employer verification, expiry watch | `b7-env-*`, `b7-vxp-*` | `att` | EmployerVerificationPanel, ExpiryWatchPanel |
| ATT-010 feedback chase | `b7-efb-*` | `att` | FeedbackChasePanel |
| ATT-011/012 follow-ups | `b7-vfu-*` | `att` | FollowUpsPanel |
| ATT-014 workplace assessments | `b7-aac-*` | `att` | AssessmentsPanel, TrainerAssessmentsScreen |
| TVC-017 candidates, assessors, licence watch | `b7-car-*`, `b7-alw-*` | `tvc` | AssessmentBodiesDeskScreen, AssessorWatchPanel |
| TVC-028 ODeL monitoring | `b7-odm-*` | `tvc` | OdelPanel |
| TVC-030 TVETS 05:2023 mapping | `b7-tev-*` | `tvc` | StandardsPanel |
| TVC-033 finance access policies | `b7-fap-*` | `tvc` | FinanceAccessDeskScreen |
| TVC-034 official timetable, load view | `b7-tta-*`, `b7-ttl-*` | `tvc` | OfficialTimetableDeskScreen, TimetableLoadPanel |

Each engine has a pure `-rules.ts` and a `-service.ts`. Schema: `backend/prisma/fragments/b7-*.prisma` plus `b7-alter.sql` (the converter skips `String[]` columns, so `b7-alter.sql` adds them). Assemble with `python3 -I scripts/b7-assemble.py`, regenerate the client, then `bash scripts/b7-reapply.sh` from `backend/`. Wiring: `docs/b7-wiring/{qa,cnl,att,tvc}.json` via `python3 -I scripts/b7-wire.py`.

Standards facts are from TVETS 05:2023 (clause headings 4.1 to 4.9, at most 3 sittings, blended learning 30 to 79%). Nothing was invented.

## Verified
- Live flows against PostgreSQL 16, all pass on a freshly rebuilt B7 schema: qa 90, cnl 71, att 66, tvc 85, extra (planner and watch services) 40 = **352 checks**. Scripts: `backend/scripts/b7-flows-*.ts`. They are not idempotent: run `bash scripts/b7-reapply.sh` and delete `CounsellingRequest` rows with reason like 'B7 %' first.
- Real bug found by the flows and fixed: students could see draft support plans before they were offered (`offeredAt` now gates `mine()` and `agree()`).
- Backend `tsc -p tsconfig.b7.json` (files-only config) clean. A full-backend tsc was not run (it runs out of memory here).
- Frontend `tsc`, `vitest` (22 files, 1,070 tests) and `vite build` pass.
- Chromium against vite dev and the live API: all 13 pages and the five new panels load with the right content and no B7 API errors. Forms actually submitted in the browser: student equality declaration, support-plan draft, observation draft, timetable draft. Their results were confirmed in the database or the screen. Only Google Fonts requests failed (sandbox network).

## Status honesty
- Done (form submitted in a browser): QMS-007, QMS-027, CNL-006, TVC-034.
- Partial: the other 16 rows. Flows pass and screens load, but their forms were not clicked.
- TVC-033: policies are stored, approved by a second person and simulated, and `/mine` works, but **real lesson gating does not call them**. The screen says so.
- Response shapes on the frontend were taken from live dumps; shapes not exercised by a clicked form are unverified.
- B6 role quirk: B6 files and `role-access` use a role "HOD", but the real enum value is `DEPARTMENT_HEAD`. Department heads may be locked out of some B6 pages. Not changed here.
- Minor tidy-ups left: a mid-file import in `registry-b7-qa.ts` and a few `as never` casts in Prisma selects.

## Line counts (after Prettier, width 100)
- Backend services, rules and routers: 8,614. Flow scripts and fixtures: 3,128. Together 11,742. Services and routers alone are **below** 10k; the target is only met if the flow scripts count.
- Schema fragments, SQL and scripts add about 1,250 more lines.
- Frontend `components/portal/b7*/`: 8,430 (target 5k).
