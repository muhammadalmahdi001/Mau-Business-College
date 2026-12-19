# Architecture decisions (Batch A1)

Additive-only rule: nothing existing is removed; all batches (A1, A2, A3 ...) extend the current portal.

| ID | Decision | Status |
|---|---|---|
| AD-A1 | Main portal owns identity, staff/student records, official timetable, academic calendar, approvals. LMS and VBL are separate systems reached through documented APIs. | Confirmed; existing VBL integration docs retained |
| AD-A2 | One shared support-ticket service (HelpdeskTicket, routes/support.ts). Departments are queues inside it, not separate systems. | Confirmed in code; routing depth to verify |
| AD-A3 | Finance-based LMS access is a configurable policy (TVC-034), never a universal rule. | Not built |
| AD-A4 | Strict permissions use the existing RolePermission table: explicit deny wins, explicit grant required, absence = deny. Legacy hasPermission() (default-allow) is kept for AI/INSIGHTS call sites until migrated. | Implemented A1 (lib/authz-core.ts, lib/authz.ts) |
| AD-A5 | requireAuth stays synchronous (existing tests depend on it). Account revalidation is a separate global middleware (middleware/session-guard.ts). | Implemented A1 |
| AD-A6 | Root administration will be split into SYSTEM and BUSINESS permission domains with break-glass access (ROOT-026..029). | Planned A2 |
| AD-A7 | New feature namespaces are hyphenated PREFIX-### and collision-checked; REG/ACC/ADM/EXM/TRN/STU/LIB/SEC/QA are occupied, so RGT/ACT/ADS/EXO/TRO/STD/LBR/IAM/QMS are used. | Applied |
| AD-A8 | Money stays Decimal (verified in schema). No floating-point money. | Confirmed |
| AD-A9 | Public upload POST /api/applications/:refNumber/files is a reviewed public route (applicants have no account); compensating controls documented, rate limit pending. | Documented A1 |
