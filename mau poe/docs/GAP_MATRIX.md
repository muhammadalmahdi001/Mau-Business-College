# Existing-versus-required feature gap matrix (POE-DOC-003) - ASSUMPTION-BASED
Status of "Existing in LMS" is **UNKNOWN for every row** because the repository was not supplied. Before integration, someone with repo access must fill the column and re-decide each row. Do not treat this as an audit.

| Area | Existing in LMS? | Batch 1 provides | Reuse expectation / smallest change |
|---|---|---|---|
| Identity & roles | UNKNOWN | Role checks via Actor from host | Map LMS roles to `Role` union; no new auth |
| Student/programme/unit registries | UNKNOWN | Reference-by-id only | Add FKs (002 template) |
| Competency/criteria registry | UNKNOWN | Coverage/mapping logic over supplied criteria | Feed criteria from existing registry; if none, build MAP-001..012 |
| Existing student portfolio components | UNKNOWN | New lifecycle + evidence rules | If a portfolio table exists, extend it instead of `poe.portfolio` (do not duplicate) |
| Assessment tools / rubrics | UNKNOWN | Tool approval/versioning rules (ASMT-019/020/037) | Bind to existing tool table |
| Gradebook | UNKNOWN | Pending-recommendation + reconcile rules | Implement `GradebookPort` |
| File storage | UNKNOWN | Validation, chunks, hashing, signed-link logic | Implement `FileStore` |
| Notifications | UNKNOWN | Template/dedupe/retry/escalation rules | Implement `Notifier` |
| VBL | UNKNOWN | Ingestion/idempotency/breaker rules | Implement `VblPort` |
| Audit infrastructure | UNKNOWN | Hash-chain + `poe.audit_log` | Prefer host audit store if present |
| UI component library | UNKNOWN | 9 unstyled semantic components | Restyle with host design system |
