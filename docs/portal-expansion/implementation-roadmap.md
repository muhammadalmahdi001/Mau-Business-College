# Implementation roadmap

- **A1 (this batch)**: forensic audit, 734 new codes, status board, strict authz resolver, JWT algorithm pin, account revalidation, route-audit review, 9 pure tests.
- **A2**: wire requirePermission into new routes; migrate hasPermission call sites; /role-permissions self-escalation guard; TOTP MFA (IAM-020/021); privileged-access requests with expiry and second approver (ROOT-018/019/026); rate limit on public upload; JWT iss/aud; token revocation.
- **A3**: audit-log hash chain; maker-checker on ledger; bank/gateway reconciliation; workflow separation-of-duties; executive delegation limits.
- **A4**: data-protection core: DPIA, breach register with 72-hour tracker, retention schedules and legal holds, processor register, consent and notice versioning (extend DataRequest).
- **A5**: missing role workspaces: Board, Counsellor, HR, Inspector, Alumni, Applicant.
- **A6**: TVETA/CDACC evidence, inspection packs, malpractice routing, finance-based LMS access policy.
- **A7**: full verification: install deps, build, run all tests, migrations, runtime re-audit.

Each batch: small, reversible, additive; feature statuses updated honestly.
