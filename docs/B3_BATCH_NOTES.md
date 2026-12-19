# Batch B3 notes

## What was built
Five slices, each wired schema, service, route, screen and role access (`docs/b3-wiring/*.json`, `scripts/b3-wire.py`):
- **Workflow**: threshold history, compensation dispatch, delegation limits, chain integrity, policy approvals (`lib/wf-*`, `routes/registry-b3-workflow.ts`, `b3workflow/`).
- **Applicant**: privacy notice, document checklist, eligibility, duplicates, statistics, capacity watch, audit trail, comms (`lib/adm-*`, `routes/registry-b3-applicant.ts`, `b3applicant/`; applicant pages under `/applicant/*`).
- **HR**: document access, reports, record corrections, retention, grievance routing, minimisation, gate coverage (`lib/hr-*`, `routes/registry-b3-hr.ts`, `b3hr/`).
- **Governance**: report register, policy reviews, restricted reports, regulatory deadlines, performance targets, boundary scan, board access (`lib/gov-*`, `routes/registry-b3-governance.ts`, `b3governance/`).
- **Executive**: overview, trends, delivery, budget, risks and incidents, staff performance (`lib/exec-*`, `routes/registry-b3-executive.ts`, `b3executive/`).
One migration: `20270701090000_b3_portal_extension` (fragments in `backend/prisma/fragments/b3-*`).

## What was checked
Backend tsc clean against the full schema; frontend tsc, vitest route test and vite build pass; `tests/b3-rules.test.ts` (10 tests) passes; migration check passes; openapi regenerated. Full backend suite: 1,902 of 1,919 pass. The 17 failures are in files this batch did not write (older UX/static audits, moodle, trainer-authoring, tst035, admissions-workflow, batch69-72, and `workflow-engine.ts` not mounted); the openapi and route-contract failures were fixed by regenerating.

## What was NOT done (be honest)
- Nothing ran against a real database or a browser. All 34 touched rows stay **Partial**; none was marked Done.
- Line targets missed: about 4,900 lines in new backend files and about 4,000 lines of new frontend screens (plus 530 lines of page wrappers), against 10,000 and 5,000 requested.
- Rule tests cover only a subset of the new rules (risk, regulatory, policy review, budget, small cells, grades, SMS, retention, duplicates). No tests for workflow rules, grievance routing, board access, executive trends or staff performance.
- Prisma field names guessed in the services (admOffer, hrGrievance, etc.) pass tsc but have never met data.
- `importStaff()` has no actor and is unguarded. DIR-007 is by category only because Expense has no department.
- Comms email/SMS copies depend on notification providers and are untested.
