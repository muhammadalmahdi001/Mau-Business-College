# Batch A21 report

**Blue rows: 623 -> 661 (+38).** Not compiled, not run against a database (no install in the review environment). Tests: 106 pass in the A21/A20/integration/iam/api-shape groups; `node scripts/release-preflight.mjs` passes.

## Built
- ASN054 assignment review requests (new `Appeal.assignmentId`, rule, service, route, student button) and the AdminAppeals decision fix.
- SIM012 trainer-assigned lab tasks (trainer picker + student list).
- INTG050 credential rotation with a grace period (`expiresAt`, rotate route, UI).
- QA011 approval-chain separation of duties and concurrency guard; REG008 evidence-count fix.
- AI050 per-minute burst limit; TST031 `classifyInbound` extraction; UX007/UX015 `friendlyError`; UX008 confirmations on 12 irreversible deletes.
- Role-gate alignment: virtual-lab, results-approval, compliance, qa-governance, courses (principal read).
- Release process doc + `release-preflight.mjs`. Repaired stale LMS008 test.

## Migrations added
`20261024090000_a21_assignment_appeal`, `20261024100000_a21_credential_expiry` (both additive).

## Not done (see NEXT_BATCH.md WP1)
DEV006, QA017, CMP032, SIM021/022, UX001/003/004/005/006/012/013, INTG042, TST002/003/030, most AI rows.
