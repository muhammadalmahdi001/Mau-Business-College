# A60 batch notes (frontend, real screens)

Goal: at least 10k lines of real frontend code replacing generated forms. Source added: about 9.9k lines of screens plus ~190 lines of tests. `tsc --noEmit` clean, `vitest` 317 passed, `vite build` passes.

## Shared kit
`components/portal/ui60.tsx` — FormCard, Block, Select, TickGroup, LineList, RowGrid (row-by-row editor, no JSON), State, Aside, plainFacts, listIn, keysOf, lengthOf, sizeOf.

## Screens
| Route | File | API base |
|---|---|---|
| `/student/my-settings`, `/trainer/my-settings`, `/admin/my-settings` | components/portal/PlatformSettings.tsx | /registry-lms38 |
| `/admin/platform-desk` | pages/admin/AdminPlatformDesk.tsx + components/portal/platform/{PlatformCampus,PlatformStructure,PlatformLanguage,PlatformOps,PlatformSwitches,PlatformResilience}.tsx | /registry-lms38 |
| `/trainer/course-structure` | pages/trainer/TrainerCourseStructure.tsx (PlatformStructure source="trainer") | /registry-lms38 |
| `/admin/extensions-desk` | pages/admin/AdminExtensionsDesk.tsx + components/portal/ext/{ExtensionsPanel,IntegrationsPanel,AuditPanel}.tsx | /registry-extn44 |
| `/admin/customise-desk` | pages/admin/AdminCustomiseDesk.tsx + components/portal/custom/*.tsx (9 panels) | /registry-extn44 |
| `/trainer/build-kit` | pages/trainer/TrainerBuildKit.tsx (reuses custom panels) | /registry-extn44 |
| `/admin/examiner-evidence` | pages/admin/ExaminerEvidenceReview.tsx | /registry-ext |
| `/admin/reports-hub` | pages/admin/AdminReportsHub.tsx + components/portal/reports/{ReportRunner,ReportGovernance}.tsx | /registry-rpt40 |
| `/admin/export-desk`, `/student/my-data` | components/portal/DataExchange.tsx | /registry-dex |
| `/admin/data-governance` | pages/admin/AdminDataGovernance.tsx + components/portal/governance/{GovAssets,GovLifecycle,GovOversight}.tsx | /registry-gov38 |
| `/admin/performance-desk` | pages/admin/AdminPerformanceDesk.tsx + components/portal/performance/{PerfHealth,PerfProtect}.tsx | /registry-perf39 |
| `/student/reassessments`, `/trainer/reassessments` (tabs: requests, moderation, curriculum documents) | components/portal/{ReassessmentPanels,ModerationPanels,CurriculumDocs}.tsx | /registry-cmp38 |
| `/student/course-documents` | pages/student/StudentCurriculumDocs.tsx | /registry-cmp38 |

Wiring: App.tsx lazy routes, lib/role-access.ts (admin pages), adminLinks / trainerLinks / studentLinks. Test: lib/routes60.test.ts checks route, link and role entry for every page.

## Unverified shapes (read defensively; check in a browser first)
- Perf desk: `/availability`, `/latency`, `/error-rate`, `/backlog`, `/resources`, `/database-capacity`, `/storage-capacity`, `/slow-queries`, `/query-advice`, `/connection-pool`, `/cache-strategy`, `/slo`, `/test-runs` (generic tables/facts when keys differ).
- Governance: `/processor-map`, `/processor-gaps`, `/reconciliation/*`, `/validation/*`, `/lineage/:id/trace`, `/audit-trail/integrity`, `/ownership-transfer` history.
- Reports: `POST /run/:key` result (`table.columns[{key,label}]`, `table.rows`, `calculation`), `/versions/:key/compare`.
- Customisation: `/grading-scales/convert`, `/policies/effective`, `/notification-templates` list, `/locales` coverage.
- Cmp: competency picker for staff uses `/competency-map/competencies` (READ roles include TRAINER); a student's competencies come from `/competency/passport/mine`.
- Downloads: report PDF/XLSX downloads are not wired (CSV is built client-side from the run result).
- Data governance record classes (archival, holds, disposal) are typed as free text; the server validates them.

## Behaviour choices
Nothing asks for an id or JSON: people, programmes, courses and competencies are picked from lists; lists are edited row by row; destructive actions use a two-step confirm; forms show why Save is disabled.
