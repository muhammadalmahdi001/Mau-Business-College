# Data Ownership Matrix

Rule: **one authority per data category; everyone else holds references.** No database was merged, reset, or migrated. Owners marked *future* become the main portal when it exists; until then the listed interim authority applies.

| Data category | Authoritative system | Consumers | Read | Write | Sync method | Conflict resolution | Audit |
|---|---|---|---|---|---|---|---|
| Credentials, MFA, sessions | VBL (interim) -> main portal (future) | gateway (login only) | VBL only | VBL only | none (gateway forwards, stores no password) | n/a | VBL audit + gateway `session.issued` / `login.denied` |
| Official student & staff identity, enrolment, programme/unit registration | **Main portal** (future) | VBL, VTL, gateway | role-scoped | portal only | portal events (`student.provisioned`, `unit.reference`, ...) or native connectors (VBL `/integration/v1/*`, VTL `/portal/roster`) | portal wins | gateway audit; each lab's own audit |
| Identity map (`unified_id` <-> VBL id <-> VTL id <-> portal id, reg. no., cohort, programme, status) | **Gateway** | VBL, VTL (via contracts) | admin; self (`/me`) | institution_admin (attributes), platform_admin (overrides) | `PUT /identities`, `POST /provision/vtl` | identifiers immutable (DB triggers); unique registration number per institution -> 409 | `identity.created/updated` in chained audit |
| VBL business data (companies, ledgers, subledgers, payroll, inventory, ...) | **VBL** | none outside VBL | VBL RBAC + tenant isolation | VBL | none | n/a | VBL audit |
| VTL lab workspaces, attempts, lab state | **VTL** | none outside VTL | VTL roles | VTL | none | n/a | VTL hash-chained audit |
| Practice / formative / summative results from a lab | Originating lab | portal, other lab, gateway store | owner learner; staff of the institution | originating lab (`official=false`) | `assessment.result` event or VTL poller | event ids unique; conflicting reuse -> 409 | `event.accepted` + source event kept |
| Competency decision | Originating lab's assessor | portal (final approval), other lab | as above | assessor in originating lab | `assessment.result` (`competency_decision`) | needs active assessor != learner | as above |
| **Official grade / registrar approval** | **Main portal** | labs (read) | learner, staff | portal only (`official=true`) | portal event | labs cannot write official results (403) | as above |
| Evidence content and version history | Originating lab (VBL portfolio, VTL submissions) | referenced by portal/other lab | lab RBAC | lab | none (content never copied) | n/a | lab audit |
| Evidence reference (pointer, version, SHA-256) | Originating lab -> gateway holds the reference | portal, other lab | owner, staff | lab source | `evidence.reference` event | same version + different hash = 409; version gaps refused | `event.accepted` |
| Attendance | Originating system keeps its record; portal is authority for official attendance | others by reference | scoped | source | `attendance.record` | latest event kept; history retained | as above |
| Notifications | Producer system | recipient lab/portal, shell badge | recipient or staff | producer | `notification.created` | same `dedupe_key` per user collapses | as above |
| **Official timetable** | **Main portal** | VBL, VTL (read-only) | institution scope (students see their cohort) | portal only | `timetable.event` | non-portal source -> 403 | as above |
| Competency references / programme, unit, cohort references | Main portal (VBL/VTL may add `competency.reference` for their own codes) | both labs | institution scope | portal (labs: competency only) | reference events | portal wins | as above |
| Integration event log, deliveries, dead letters | Gateway | admins | institution_admin (own institution) / platform_admin | gateway only (append-only) | n/a | DB triggers forbid update/delete | hash-chained audit |
| Integration audit chain | Gateway | platform_admin | platform_admin | gateway only | n/a | tamper -> `verify` fails | n/a |
