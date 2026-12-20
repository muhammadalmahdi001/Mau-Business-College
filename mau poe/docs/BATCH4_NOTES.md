# Batch 4 notes

**Result:** 142 new dedicated services (cumulative 535: Batch 1 159, Batch 2 120, Batch 3 114, Batch 4 142). Register after Batch 4: **BUILT 560, PARTIAL 119, UNBUILT 80 of 759** (was 418 / 181 / 160). Tests: 549/549 passing, 0 failing, 0 skipped. Added: 142 service files (3506 lines), 8 test files (1756 lines), 14 React components with pure `View` parts (246 lines), 3 hooks/helpers, 5 shared core helpers.

Each service is one file with its own code, role list and logic (rules, calculations, state checks). None is create/read/update/delete plumbing. Each has at least one test named for its code, and the register marks it green only because that test passed.

## What was built (by namespace)
- ACC: 2
- ADM: 2
- APPEAL: 8
- ASMT: 12
- ASSR: 13
- AUD: 1
- CONT: 1
- CORE: 2
- DEC: 10
- EVID: 10
- FOL: 2
- ID: 4
- MAP: 2
- NOT: 3
- OPS: 3
- QUAL: 3
- REP: 4
- RPL: 6
- SEC: 10
- STO: 2
- SUB: 13
- VBL: 9
- VER: 10
- WORK: 10

Highlights that are more than rule checks: real `.xlsx` writer (REP-022) and real PDF writer (REP-023), both dependency-free; RFC-style email builder with quoted-printable and RFC 2047 headers (NOT-011); GSM-7/UCS-2 SMS segment counter (NOT-013); WebVTT caption validator (ACC-005); static index analysis of SQL migrations (OPS-003) and migration verification (OPS-015); hash-chained decision and quality histories (ASSR-025, QUAL-025); reproducible seeded sampling (VER-005); HMAC source-signature verification with replay protection (QUAL-029); path-based redaction with wildcards (SEC-028); PII masking for Kenyan formats (SEC-031).

## Checked outside my own tests
- The generated `.xlsx` opens in openpyxl with correct values, bold header, frozen pane, and `=1+1` kept as text; no warnings after I added the standard `Normal` cell style. The register workbook's formulas were recalculated in LibreOffice (560 built / 119 partial / 80 unbuilt).
- The generated PDF passes `qpdf --check`, reads in pypdf (3 pages) and `pdftotext`.
- React components were rendered server-side with react-dom (6 render tests, e.g. hostile text is escaped). **Not** tested: a real browser, keyboard use, screen readers, mobile.

## Things I found and changed while building (stated plainly)
- **POE-OPS-003** first reported `poe_portfolio_learner_idx` as redundant. Running it on your real migration showed the longer index is partial (has a WHERE), so it does not cover all rows. Fixed: partial indexes no longer count as covering.
- **POE-MAP-009** gained an `expired` status (competent work exists but is older than the currency window) after the first test showed that case was reported as `in_progress`.
- **tsconfig.json did not include `.tsx` files**, so `npm run typecheck` never covered the React components in Batches 1-3. I added `src/**/*.tsx`; all existing components pass. `types/shims.d.ts` also gained `readFileSync` and `react-dom/server`. Delete the shims in the host repo as before.
- Test corrections: Nine of my first-draft test expectations were wrong and were fixed after re-deriving each by hand against the rules (ID-001 order-only name differences are 'equivalent' by design; EVID-014, EVID-024, ASSR-016, VER-013, VER-017, VER-021, VER-025 miscounts; one session-timeout test used the wrong clock time). No service logic was bent to fit a test.

## Finding about the database (not applied)
`db/migrations/001_poe_core.up.sql` has two foreign keys with no index: `poe.decision.corrects_id` and `poe.standard_entry.superseded_by`. Suggested, not added (no migration was changed):
```sql
CREATE INDEX IF NOT EXISTS decision_corrects_id_idx ON poe.decision (corrects_id);
CREATE INDEX IF NOT EXISTS standard_entry_superseded_by_idx ON poe.standard_entry (superseded_by);
```

## Limits of "green" for this batch
- Services are domain logic. They do not touch your database, LMS, mail or SMS gateways, or storage: NOT-011 builds an email but does not send it; NOT-013 counts segments but does not send; REP-022/023 return file bytes; STO-018, OPS-003/015/018 analyse data you pass in, not live infrastructure.
- SEC-003/004/005/006/011/020/021 are policy evaluators. They protect nothing until the host's endpoints call them (see docs/INTEGRATION_PLAN.md).
- Nothing is verified against the main school portal; its repository was not supplied.

## Still open (80 unbuilt, 119 partial)
Unbuilt by namespace: ACC 1, ADM 7, APPEAL 1, AUD 1, CDACC 6, DOC 3, INT 12, NITA 13, OPS 8, REP 1, SEC 5, STO 5, TST 16, VBL 1. Most INT, TST and DOC items need the host repository, a database, CI or a human sign-off, so they cannot be honestly marked built from here. NITA (13), CDACC (6), ADM (7) and OPS (8) hold the remaining buildable logic and are the natural Batch 5.
