# Feature Overlap Matrix

Same name does not mean same purpose. Responsibilities below come from the two feature registries, the VTL catalogue, VBL's wiring matrix and the code paths the integration actually touches; items marked *(registry-level)* were compared by registry title and description, not audited line by line.

| Capability | VBL | VTL | Actual responsibilities | Decision | Mechanism |
|---|---|---|---|---|---|
| Authentication | Real accounts: password policy, lockout, MFA, sessions, API keys (API002, SXSEC001-006) | Development identities (`student1/trainer1/admin1`) plus portal SSO exchange (PTL-101) | VBL is a credential authority; VTL is built to *consume* portal tokens | **Coexist; VBL is credential authority for now** | Gateway unified login (VBL login -> VTL exchange). Neither login removed. In production VTL's dev password is randomised. |
| Student / trainer identity | VBL users per institution | VTL directory fed by roster (AUT-105) | Different stores, different ids | **Map, never merge** | `identities` table with immutable `unified_id`; VTL receives it as its user id. |
| Role model | `platform_admin, institution_admin, trainer, assessor, qa, student, employer_supervisor` | `student, trainer, admin` | VBL is richer than VTL | **Explicit table, default deny** | `integration/authentication/roles.mjs`; no broad equivalence. |
| Competency records | Registry, mapping, status (CE001-CE003...) | Competency coverage, unit mapping pending official unit list (ATT-103, PTL-302) | Both keep own logic | **Preserve both; share a reference contract** | `competency.reference` carries `source_system` + `source_code`. |
| Assessment results | Rubric engine, assessor dashboard, decisions (AS001-AS005) | Trainer review with competent/resubmit decisions (EVL-007), autograder | Different workflows and scales | **Preserve both; exchange by contract** | `assessment.result` with `result_kind` and `official`; labs cannot set `official=true`. VTL decisions are relayed automatically by the poller. |
| Evidence / Portfolio of Evidence | Capture, authenticity, versioning, portfolio, export (CE010-CE013, SEC004) | Registration with hashing, versioned submissions, chain-of-custody (EVL-005, EVL-004, CYB-024) | Two independent evidence stores | **No merged store** | `evidence.reference` (pointer + full SHA-256 + version). Not auto-emitted yet (see Limitations). |
| Notifications | CO004, PA011 | AUT-204 digest builder, AUT-301 delivery | Different producers | **Preserve both** | `notification.created` with `dedupe_key`; duplicates collapse. |
| Attendance | HR012, ATX006 (business-training and HR attendance) | ATT-104 attachment attendance analyser *(registry-level)* | Different domains | **Preserve both** | `attendance.record` by reference only. |
| Timetable | none found | AUT-201/AUT-302 timetable solver | Only VTL generates timetables | **Portal is the authority** | `timetable.event` accepted only from source `portal`; labs consume read-only. |
| Proctoring | none found | AUT-303 live exam proctoring | VTL only | **Preserve; no overlap** | none needed |
| AI services | AI001-AI0xx role-play actors, AI governance, AI rate limiting | AIL labs (prompt-injection screening, ML labs) | VBL uses AI as simulated counter-party; VTL teaches AI | **Different purposes; preserve both** | none needed |
| Audit | SEC002, AS005, VBI041 (DB audit events) | hash-chained `_audit.jsonl` (`/audit/verify`) | Per-system audit | **Preserve both; add a third for integration only** | gateway hash-chained audit covers logins, provisioning, events, failures. |
| Rate limiting | API019, SXSEC013, VBI044 | in-process burst limiter (`VTL_RATE_*`) | Per system | **Preserve both; gateway limits login/API/ingest** | `MAU_*_RATE` |
| Portal connectors | VBI001-VBI050: portal SSO (`/integration/v1/sso`, issuer `kvbdtc-portal`), signed events, outbox, grade sync, roster | PTL-101..108, AUT-104/105/212, EVL-015: SSO exchange, signed routes, outbox, roster | Each already speaks to a future portal | **Do not recreate; remain authoritative for portal<->lab traffic** | Gateway bus is for cross-lab exchange and a neutral contract. See `MAIN_PORTAL_INTEGRATION_READINESS.md`. |
| Webhooks | API017 webhook engine (HMAC `X-VBL-Signature`) | outbox push with circuit breaker (AUT-104, AUT-212) | Different formats | **Preserve both** | Gateway ingests VBL's real format (live-verified); VTL via signed pull. |

Nothing in this table was deleted, renamed or re-implemented.
