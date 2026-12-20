# Database schema (PostgreSQL, schema `poe`) - `db/migrations/001_poe_core.up.sql`
11 tables, 9 indexes, 5 append-only triggers. **Not executed against a database in Batch 1** (no database/repo supplied) - review before applying.

| Table | Purpose | Key constraints |
|---|---|---|
| portfolio | one per learner/programme | state CHECK; queue index; `row_version` for optimistic locking; partial unique "one open per learner+programme+qualification" (drop for POE-CORE-002 programmes) |
| portfolio_unit | units in a portfolio | PK (portfolio, unit) |
| evidence | evidence item metadata | status CHECK; index (portfolio,status) |
| evidence_tag | tags | PK (evidence, tag) |
| evidence_version | file versions (append-only) | sha256, size>0; index on sha256 for duplicate detection |
| criterion_mapping | many-to-many, temporal | unique open mapping; close via `valid_to` |
| submission_snapshot | frozen submissions (append-only) | receipt_no unique |
| decision | decisions (append-only, `corrects_id`) | status CHECK |
| audit_log | hash-chained log (append-only) | prev_hash/hash |
| idempotency_ledger | ingestion keys | PK key |
| standard_entry | standards registry | unique (authority, requirement, version); defaults `unverified` |

Host references (students, users, programmes, units) are stored by value; add FKs via `002_host_foreign_keys.template.sql`.
Large binaries are NOT stored here (`storage_key` points at the host file store).
