# B11 batch notes (partial batch)

Result: 3 of the 22 Partial rows turned Done (DPR-032, DPR-033, DPR-049). Register: 618 Done, 19 Partial, 97 Other module.

## Built
- DPR-032 backup-expiry coordination: tables B11BackupSet / B11BackupHold (migration 20271211000000_b11_dpr), functions in lib/b10-dpr-service.ts, routes in routes/registry-b10-dpr.ts, "Backups" tab on /admin/data-governance-desk.
- DPR-033 and DPR-049: proved through the existing B4 screens (/admin/retention-exceptions, /admin/processor-contract-checks).

## Behaviour changed on purpose
- lib/b4-dpr-service.ts: no role may complete or waive a processor contract check it opened (a Principal could previously complete their own).

## Stand-ins (disclosed)
- Passing of time is simulated with SQL (backup expiry date, retention exception end date).
- Retention job exercised via /registry-sec37/retention/run on a seeded rule and seeded failed-login rows.

## Checks
- Fresh-DB run: proof_dpr 7/7, proof_b11dpr 1/1, proof_b11dpr2 2/2. Backend tsc, frontend tsc and routesB10 test pass.
- NOT run: the older b4-flows-b4.ts node:test against the contract-check rule change, and the scope/employer/trainer/registry/platform/engage proofs.

## Environment lessons
- Fresh container has no Postgres: apt install postgresql-16, initdb into /home/claude/pgdata (owner postgres, trust auth).
- Install deps inside backend/ and frontend/ (npm ci), then npm i --no-save the Prisma 6.19 packages in backend/; run backend/scripts/b4-runtime-generate.sh.
- Backend tsc needs about 7 GB of heap: add an 8 GB swapfile on a 4 GB machine.
- ClamAV installs via apt but freshclam cannot download signatures here.

## Still Partial (not started)
RPT-012, DOC-008, QMS-018, AUD-011, CAR-002, RIN-009, NTF-007, IAM-007, IAM-016, IAM-022, IAM-024, IAM-035, SCR-001, SCR-026, NTF-002, DOC-003, ICT-032, TKT-015, TRO-022.
