# Batch B1 report: portal extension register audit

Scope: re-audit all 734 codes of the portal extension register (`new-feature-catalog.csv`, batch A1) against the repository at batch A66, and credit features that were built under other registers (LMS 2,010 codes, the original 400, registry-* batches). Documents only: no application code was changed and nothing was removed.

## Result

| | A1 (15 Oct) | B1 |
|---|---|---|
| 🔵 Done | 126 | **403** |
| 🟡 Partial | 389 | **171** |
| 🔴 Unbuilt | 219 | **63** |
| 🟤 Other module (maroon) | n/a | **97** |

**Maroon (97):** the Library (LBR, 14), Finance (FIN, 37), Accounting (ACT, 23) and Examinations (EXO, 23) workspaces are being developed in other modules and integrated later, so they are marked done-elsewhere and are not to be implemented here. Accounting is treated as part of finance; revert ACT in the workbook if that was not intended. The audit result before the override is kept in each row's Evidence text (for example "Audit before reassignment: Yellow").

309 codes moved to Done among the remaining 637. One A1 green was moved down: **APP-001** (A1 counted the public application form; there is no signed-in applicant dashboard, so it is Partial).

Excluding maroon, 403 of 637 are Done (63%) and 574 of 637 are Done or Partial (90%). Weakest areas: Applicant (0 of 13 Done), Alumni (0 of 10), Workflow service (1 of 14), Employer (1 of 12), HR (11 of 28).

## Method

1. Built an index of 1,550 services, 195 routers, 4,493 routes with their screens (from the frontend register), 960 models, 528 pages, 249 tests, plus the LMS checklist (2,010 rows with verification notes) and the original audit.
2. Matched each feature to candidate equivalents by name, then decided by reading routes, models and service code. Where the equivalent is an LMS or original-register row, its code is cited in the Evidence column.
3. Decision rule: Done = specific capability present and wired (service or route, plus a routed screen where one is needed). Partial = the domain exists but the specific capability or screen is incomplete (the Gap column says what). Unbuilt = nothing found.
4. Checked every service, page and register id named in the evidence exists in the repository; fixed three wrong names.

## Limits (read before relying on blue)

- Static check only: nothing was compiled, run or clicked through.
- Blue rows mapped to an LMS row are only as strong as that row. Rows depending on features that could not be tested in the sandbox (database capacity, slow-query, migration deployment, dependency scan, encrypted backups, malware scanner, real email) carry the flag `untested/unproven` or a gap note.
- About a third of the blue rows are A1's own verified greens, kept.
- Judgement calls exist, especially yellow versus red where a generic feature covers part of a specific one (for example COI declarations, restricted analytics). Challenge any row; the evidence column says what it was based on.

## What is still missing (63 red)

Governance and executive: strategic objectives, board COI declarations, board document access history, approval thresholds, Principal versus Deputy differentiation, security exceptions, admin versus business-record separation (BRD-003/012/020, DIR-026/027, ROOT-017/026).
Shared workflow engine: thresholds, resubmission, evidence rules, deadlines, escalation, versioning, cancellation, rollback (WFL-004/006-009/011-013).
Applicant, alumni and employer experiences: no applicant dashboard, offers, offer acceptance, missing-information requests, alumni surveys and communications, employer messaging and user management (ADS-006/009/010/015/019, APP-002..013, ALU-004..010, EMP-008..011).
HR: recruitment, applicant tracking, leave, staff attendance, appraisals, contract renewals, asset return, grievances (HRM-001/002/013-015/019/022/027).
Smaller: QMS-018 root cause analysis, STD-017 scholarship applications, HOD-012 resource requests, CNL-012 case retention, CAR-005/010, ATT-011/012/015, AUD-011, RIN-010/011, DPR-033/042/049, SCR-010.

## Files

- `PORTAL_EXTENSION_REGISTER.xlsx` (Features sheet with Box formula, Summary with live counts)
- `FEATURE_STATUS_BOARD.md` (new), `FEATURE_STATUS_BOARD_A1_archive.md` (old)
- `new-feature-catalog.csv` and `feature-code-registry.csv`: status updated; `a1_status` and `b1_evidence` columns added
- `docs/CODEMAP.md`, `docs/NEXT_BATCH.md` recreated
