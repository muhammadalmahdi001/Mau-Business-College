# B9 — 59 register rows cleared to Done, each with a live Chromium proof

## Result
`docs/portal-expansion/PORTAL_EXTENSION_REGISTER.xlsx` (Summary, recalculated): Done 519 → 578, Partial 118 → 59, Unbuilt 0, maroon 97 (unchanged, not built). A row was flipped only after its proof script passed against the running API and PostgreSQL. Evidence column names the script; "Built in batch" = B9.

### Proven without new code (34 rows) — existing features exercised in Chromium
- Governance (`proof_gov.py`): BRD-011, 016, 019, 020, 021, DIR-016, DIR-024
- Executive (`proof_exec.py`): DIR-002, 003, 004, 007, 015, 017
- HR (`proof_hr.py`): HRM-023 to 028, ROOT-026
- Admissions (`proof_adm.py`): ADS-003, 005, 013, 014, 015, 017, APP-003, APP-010
- Workflow (`proof_wf.py`): DIR-018, 025, 026, 027, ROOT-030, WFL-013

### New code, proven (25 rows)
- `proof_b9a.py` (14): STD-016, 032, 033, 034 · ALU-002, 003 · CAR-001, 004, 008, 009, 011 · HOD-013 · TRO-016, 018
- `proof_b9b.py` (11): AUD-004, 005, 006, 010, 015, 016 · RIN-003, 004, 005, 013, 015
Each script drives the real screen and also checks the refusals (wrong role, wrong state, bad input, other people's data).

## What was built
- Migration `20271201000000_b9_desks` (17 tables, `B9*`, no relations); models in `prisma/fragments/b9-desk.prisma`.
- Backend `lib/b9-{common,request-rules,request-service,staff-service,career-service,audit-service,inspection-service}.ts`; routers `routes/registry-b9-desk.ts` (`/api/registry-b9-desk`) and `routes/registry-b9-audit.ts` (`/api/registry-b9-audit`), mounted in `index.ts`.
- Frontend `components/portal/b9/*` (RequestsScreen, ServiceQueueScreen, NoticesScreen, NeedsScreen, CareerDeskScreen, AuditDeskScreen, InspectionDeskScreen) and nine pages. Routes: `/student/requests`, `/alumni/requests`, `/trainer/notices`, `/admin/{service-requests,staff-notices,development-needs,career-desk,audit-desk,inspection-desk}`; links, `role-access.ts` entries and `lib/routesB9.test.ts` added.
- Rules worth knowing: a requester may hold at most 2 open requests of one kind; declines need a 10-character reason; a finding is verified by the lead auditor, never its owner; an audit cannot close with unverified findings or outstanding evidence; report versions are immutable; inspector access is at most 30 days, refuses personal-data areas, ends on revoke or expiry, and every open or refusal is logged; career statistics hide any group under 5 people.

## Checks run
Frontend `tsc --noEmit`, `vitest run` (1079 tests), `vite build` all pass. Backend: the whole-project `tsc` runs out of memory on this box; the B9 files were typechecked on their own (clean) and run live. New proofs: 25/25 rows pass; earlier 34/34.

## Not flipped, and why
QMS-018 (no corrective action in data), AUD-011 (no fee items), DPR-032/033/049 (renewal and termination not run). 59 Partials remain; list in `docs/NEXT_BATCH.md`.

## Test notes (not app bugs)
Postgres here runs in Africa/Nairobi, so SQL back-dating must use `now() at time zone 'utc'`. Backend flow scripts with date-dependent steps (HR leave, executive "move training") still fail on a fresh DB; not touched.

## Gaps / honesty
- No row was flipped on static evidence. Email delivery, file upload and external systems were not exercised: evidence is entered as links.
- Inspector access cannot open personal-data areas at all (deliberate); a data-protection disclosure route is a later item.
