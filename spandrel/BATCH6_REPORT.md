# SILAS batch 6 - backend (INS institutional intelligence + batch-5 carry-overs)

Scope: **INS (25 features, INS001-INS025)** as the `ins` microservice (`/api/v1/ins/...`, 166 routes, migration 12, permissions `ins.*`), plus the three items left open in batch 5: **agent tools for
ANA/DOC/RES/EDU (and INS)**, **workflow dry-run**, **privacy export/erasure**. Start with `docs/INS_MODULE.md`.

## Size (measured, not estimated) - **below your 10,000-line target**
| Measure (backend source only; tests excluded) | Lines |
|---|---|
| Real code (tokenised: no blanks, comments or docstrings) | **8,136** |
| Non-blank, non-comment physical lines (the measure batch 5 reported as "about 8,400") | **8,413** |
| Physical lines including blanks and docstrings | 9,858 |
| Plus migration 12 and small edits to routes_agt / routes_platform / lifecycle / register | about 150 |
| New tests, fixtures and doubles | about 2,470 |

You asked for at least 10,000 real backend lines. **I delivered about 8,500 by the batch-5 measure, so I missed it by roughly 1,500 lines.** I did not pad. I stopped when asked to wrap up; the
features I had planned to close the gap (below, "Not done") are genuinely useful, not filler. `scripts/count_lines.py` reproduces the numbers.

## What was built
- **INS001 assistant** with safety, FAQ deflection, explainable routing, record + document answers, abstention with office contacts, optional validated re-wording; **versioned, approval-gated records**
  (24 kinds), **CSV importer** with dry-run diff, **go-live readiness audit**, **personal digest**.
- INS002/003 policy and handbook (clause, version, warnings, obligations list) - INS004 calendar - INS005/006 programmes and units - INS007 admissions - INS008 registration - INS009/010 examinations and exact
  assessment arithmetic - INS011 fees - INS012-014 student/trainer/registrar support on one **service-desk engine** (SLA, confidentiality, separation of duties) - INS015 library - INS016 ICT (credential guard) -
  INS017 quality assurance - INS018 reporting (sourced figures, explicit gaps, Word export) - INS019 administrative documents (safe templates, style checks, minutes) - INS020 analytics (small-group suppression) -
  INS021 FAQ intelligence (nightly source checks) - INS022 announcements - INS023 service navigation - INS024 workflows - INS025 decision support.
- **35 agent tools** (`silas/agt/tools_ext.py`): ana, doc, res, edu, ins; read-only except two approval-gated writes; run as the user, outputs trimmed and marked untrusted.
- **Workflow dry-run** (`silas/agt/dryrun.py`, `POST /agt/workflows/dry-run`, `/failure-matrix`): real expression engine, inferred or supplied mocks, preflight, estimates, failure matrix.
- **Privacy hub** (`silas/core/privacy_hub.py`): `GET /me/data`, `/me/data/export` (ZIP with checksums), `/me/data/erase/plan`, `/me/data/erase`; AGT, WEB and INS providers.

## Status (register: 17 GREEN, 8 YELLOW, 0 BLACK for INS; `python scripts/verify_register.py` = 0 problems)
YELLOW: INS001 (routing keywords need tuning on real questions), INS002/003 (depend on document quality), INS012 (keyword triage; contacts must be configured), INS017, INS020, INS022 (heuristics), INS025.
BLACK-style dependencies (all documented in `register/BLACK_REGISTER.md`): `BLK-INS-PORTAL` (student's own record), `BLK-INS-CONTACTS`, `BLK-INS-DATA`, `BLK-HF-INS`.

## Tests
New: 25+ INS test classes in `tests/test_ins_*.py`, `tests/test_batch6_agents_privacy.py`, `tests/ins_base.py` (seeds a whole approved college through the real approval path). Every INS code has tests named
after it. **Full suite: 1,228 tests pass, 4 skipped (pre-existing).** Two older tests that hard-coded the migration list were updated to include migration 12.

## Bugs the tests found and I fixed (real ones)
- the stemmer turned "phones" into "phon" and "exams" never matched "examination": document answers silently found nothing;
- hybrid retrieval returned nothing for a natural question while keyword search found it - now falls back to keyword and condensed queries, and a weak one-word match is no longer accepted as an answer;
- "Is a student allowed a mobile phone?" was refused as a request for another person's records (case-insensitive id pattern);
- "5 June" was matched inside "15 June" when classifying notice dates (wrong deadline);
- the supplementary-exam band compared 39.1 with a 35-39 range; days-left counts changed by time of day; FAQ clustering merged by union instead of nearest member;
- course codes were read from "March 2026" and "term 2026"; a requester's waiting-for-information task never appeared in their task list.

## Not done / next (batch 7)
1. About 1,500 real lines to reach 10k: **session entity carry-over and "escalate this answer to a request"**, **per-user ask rate limits and flood control**, a **starter data pack** (default grading scale,
   exam rules, playbooks, glossary), **global search** across records, FAQs, notices and documents, **CSV export** of desk metrics and question analytics with spreadsheet-formula protection.
2. Portal integration (INTG) so registration, fees and library read the signed-in student's own record.
3. Tune the routing keyword tables on the first month of real questions (`GET /ins/analytics/unanswered`).
4. UI (UX module) for records approval, the desk queue and the assistant.
