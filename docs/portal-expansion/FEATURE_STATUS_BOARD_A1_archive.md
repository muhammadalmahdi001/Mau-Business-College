# MEASUR Portal Expansion — Feature Status Board (Batch A1)

Legend: 🟢 **Built** · 🟡 **Partially built** · 🔴 **Unbuilt**

> **How to read this honestly.** Statuses come from a *static* audit of the repository (schema, routes, pages, docs, targeted code reading). Nothing here was exercised against a running database or deployed services, and the backend could not be compiled in the audit environment (dependencies not installed, no network). 🟢 therefore means "the repository documents and contains a working end-to-end implementation", not "runtime-verified". 🟡 means a domain module exists (model, route or page) but the specific capability was not confirmed. 🔴 means no supporting implementation was found, or the control is demonstrably absent.

> **Rule for A1 and every later batch (A2, A3, …): nothing existing is removed. All work is additive.** Existing feature codes (SP, TP, QA, AI, FN, EX, RG, LB, AD, VBI, LMS-*, KSEC/KDATA/KFX/…) are preserved and never renumbered.

## Summary

| Status | Count | Share |
|---|---|---|
| 🟢 BUILT | 126 | 17% |
| 🟡 PARTIAL | 389 | 53% |
| 🔴 UNBUILT | 219 | 30% |
| **Total new codes** | **734** | |

## Namespaces (all new, collision-checked against existing code, docs and CSVs)

Format `PREFIX-###`. The specification suggested REG, ACC, ADM, EXM, TRN, STU, LIB, QA, SEC, but REG/ACC/ADM/EXM/TRN/STU/LIB/SEC are already used by the LMS (Moodle bridge) code lists and QA by the existing Quality Assurance family, so documented alternatives were chosen:

| Spec suggestion | Used instead | Reason |
|---|---|---|
| REG | **RGT** | REG-001..025 is an LMS code list |
| ACC | **ACT** | ACC-001..025 is an LMS code list |
| ADM | **ADS** | ADM-001..055 is an LMS code list |
| EXM | **EXO** | EXM-001..045 is an LMS code list |
| TRN | **TRO** | TRN-001..045 is an LMS code list; TP is Trainer Portal |
| STU | **STD** | STU-* used for LMS list and student-number formats |
| LIB | **LBR** | LIB-001..035 is an LMS code list |
| QA | **QMS** | QA001..QA040 existing |
| (authn/authz) | **IAM** | SEC-001..040 is an LMS code list |
| (data protection) | **DPR** | new |
| (app security) | **SCR** | new |
| (TVETA/CDACC) | **TVC** | new |
| ROOT, BRD, DIR, HRM, HOD, PCO, CNL, CAR, ATT, ICT, FIN, APP, ALU, EMP, AUD, RIN | unchanged | free |
| shared services | **NTF, TKT, DOC, WFL, RPT** | new |

## Per-workspace overview

| Workspace | Prefix | Primary role | 🟢 | 🟡 | 🔴 | Total |
|---|---|---|---|---|---|---|
| Root System Operations | ROOT | SUPER_ADMIN | 2 | 10 | 18 | 30 |
| Board Governance | BRD | BOARD_MEMBER | 4 | 11 | 6 | 21 |
| Executive (Principal and Deputy Principal) | DIR | PRINCIPAL | 3 | 20 | 5 | 28 |
| Registry | RGT | REGISTRAR | 16 | 12 | 4 | 32 |
| Finance | FIN | FINANCE_OFFICER | 18 | 17 | 2 | 37 |
| Accounting | ACT | ACCOUNTANT | 6 | 9 | 8 | 23 |
| ICT Operations | ICT | ICT_ADMIN | 3 | 20 | 9 | 32 |
| Quality Assurance | QMS | QA_OFFICER | 12 | 15 | 6 | 33 |
| Human Resources | HRM | HR_OFFICER | 3 | 13 | 12 | 28 |
| Admissions | ADS | ADMISSIONS_OFFICER | 5 | 12 | 2 | 19 |
| Examinations | EXO | EXAMINATION_OFFICER | 7 | 14 | 2 | 23 |
| Department Head | HOD | DEPARTMENT_HEAD | 1 | 15 | 1 | 17 |
| Programme Coordination | PCO | PROGRAMME_COORDINATOR | 1 | 8 | 1 | 10 |
| Trainer Administrative Workspace | TRO | TRAINER | 2 | 19 | 1 | 22 |
| Counselling | CNL | COUNSELLOR | 0 | 7 | 6 | 13 |
| Career Services | CAR | CAREER_OFFICER | 0 | 9 | 2 | 11 |
| Industrial Attachment | ATT | ATTACHMENT_OFFICER | 1 | 13 | 2 | 16 |
| Library Administration | LBR | LIBRARIAN | 0 | 9 | 5 | 14 |
| Student Portal Improvements | STD | STUDENT | 14 | 17 | 4 | 35 |
| Applicant Portal | APP | APPLICANT | 1 | 10 | 2 | 13 |
| Alumni Portal | ALU | ALUMNUS | 0 | 7 | 3 | 10 |
| Employer Portal | EMP | EMPLOYER | 0 | 9 | 3 | 12 |
| Internal Audit | AUD | AUDITOR | 5 | 9 | 3 | 17 |
| Regulatory Inspection | RIN | REGULATORY_INSPECTOR | 1 | 7 | 7 | 15 |
| Shared Notification Service | NTF | ALL | 3 | 3 | 4 | 10 |
| Shared Support-Ticket Service | TKT | ALL | 2 | 9 | 5 | 16 |
| Shared Document and Evidence Service | DOC | ALL | 1 | 6 | 6 | 13 |
| Shared Workflow and Approval Service | WFL | ALL | 1 | 5 | 8 | 14 |
| Shared Reporting Service | RPT | ALL | 1 | 11 | 0 | 12 |
| Authorization and Identity Security | IAM | SUPER_ADMIN | 5 | 13 | 21 | 39 |
| Data Protection (ODPC) | DPR | DATA_PROTECTION | 0 | 11 | 42 | 53 |
| Application Security Hardening | SCR | ICT_ADMIN | 6 | 11 | 15 | 32 |
| TVETA and TVET-CDACC Alignment | TVC | QA_OFFICER | 2 | 28 | 4 | 34 |

## Existing registry (preserved, not renumbered)

`docs/feature-audit-400.md`: 390 coded rows — ✅ DONE 381 · 🟡 PARTIAL 9 · ⬜ NOT BUILT 0. See `existing-feature-audit.csv`. Other existing families referenced in code/docs: VBI, LMS-*, QZ, ASG, CNT, GRD, COM, PRG, KFEAT, KSEC, KDATA, KFX, KOBS, KOPS, KPERF, KINT, KUX, KQA, KARC, KDR, KACC, KDB, KAI, KAPI.

## Feature-by-feature board

### Root System Operations — `ROOT-###` (SUPER_ADMIN)  🟢2 🟡10 🔴18

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔴 | ROOT-001 | Institution and tenant configuration | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ROOT-002 | Account provisioning and controlled administrator onboarding | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ROOT-003 | Role and permission administration | /role-permissions route + AdminRolePermissions page, but permissions are restrictions-only overlays |
| 🟡 | ROOT-004 | Authentication policy configuration | schema:PolicyDocument; backend:policy; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ROOT-005 | Security posture monitoring | No existing implementation located by static probe |
| 🔴 | ROOT-006 | Privileged-account review | No existing implementation located by static probe |
| 🟢 | ROOT-007 | API keys and integration credentials management | Verified built (code audit 2026-10-15): ApiKey model + GET/POST /security/api-keys, PATCH /security/api-keys/:id/revoke (revokedAt, lastUsedAt); AdminSecurity.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | ROOT-008 | System configuration history | No existing implementation located by static probe |
| 🟡 | ROOT-009 | Audit-event search | schema:Event; backend:community; frontend:AlumniDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ROOT-010 | Service health and incident overview | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ROOT-011 | Background-job monitoring | schema:ScheduledJobRun; backend:job-runner; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ROOT-012 | Database and backup status reporting | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟢 | ROOT-013 | Integration health | Verified built (code audit 2026-10-15): GET /integrations/status wired into AdminIntegrations.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | ROOT-014 | Deployment and configuration checks | No existing implementation located by static probe |
| 🔴 | ROOT-015 | Data-protection control monitoring | No existing implementation located by static probe |
| 🟡 | ROOT-016 | Permission-conflict detection | schema:RolePermission; backend:role-permissions; frontend:AdminRolePermissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ROOT-017 | Security exception management | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ROOT-018 | Emergency access (break-glass) workflow | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ROOT-019 | Change approval and rollback coordination | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ROOT-020 | Privileged-action notifications | schema:Notification; backend:notify; frontend:NotificationCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ROOT-021 | Configuration drift detection | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ROOT-022 | Data-export authorization monitoring | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ROOT-023 | Operational risk register | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ROOT-024 | Disaster recovery status | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ROOT-025 | Security and compliance reporting | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ROOT-026 | Separation of system administration from business-record access | No existing implementation located by static probe |
| 🔴 | ROOT-027 | Time-limited reason-coded break-glass access with second authorizer | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ROOT-028 | Audit-log tamper protection (no silent erasure) | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ROOT-029 | Self-approval prevention for privileged requests | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ROOT-030 | Bypass prevention for financial and academic approval chains | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Board Governance — `BRD-###` (BOARD_MEMBER)  🟢4 🟡11 🔴6

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | BRD-001 | Board agenda and meeting calendar | schema:AcademicCalendarEvent; backend:academic-calendar; frontend:AdminAcademicCalendar — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | BRD-002 | Board packs and approved documents | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | BRD-003 | Strategic-plan objectives | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | BRD-004 | Institutional performance indicators | schema:SavedReport; backend:kpis; frontend:AdminInstitutionalAnalytics — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | BRD-005 | Budget approval requests | Verified built (code audit 2026-10-15): Budget model + POST /budgets, PATCH /budgets/:id/submit and /decide (submitter cannot approve own budget); AdminBudgets.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | BRD-006 | Risk register summaries | Verified built (code audit 2026-10-15): RiskRegisterEntry (likelihood/impact/mitigation/owner/status) + GET/POST/PATCH /compliance/risks; AdminQaGovernance.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | BRD-007 | Internal audit summaries | Verified built (code audit 2026-10-15): InternalAudit + AuditFinding, GET/POST /compliance/audits and findings; AdminInternalAudits.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | BRD-008 | Quality-assurance summaries | schema:QualityStandard; backend:compliance; frontend:AdminCompliance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | BRD-009 | Accreditation status | schema:InstitutionalAccreditation; backend:programme-accreditation; frontend:AdminProgrammeAccreditation — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | BRD-010 | Regulatory compliance overview | schema:QualityStandard; backend:compliance; frontend:AdminCompliance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | BRD-011 | Approved institutional reports | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | BRD-012 | Conflict-of-interest declarations | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟢 | BRD-013 | Board decisions and resolutions | Verified built (code audit 2026-10-15): Meeting/agenda model + /governance/meetings, minutes, examination-board and academic-board ratification; AdminGovernance.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | BRD-014 | Decision implementation tracking | schema:ExecutiveDecision; backend:decisions; frontend:AdminDecisionCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | BRD-015 | Committee membership and responsibilities | schema:Meeting; backend:governance; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | BRD-016 | Policy review schedules | schema:PolicyDocument; backend:policy; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | BRD-017 | Governance action items | No existing implementation located by static probe |
| 🟡 | BRD-018 | Meeting attendance and minutes | schema:AttendanceRecord; backend:attendance; frontend:TrainerAttendance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | BRD-019 | Restricted executive reports | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | BRD-020 | Board-document access history | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | BRD-021 | Aggregate-only data boundary (no student-level or transaction-level access) | No existing implementation located by static probe |

### Executive (Principal and Deputy Principal) — `DIR-###` (PRINCIPAL)  🟢3 🟡20 🔴5

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | DIR-001 | Institutional performance dashboard | schema:Meeting; backend:governance; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-002 | Admissions and enrolment trends | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-003 | Programme delivery overview | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | DIR-004 | Student progression and retention | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | DIR-005 | Staffing and trainer workload | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-006 | Financial performance summaries | schema:SavedReport; backend:kpis; frontend:AdminInstitutionalAnalytics — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-007 | Budget utilization | schema:Budget; backend:budget; frontend:AdminBudgets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | DIR-008 | Procurement approvals | Verified built (code audit 2026-10-15): PurchaseOrder status workflow PATCH /procurement/purchase-orders/:id/status with amount-limit approval (canApproveAmount); AdminProcurement.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | DIR-009 | Academic performance | schema:SavedReport; backend:kpis; frontend:AdminInstitutionalAnalytics — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-010 | Quality-assurance findings | schema:InternalAudit; backend:internal-audit; frontend:AdminInternalAudits — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-011 | Accreditation readiness | schema:InstitutionalAccreditation; backend:programme-accreditation; frontend:AdminProgrammeAccreditation — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-012 | Student support and complaint trends | schema:HelpdeskTicket; backend:support; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-013 | Attendance and engagement | schema:AttendanceRecord; backend:attendance; frontend:TrainerAttendance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-014 | Industrial attachment outcomes | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-015 | Risks and incidents | schema:ExamIncident; backend:exam-security; frontend:AdminExamSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-016 | Regulatory reporting deadlines | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-017 | Staff performance and development | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-018 | Policy approval workflows | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | DIR-019 | Institutional action plans | No existing implementation located by static probe |
| 🟢 | DIR-020 | Management review | Verified built (code audit 2026-10-15): ManagementReview model + GET/POST /compliance/management-reviews; AdminQaGovernance.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | DIR-021 | Executive decisions | existing AD040 (Executive decision centre) marked DONE in docs/feature-audit-400.md |
| 🟡 | DIR-022 | Delegated approvals | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-023 | Service availability | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DIR-024 | Institutional performance against targets | schema:SavedReport; backend:kpis; frontend:AdminInstitutionalAnalytics — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | DIR-025 | Delegation limits configuration | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DIR-026 | Approval thresholds configuration | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DIR-027 | Principal-versus-deputy permission differentiation | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | DIR-028 | Executive separation-of-duties enforcement | schema:ExecutiveDecision; backend:decisions; frontend:AdminDecisionCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Registry — `RGT-###` (REGISTRAR)  🟢16 🟡12 🔴4

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟢 | RGT-001 | Applicant-to-student record conversion | Verified built (code audit 2026-10-15): POST/PATCH /applications/:id/decision creates the Student record and student number on admission; AdminAdmissions.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | RGT-002 | Admission and registration records | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RGT-003 | Student identity and registration numbers | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RGT-004 | Academic programme and cohort assignment | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | RGT-005 | Course and unit registration | Verified built (code audit 2026-10-15): POST /registry/course-registration and /registry/programme-registration; AdminRegistry.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | RGT-006 | Registration validation | existing SP013 (Registration validation) marked DONE in docs/feature-audit-400.md |
| 🟡 | RGT-007 | Student status changes | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | RGT-008 | Deferrals and resumptions | No existing implementation located by static probe |
| 🟢 | RGT-009 | Transfers and credit-transfer decisions | Verified built (code audit 2026-10-15): CreditTransferRequest + credit-transfer routes; AdminCreditTransfer.tsx and StudentCreditTransfer.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | RGT-010 | Academic progression | Verified built (code audit 2026-10-15): GET /registry/academic-standing/:studentId, GET/POST /registry/progression-rules/:programmeId; AdminRegistry.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | RGT-011 | Student record corrections | schema:AcademicRecordChange; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | RGT-012 | Record-change approvals | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟢 | RGT-013 | Transcript requests and controlled issuance | Verified built (code audit 2026-10-15): POST /credentials/transcripts/:studentId, history, revoke; blocked by FinancialHold; AdminQualificationRegister.tsx + AdminRegistry.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | RGT-014 | Official letters | Verified built (code audit 2026-10-15): GeneratedLetter + POST /credentials/letters/:studentId and /mine; AdminRegistry.tsx, StudentLetters.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | RGT-015 | Graduation eligibility | Verified built (code audit 2026-10-15): GET /graduation/audit/:studentId eligibility audit; AdminGraduation.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | RGT-016 | Graduation clearance coordination | Verified built (code audit 2026-10-15): POST /graduation/:studentId/issue-clearance, clearance-history, list by programme; AdminGraduation.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | RGT-017 | Academic calendars and examination schedules | Verified built (code audit 2026-10-15): GET /exams/calendar + AcademicCalendarEvent; AdminAcademicCalendar.tsx, AdminExams.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | RGT-018 | Official timetable administration | Verified built (code audit 2026-10-15): TimetableEntry + /timetable-admin routes; AdminTimetableManagement.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | RGT-019 | Results approval workflows | Verified built (code audit 2026-10-15): ResultsApprovalChain: submit, advance, course finalize; AdminResultsApproval.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | RGT-020 | Academic-board records | existing RG030 (Academic board) marked DONE in docs/feature-audit-400.md |
| 🟢 | RGT-021 | Award and qualification registers | Verified built (code audit 2026-10-15): GET /registry/qualification-register, awarding-bodies; AdminQualificationRegister.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | RGT-022 | Appeals and remarking records | Verified built (code audit 2026-10-15): Appeal model + POST /appeals, GET /appeals, PATCH /appeals/:id/decision; AdminAppeals.tsx, StudentAppeals.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | RGT-023 | Student document verification | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RGT-024 | Data-quality checks | schema:QualityStandard; backend:compliance; frontend:AdminCompliance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | RGT-025 | Records retention | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟢 | RGT-026 | Student-record access history | Verified built (code audit 2026-10-15): auditStudentAccess middleware (lib/access-log.ts, mounted on /api) writes student-record access to AuditLog; AdminAuditLog.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | RGT-027 | Regulatory returns and evidence | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RGT-028 | Secure record exports | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RGT-029 | Duplicate identity detection with human review | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | RGT-030 | Historical student-record reconciliation | No existing implementation located by static probe |
| 🟡 | RGT-031 | Versioned reason-coded academic record changes | schema:AcademicRecordChange; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RGT-032 | Published-grade and issued-qualification immutability | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Finance — `FIN-###` (FINANCE_OFFICER)  🟢18 🟡17 🔴2

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | FIN-001 | Fee structures and versioning | schema:FeeStructureItem; backend:fee-structure; frontend:AdminFeeStructure — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | FIN-002 | Student invoices | existing FN003 (Student invoices) marked DONE in docs/feature-audit-400.md |
| 🟡 | FIN-003 | Invoice adjustments and credit notes | schema:Invoice; backend:/finance; frontend:AdminFinance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | FIN-004 | Receivables | Verified built (code audit 2026-10-15): GET /finance/accounts-receivable aging buckets; AdminReceivablePayable.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | FIN-005 | Payment allocations | schema:Invoice; backend:/finance; frontend:AdminFinance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | FIN-006 | M-Pesa reconciliation | schema:PendingMpesaPush; backend:mpesa; frontend:AdminFinance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | FIN-007 | Card-payment reconciliation | schema:PendingCardCheckout; backend:card-gateway; frontend:StudentFees — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | FIN-008 | Receipts and receipt verification | schema:Receipt; backend:receipt; frontend:StudentReceipts — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | FIN-009 | Refund requests and approvals | Verified built (code audit 2026-10-15): RefundRequest + POST /finance/refunds, GET /refunds/pending, PATCH /refunds/:id/decide (requester cannot approve own); AdminFinance.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | FIN-010 | Installment plans | existing FN014 (Installment plans) marked DONE in docs/feature-audit-400.md |
| 🟡 | FIN-011 | Scholarships and bursaries | schema:Scholarship; backend:scholarship; frontend:AdminFinance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | FIN-012 | Sponsored-student accounts | schema:Scholarship; backend:scholarship; frontend:AdminFinance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | FIN-013 | Financial holds and authorized releases | Verified built (code audit 2026-10-15): FinancialHold + POST /finance/holds, PATCH /holds/:id/release; enforced in credentials issuance; AdminFinance.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | FIN-014 | Budget planning | Verified built (code audit 2026-10-15): Budget model + POST /budgets; AdminBudgets.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | FIN-015 | Budget approval workflows | Verified built (code audit 2026-10-15): PATCH /budgets/:id/submit and /decide with separation of duties; AdminBudgets.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | FIN-016 | Expenditure commitments | schema:PurchaseOrder; backend:procurement; frontend:AdminProcurement — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | FIN-017 | Procurement and purchase orders | Verified built (code audit 2026-10-15): PurchaseOrder + /procurement/purchase-orders create/status; AdminProcurement.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | FIN-018 | Supplier records | Verified built (code audit 2026-10-15): Supplier model + GET/POST /procurement/suppliers; AdminProcurement.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | FIN-019 | Accounts payable and receivable | Verified built (code audit 2026-10-15): Accounts receivable (/finance/accounts-receivable) and payable views; AdminReceivablePayable.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | FIN-020 | Cash-flow forecasts | Verified built (code audit 2026-10-15): GET /procurement/cashflow-forecast; AdminFinancialPlanning.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | FIN-021 | Financial period management | schema:Budget; backend:financial-planning; frontend:AdminFinancialPlanning — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | FIN-022 | General ledger | existing FN023 (General ledger) marked DONE in docs/feature-audit-400.md |
| 🟢 | FIN-023 | Chart of accounts | existing FN024 (Chart of accounts) marked DONE in docs/feature-audit-400.md |
| 🟢 | FIN-024 | Double-entry journal posting | Verified built (code audit 2026-10-15): lib/ledger.ts postJournalEntryLines rejects unbalanced entries; JournalEntry/JournalLine; POST /ledger/entries; AdminLedger.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | FIN-025 | Bank and payment-gateway reconciliation | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟢 | FIN-026 | Trial balance | Verified built (code audit 2026-10-15): GET /ledger/trial-balance computed from posted lines; AdminLedger.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | FIN-027 | Income and expenditure reports | schema:PurchaseOrder; backend:procurement; frontend:AdminProcurement — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | FIN-028 | Financial statements | schema:Budget; backend:financial-planning; frontend:AdminFinancialPlanning — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | FIN-029 | Outstanding-balance analysis | Verified built (code audit 2026-10-15): Receivables aging report (current/0-30/31-60/61-90/90+) at /finance/accounts-receivable. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | FIN-030 | Fee-policy administration | schema:FeeStructureItem; backend:fee-structure; frontend:AdminFeeStructure — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | FIN-031 | Financial audit trails | Verified built (code audit 2026-10-15): Finance writes AuditLog; GET /ledger/audit-trail filterable; AdminLedger.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | FIN-032 | Reversal workflows | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | FIN-033 | Segregation-of-duties checks | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | FIN-034 | Period-close procedures | schema:PolicyDocument; backend:policy; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | FIN-035 | Financial export controls | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | FIN-036 | Integer-minor-unit or decimal money representation | Verified built (code audit 2026-10-15): All money columns are Prisma Decimal(10,2)/(12,2) in schema.prisma, not Float. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | FIN-037 | Authenticated idempotent payment callbacks reconciled to provider evidence | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Accounting — `ACT-###` (ACCOUNTANT)  🟢6 🟡9 🔴8

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔴 | ACT-001 | Chart-of-account maintenance subject to authorization | No existing implementation located by static probe |
| 🟡 | ACT-002 | Journal preparation | schema:JournalEntry; backend:ledger; frontend:AdminLedger — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ACT-003 | Journal approval and posting | schema:JournalEntry; backend:ledger; frontend:AdminLedger — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | ACT-004 | Double-entry validation | Verified built (code audit 2026-10-15): postJournalEntryLines enforces debits == credits. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | ACT-005 | General-ledger inquiry | Verified built (code audit 2026-10-15): GET /ledger/entries general-ledger inquiry; AdminLedger.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | ACT-006 | Trial balance | Verified built (code audit 2026-10-15): GET /ledger/trial-balance; AdminLedger.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | ACT-007 | Bank reconciliation | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ACT-008 | Payment-gateway settlement reconciliation | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ACT-009 | Receipt and refund verification | schema:Receipt; backend:receipt; frontend:StudentReceipts — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | ACT-010 | Accounts payable | existing FN022 (Accounts payable) marked DONE in docs/feature-audit-400.md |
| 🟢 | ACT-011 | Accounts receivable | existing FN021 (Accounts receivable) marked DONE in docs/feature-audit-400.md |
| 🟡 | ACT-012 | Supplier statement reconciliation | schema:PurchaseOrder; backend:procurement; frontend:AdminProcurement — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ACT-013 | Expense categorization | No existing implementation located by static probe |
| 🔴 | ACT-014 | Accruals and adjustments | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ACT-015 | Financial period close | schema:Budget; backend:financial-planning; frontend:AdminFinancialPlanning — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ACT-016 | Suspense-account monitoring | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ACT-017 | Unreconciled transaction queues | No existing implementation located by static probe |
| 🟡 | ACT-018 | Duplicate transaction detection | schema:Application; backend:duplicate; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ACT-019 | Audit evidence preparation | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ACT-020 | Financial statement preparation | schema:Budget; backend:financial-planning; frontend:AdminFinancialPlanning — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ACT-021 | Financial export controls | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | ACT-022 | Posting and reversal history | Verified built (code audit 2026-10-15): GET /ledger/entries and /ledger/audit-trail, reversal journals from payment reversals/refunds. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | ACT-023 | Maker-checker-reconciler segregation enforcement | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |

### ICT Operations — `ICT-###` (ICT_ADMIN)  🟢3 🟡20 🔴9

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | ICT-001 | Application and API health | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ICT-002 | Database connectivity and health | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ICT-003 | Background-job status | schema:ScheduledJobRun; backend:job-runner; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | ICT-004 | Integration health | Verified built (code audit 2026-10-15): GET /integrations/status wired into AdminIntegrations.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | ICT-005 | Service error rates | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ICT-006 | Performance and availability | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | ICT-007 | Failed authentication patterns | Verified built (code audit 2026-10-15): FailedLoginAttempt model + login-throttle + GET /security/failed-logins shown in AdminSecurity.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | ICT-008 | Suspicious access events | schema:Event; backend:community; frontend:AlumniDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ICT-009 | Account lockouts | schema:FailedLoginAttempt; backend:login-throttle; frontend:AdminSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ICT-010 | Vulnerability and dependency reports | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ICT-011 | Configuration validation | No existing implementation located by static probe |
| 🟡 | ICT-012 | TLS and domain configuration status | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ICT-013 | Backup job results | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ICT-014 | Restore-test results | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ICT-015 | Disaster-recovery readiness | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ICT-016 | Incident response | schema:ExamIncident; backend:exam-security; frontend:AdminExamSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ICT-017 | Security patch tracking | No existing implementation located by static probe |
| 🟡 | ICT-018 | User provisioning support | schema:HelpdeskTicket; backend:support; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ICT-019 | Session and token management | schema:PasswordResetToken; backend:password-policy; frontend:ChangePassword — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | ICT-020 | API-key lifecycle | Verified built (code audit 2026-10-15): API-key create/list/revoke with lastUsedAt tracking (routes/security.ts) + AdminSecurity.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | ICT-021 | Secrets rotation reminders | schema:IdempotencyRecord; backend:ssrf-guard; frontend:AdminSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ICT-022 | Integration credential rotation | schema:IntegrationEvent; backend:integration; frontend:AdminIntegrations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ICT-023 | Rate-limit monitoring | schema:IdempotencyRecord; backend:ssrf-guard; frontend:AdminSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ICT-024 | File-upload security | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ICT-025 | Storage capacity | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ICT-026 | Logging and alerting | No existing implementation located by static probe |
| 🟡 | ICT-027 | Database migration status | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ICT-028 | Deployment change history | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | ICT-029 | Access-review evidence | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ICT-030 | Technical service tickets | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ICT-031 | Disaster-recovery runbooks | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ICT-032 | Secret and hash redaction from dashboards | schema:Meeting; backend:governance; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Quality Assurance — `QMS-###` (QA_OFFICER)  🟢12 🟡15 🔴6

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | QMS-001 | Quality-management system | schema:QualityStandard; backend:compliance; frontend:AdminCompliance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | QMS-002 | Quality objectives | schema:QualityStandard; backend:compliance; frontend:AdminCompliance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | QMS-003 | Institutional self-assessment | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | QMS-004 | Programme approval and review | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | QMS-005 | Curriculum and competency coverage | No existing implementation located by static probe |
| 🟡 | QMS-006 | Trainer qualifications and evidence | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | QMS-007 | Training delivery reviews | No existing implementation located by static probe |
| 🟢 | QMS-008 | Student feedback | existing QA032 (Student feedback) marked DONE in docs/feature-audit-400.md |
| 🟢 | QMS-009 | Trainer evaluation | existing QA033 (Trainer evaluation) marked DONE in docs/feature-audit-400.md |
| 🟡 | QMS-010 | Assessment quality reviews | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | QMS-011 | Internal moderation | Verified built (code audit 2026-10-15): Internal moderation: GET /exams/moderation/flagged/:assessmentId, POST /exams/moderation/:submissionId/resolve; AdminExams.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | QMS-012 | External moderation coordination | Verified built (code audit 2026-10-15): External moderation: POST /exams/external-moderation, PATCH /:id/outcome, GET by assessment; AdminExams.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | QMS-013 | Results-quality checks | schema:ResultsApprovalChain; backend:results-approval; frontend:AdminResultsApproval — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | QMS-014 | Complaints and appeals trends | schema:Appeal; backend:appeals; frontend:AdminAppeals — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | QMS-015 | Internal audit planning | Verified built (code audit 2026-10-15): InternalAudit planning (scope, auditor, scheduledAt, status) via /compliance/audits; AdminInternalAudits.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | QMS-016 | Audit findings | existing QA029 (Audit findings) marked DONE in docs/feature-audit-400.md |
| 🟢 | QMS-017 | Corrective and preventive actions | Verified built (code audit 2026-10-15): CorrectiveAction model + /compliance/corrective-actions GET/POST/PATCH; AdminCorrectiveActions.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | QMS-018 | Root-cause analysis | No existing implementation located by static probe |
| 🟡 | QMS-019 | Evidence management | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | QMS-020 | Policy and procedure review | schema:PolicyDocument; backend:policy; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | QMS-021 | Accreditation requirements | Verified built (code audit 2026-10-15): InstitutionalAccreditation + /compliance/institutional-accreditation GET/POST/PATCH; AdminQaGovernance.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | QMS-022 | Inspection preparation | existing QA039 (Inspection preparation) marked DONE in docs/feature-audit-400.md |
| 🟢 | QMS-023 | Management reviews | Verified built (code audit 2026-10-15): ManagementReview model + GET/POST /compliance/management-reviews; AdminQaGovernance.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | QMS-024 | Risk registers | existing QA037 (Risk register) marked DONE in docs/feature-audit-400.md |
| 🔴 | QMS-025 | Improvement plans | No existing implementation located by static probe |
| 🔴 | QMS-026 | Continuous improvement tracking | No existing implementation located by static probe |
| 🟡 | QMS-027 | Equality, accessibility and inclusion monitoring | schema:QualityStandard; backend:compliance; frontend:AdminCompliance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | QMS-028 | Regulatory reporting | existing QA038 (Regulatory reporting) marked DONE in docs/feature-audit-400.md |
| 🟡 | QMS-029 | Audit closure verification | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | QMS-030 | Evidence retention | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | QMS-031 | Quality dashboards | schema:QualityStandard; backend:compliance; frontend:AdminCompliance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | QMS-032 | Versioned quality documents | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | QMS-033 | Evidence record with owner, date, source, version, approval status and classification | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Human Resources — `HRM-###` (HR_OFFICER)  🟢3 🟡13 🔴12

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔴 | HRM-001 | Staff recruitment | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | HRM-002 | Applicant tracking | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | HRM-003 | Staff onboarding | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | HRM-004 | Personnel records | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | HRM-005 | Employment contracts | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | HRM-006 | Staff identifiers | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HRM-007 | Trainer qualification records | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HRM-008 | Trainer licensing evidence | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | HRM-009 | Credential expiry alerts | No existing implementation located by static probe |
| 🟡 | HRM-010 | Staff assignments | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HRM-011 | Department assignments | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HRM-012 | Workload allocation | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | HRM-013 | Leave requests and approvals | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | HRM-014 | Staff attendance | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | HRM-015 | Performance reviews | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟢 | HRM-016 | Professional development | Verified built (code audit 2026-10-15): CpdActivity + GET/POST /cpd/mine; TrainerCpd.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | HRM-017 | CPD tracking | Verified built (code audit 2026-10-15): CpdActivity tracking via /cpd/mine; TrainerCpd.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | HRM-018 | Training records | Verified built (code audit 2026-10-15): CpdActivity training records via /cpd/mine; TrainerCpd.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | HRM-019 | Contract renewals | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | HRM-020 | Staff offboarding | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | HRM-021 | Account deactivation coordination | No existing implementation located by static probe |
| 🔴 | HRM-022 | Asset-return workflows | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | HRM-023 | Confidential personnel document access | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HRM-024 | HR reporting | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HRM-025 | Personnel-record correction requests | schema:AcademicRecordChange; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | HRM-026 | Retention and disposal workflows | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | HRM-027 | Staff grievance routing | schema:Complaint; backend:complaints; frontend:AdminComplaints — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HRM-028 | Data minimisation for personnel records | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Admissions — `ADS-###` (ADMISSIONS_OFFICER)  🟢5 🟡12 🔴2

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟢 | ADS-001 | Application intake | Verified built (code audit 2026-10-15): POST /applications intake with documents/files; AdminAdmissions.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | ADS-002 | Application validation | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ADS-003 | Required-document checklists | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | ADS-004 | Document verification | Verified built (code audit 2026-10-15): PATCH /applications/:id/documents/:docId/verify; AdminAdmissions.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | ADS-005 | Eligibility checks | No existing implementation located by static probe |
| 🔴 | ADS-006 | Missing-information requests | No existing implementation located by static probe |
| 🟢 | ADS-007 | Application review | Verified built (code audit 2026-10-15): GET /applications review queue + PATCH /:id/decision; AdminAdmissions.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | ADS-008 | Decision recording | Verified built (code audit 2026-10-15): PATCH /applications/:id/decision records the decision; AdminAdmissions.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | ADS-009 | Admission offer generation | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ADS-010 | Offer acceptance | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ADS-011 | Applicant communication | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | ADS-012 | Applicant-to-student conversion | Verified built (code audit 2026-10-15): Admission creates Student + studentNumber and guards duplicate email/phone accounts (applications.ts). Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | ADS-013 | Duplicate-application detection | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ADS-014 | Admission statistics | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ADS-015 | Programme-capacity monitoring | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ADS-016 | Enrolment reconciliation | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ADS-017 | Application audit trails | schema:AuditLog; backend:auditLog; frontend:AdminAuditLog — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ADS-018 | Controlled import and export | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ADS-019 | Admission-decision appeals routing | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Examinations — `EXO-###` (EXAMINATION_OFFICER)  🟢7 🟡14 🔴2

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟢 | EXO-001 | Assessment calendar coordination | Verified built (code audit 2026-10-15): GET /exams/calendar; AdminExams.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | EXO-002 | Assessment registration | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EXO-003 | Examination-entry eligibility | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EXO-004 | Candidate lists | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EXO-005 | Examination schedules | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EXO-006 | Examination-room or venue allocation | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EXO-007 | Approved accommodation records | schema:ExamAccommodation; backend:exam-accommodations; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EXO-008 | Assessment-material custody records | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EXO-009 | Assessor and verifier assignments | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | EXO-010 | Assessment incident reporting | Verified built (code audit 2026-10-15): POST/GET /exams/incidents + exam-security routes; AdminExamSecurity.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | EXO-011 | Malpractice case routing | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | EXO-012 | Results import and validation | schema:ResultsApprovalChain; backend:results-approval; frontend:AdminResultsApproval — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EXO-013 | Missing-results monitoring | schema:ResultsApprovalChain; backend:results-approval; frontend:AdminResultsApproval — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | EXO-014 | Results moderation | Verified built (code audit 2026-10-15): Moderation queue + resolve (/exams/moderation) and external moderation (/exams/external-moderation); AdminExams.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | EXO-015 | Results-board preparation | schema:ResultsApprovalChain; backend:results-approval; frontend:AdminResultsApproval — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | EXO-016 | Results approval workflows | Verified built (code audit 2026-10-15): Results approval chain advance + assessments submit-for-approval/approve-results; AdminResultsApproval.tsx, AdminExams.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | EXO-017 | Remarking and appeal coordination | Verified built (code audit 2026-10-15): Appeals pipeline (/appeals) plus results amendments (/exams/amendments); AdminAppeals.tsx, AdminExams.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | EXO-018 | Results amendment requests | Verified built (code audit 2026-10-15): POST /exams/amendments, GET /amendments/pending, PATCH /amendments/:id/decide (distinct approver); AdminExams.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | EXO-019 | Results publication authorization | Verified built (code audit 2026-10-15): PATCH /exams/assessments/:id/approve-results and publish; AdminExams.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | EXO-020 | Official record reconciliation | No existing implementation located by static probe |
| 🟡 | EXO-021 | CDACC reporting preparation | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EXO-022 | Examination audit trails | schema:AuditLog; backend:auditLog; frontend:AdminAuditLog — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EXO-023 | Assessment-body authority boundary notice | schema:Notification; backend:notify; frontend:NotificationCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Department Head — `HOD-###` (DEPARTMENT_HEAD)  🟢1 🟡15 🔴1

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | HOD-001 | Department dashboard | schema:Meeting; backend:governance; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-002 | Staff workload | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-003 | Trainer assignment | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-004 | Programme delivery monitoring | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-005 | Unit coverage | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | HOD-006 | Competency coverage | No existing implementation located by static probe |
| 🟡 | HOD-007 | Timetable conflict reporting | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-008 | Attendance summaries | schema:AttendanceRecord; backend:attendance; frontend:TrainerAttendance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | HOD-009 | At-risk student referrals | existing TP023 (At-risk students) marked DONE in docs/feature-audit-400.md |
| 🟡 | HOD-010 | Assessment completion | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-011 | Results moderation | schema:ResultsApprovalChain; backend:results-approval; frontend:AdminResultsApproval — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-012 | Programme resource requests | schema:LibraryResource; backend:library; frontend:AdminLibrary — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-013 | Staff development needs | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-014 | Quality findings | schema:InternalAudit; backend:internal-audit; frontend:AdminInternalAudits — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-015 | Corrective-action follow-up | schema:CorrectiveAction; backend:corrective; frontend:AdminCorrectiveActions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-016 | Authorized departmental exports | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | HOD-017 | Department, programme, cohort and assigned-staff scope enforcement | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Programme Coordination — `PCO-###` (PROGRAMME_COORDINATOR)  🟢1 🟡8 🔴1

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | PCO-001 | Programme dashboard | schema:Meeting; backend:governance; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | PCO-002 | Programme reviews | existing QA035 (Programme review) marked DONE in docs/feature-audit-400.md |
| 🔴 | PCO-003 | Curriculum review coordination | No existing implementation located by static probe |
| 🟡 | PCO-004 | Industrial attachment coordination | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | PCO-005 | Programme outcome reporting | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | PCO-006 | Programme-level timetable conflict reporting | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | PCO-007 | Programme-level unit and competency coverage | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | PCO-008 | Programme-level attendance summaries | schema:AttendanceRecord; backend:attendance; frontend:TrainerAttendance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | PCO-009 | Programme-level at-risk referrals | schema:RiskRegisterEntry; backend:risk; frontend:AdminQaGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | PCO-010 | Programme-level assessment completion | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Trainer Administrative Workspace — `TRO-###` (TRAINER)  🟢2 🟡19 🔴1

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | TRO-001 | Assigned-unit overview | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-002 | Assigned-student roster | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-003 | Official timetable | schema:TimetableEntry; backend:timetable; frontend:AdminTimetableManagement — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-004 | Attendance records or approved attendance summaries | schema:AttendanceRecord; backend:attendance; frontend:TrainerAttendance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-005 | Student progression summaries | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-006 | Competency-evidence review | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-007 | Grade-submission status | schema:ResultsApprovalChain; backend:results-approval; frontend:AdminResultsApproval — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-008 | Results approval status | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-009 | Workload overview | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | TRO-010 | Student intervention referrals | No existing implementation located by static probe |
| 🟡 | TRO-011 | Student-support referrals | schema:HelpdeskTicket; backend:support; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-012 | Programme announcements | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | TRO-013 | Professional-development records | Verified built (code audit 2026-10-15): CpdActivity + /cpd/mine; TrainerCpd.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | TRO-014 | CPD tracking | Verified built (code audit 2026-10-15): CpdActivity tracking via /cpd/mine; TrainerCpd.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | TRO-015 | Trainer qualification status | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-016 | Staff notices | schema:Notification; backend:notify; frontend:NotificationCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-017 | Internal quality-review tasks | schema:QualityStandard; backend:compliance; frontend:AdminCompliance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-018 | Department communications | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-019 | Industrial attachment coordination where authorized | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-020 | Academic record correction requests | schema:AcademicRecordChange; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-021 | Secure student-record access history | schema:AuditLog; backend:auditLog; frontend:AdminAuditLog — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TRO-022 | LMS hand-off link via integration contract | schema:IntegrationEvent; backend:integration; frontend:AdminIntegrations — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Counselling — `CNL-###` (COUNSELLOR)  🟢0 🟡7 🔴6

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | CNL-001 | Assigned support cases | schema:HelpdeskTicket; backend:support; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | CNL-002 | Confidential case notes | schema:CounsellingRequest; backend:wellbeing; frontend:StudentWellbeing — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | CNL-003 | Appointment scheduling | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | CNL-004 | Referral management | No existing implementation located by static probe |
| 🔴 | CNL-005 | Follow-up reminders | No existing implementation located by static probe |
| 🟡 | CNL-006 | Student support plans | schema:HelpdeskTicket; backend:support; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | CNL-007 | Escalation workflows | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | CNL-008 | Case closure | No existing implementation located by static probe |
| 🟡 | CNL-009 | Restricted case statistics | schema:SavedReport; backend:kpis; frontend:AdminInstitutionalAnalytics — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | CNL-010 | Authorized wellbeing-service reporting | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | CNL-011 | Access history | schema:AuditLog; backend:auditLog; frontend:AdminAuditLog — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | CNL-012 | Retention and closure workflows | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | CNL-013 | Case-level access control | No existing implementation located by static probe |

### Career Services — `CAR-###` (CAREER_OFFICER)  🟢0 🟡9 🔴2

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | CAR-001 | Career guidance referrals | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | CAR-002 | Career appointments | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | CAR-003 | Employer relationships | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | CAR-004 | Career-event administration | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | CAR-005 | Graduate-outcome surveys | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | CAR-006 | Internship and employment opportunities | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | CAR-007 | Employability support | schema:HelpdeskTicket; backend:support; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | CAR-008 | CV and interview-service referrals | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | CAR-009 | Placement outcomes | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | CAR-010 | Career-programme evaluations | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | CAR-011 | Authorized employment statistics | schema:SavedReport; backend:kpis; frontend:AdminInstitutionalAnalytics — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Industrial Attachment — `ATT-###` (ATTACHMENT_OFFICER)  🟢1 🟡13 🔴2

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | ATT-001 | Industrial attachment opportunities | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ATT-002 | Placement approvals | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ATT-003 | Employer verification | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ATT-004 | Placement allocation | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ATT-005 | Attachment agreements | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ATT-006 | Student placement records | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | ATT-007 | Supervisor assignments | existing LB025 (Supervisor assignment) marked DONE in docs/feature-audit-400.md |
| 🟡 | ATT-008 | Logbook review status | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ATT-009 | Progress monitoring | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ATT-010 | Employer feedback | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ATT-011 | Workplace visit records | No existing implementation located by static probe |
| 🟡 | ATT-012 | Incident escalation | schema:ExamIncident; backend:exam-security; frontend:AdminExamSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ATT-013 | Completion verification | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ATT-014 | Attachment assessment coordination | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ATT-015 | Evidence retention | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ATT-016 | Placement outcome reports | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Library Administration — `LBR-###` (LIBRARIAN)  🟢0 🟡9 🔴5

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | LBR-001 | Resource catalogue | schema:LibraryResource; backend:library; frontend:AdminLibrary — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | LBR-002 | Metadata maintenance | No existing implementation located by static probe |
| 🟡 | LBR-003 | Resource approval | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | LBR-004 | Subscription management | schema:LibraryResource; backend:library; frontend:AdminLibrary — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | LBR-005 | License records | schema:LibraryResource; backend:library; frontend:AdminLibrary — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | LBR-006 | Access entitlements | No existing implementation located by static probe |
| 🟡 | LBR-007 | Broken-resource reports | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | LBR-008 | Reading-list administration | No existing implementation located by static probe |
| 🟡 | LBR-009 | Copyright and license compliance | schema:LibraryResource; backend:library; frontend:AdminLibrary — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | LBR-010 | Resource usage analytics | schema:LibraryResource; backend:library; frontend:AdminLibrary — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | LBR-011 | Vendor integration status | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | LBR-012 | Accessibility metadata | schema:AccessibilityProfile; backend:accessibility; frontend:StudentAccessibility — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | LBR-013 | Resource retention and withdrawal | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | LBR-014 | Restricted-resource administration | schema:LibraryResource; backend:library; frontend:AdminLibrary — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Student Portal Improvements — `STD-###` (STUDENT)  🟢14 🟡17 🔴4

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟢 | STD-001 | Personal profile | Verified built (code audit 2026-10-15): GET /me/profile and /self-service-2/profile; StudentProfile.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | STD-002 | Student identity and registration details | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | STD-003 | Official academic record | No existing implementation located by static probe |
| 🟢 | STD-004 | Course registration | existing SP012 (Course registration) marked DONE in docs/feature-audit-400.md |
| 🟡 | STD-005 | Registration confirmation | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | STD-006 | Academic calendar | existing AD011 (Academic calendar) marked DONE in docs/feature-audit-400.md |
| 🟢 | STD-007 | Official timetable | /timetable-admin + AdminTimetableManagement + StudentTimetable |
| 🟡 | STD-008 | Student notices | schema:Notification; backend:notify; frontend:NotificationCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | STD-009 | Academic progression | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | STD-010 | Results and transcript requests | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | STD-011 | Results correction requests | schema:ResultsApprovalChain; backend:results-approval; frontend:AdminResultsApproval — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | STD-012 | Graduation status | Verified built (code audit 2026-10-15): GraduationClearance via /graduation; StudentGraduation.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | STD-013 | Fees and invoices | Verified built (code audit 2026-10-15): GET /finance/invoices/mine; StudentFees.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | STD-014 | Payment history | schema:Invoice; backend:/finance; frontend:AdminFinance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | STD-015 | Receipts | Verified built (code audit 2026-10-15): GET /me/receipts and /finance/receipts/mine; StudentReceipts.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | STD-016 | Installment-plan requests | schema:InstallmentPlan; backend:installment; frontend:AdminInstallments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | STD-017 | Scholarship applications | schema:Scholarship; backend:scholarship; frontend:AdminFinance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | STD-018 | Financial-clearance status | Verified built (code audit 2026-10-15): GET /me/financial-clearance; StudentFees.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | STD-019 | Official letters | Verified built (code audit 2026-10-15): GET/POST /credentials/letters/mine; StudentLetters.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | STD-020 | Student ID verification | StudentIdCard + QR + public Verify/VerifyStudent pages (SP009/SP010) |
| 🟡 | STD-021 | Industrial attachment status | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | STD-022 | Support tickets | existing AD016 (Support ticket centre) marked DONE in docs/feature-audit-400.md |
| 🟢 | STD-023 | Appeals and complaints | Verified built (code audit 2026-10-15): POST /appeals, POST /complaints; StudentAppeals.tsx, Complaints.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | STD-024 | Data-protection rights requests | Verified built (code audit 2026-10-15): DataRequest + POST/GET /self-service/data-requests and /data-export; StudentAccount.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | STD-025 | Personal data correction requests | schema:AcademicRecordChange; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | STD-026 | Consent and preference management | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | STD-027 | Account security settings | schema:PasswordResetToken; backend:password-policy; frontend:ChangePassword — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | STD-028 | Active-session visibility | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | STD-029 | Login history | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | STD-030 | Notification preferences | schema:Notification; backend:notify; frontend:NotificationCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | STD-031 | Accessibility preferences | Verified built (code audit 2026-10-15): AccessibilityProfile + /accessibility route; StudentAccessibility.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | STD-032 | Document requests | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | STD-033 | Application for institutional services | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | STD-034 | Request-status tracking | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | STD-035 | Own-record-only visibility (no internal risk notes or counselling records) | schema:CounsellingRequest; backend:wellbeing; frontend:StudentWellbeing — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Applicant Portal — `APP-###` (APPLICANT)  🟢1 🟡10 🔴2

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟢 | APP-001 | Application dashboard | existing AD004 (Application dashboard) marked DONE in docs/feature-audit-400.md |
| 🟡 | APP-002 | Application progress | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | APP-003 | Required documents | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | APP-004 | Document-upload status | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | APP-005 | Missing-information requests | No existing implementation located by static probe |
| 🟡 | APP-006 | Admission decision | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | APP-007 | Offer acceptance | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | APP-008 | Communication preferences | schema:CourseAnnouncement; backend:communication; frontend:AdminCommunication — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | APP-009 | Application correspondence | schema:Application; backend:applications; frontend:AdminAdmissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | APP-010 | Data-protection notice | schema:Notification; backend:notify; frontend:NotificationCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | APP-011 | Correction requests | schema:AcademicRecordChange; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | APP-012 | Support requests | schema:HelpdeskTicket; backend:support; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | APP-013 | Application closure and retention notices | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |

### Alumni Portal — `ALU-###` (ALUMNUS)  🟢0 🟡7 🔴3

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | ALU-001 | Alumni profile | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ALU-002 | Qualification verification requests | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ALU-003 | Transcript and document requests | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ALU-004 | Graduate surveys | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | ALU-005 | Career opportunities | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ALU-006 | Alumni communications | schema:CourseAnnouncement; backend:communication; frontend:AdminCommunication — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | ALU-007 | Events and engagement | schema:Event; backend:community; frontend:AlumniDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ALU-008 | Contact-preference management | No existing implementation located by static probe |
| 🟡 | ALU-009 | Data correction requests | schema:AcademicRecordChange; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | ALU-010 | Restricted alumni analytics for authorized staff | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |

### Employer Portal — `EMP-###` (EMPLOYER)  🟢0 🟡9 🔴3

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | EMP-001 | Organization profile | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EMP-002 | Employer verification | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EMP-003 | Authorized placement opportunities | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EMP-004 | Attachment-supervisor assignments | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EMP-005 | Assigned-trainee progress where authorized | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | EMP-006 | Supervisor feedback | No existing implementation located by static probe |
| 🟡 | EMP-007 | Attachment verification | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EMP-008 | Placement completion confirmation | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | EMP-009 | Employer communication | schema:AttachmentPlacement; backend:career; frontend:EmployerDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | EMP-010 | Organization-user management | No existing implementation located by static probe |
| 🟡 | EMP-011 | Data-sharing notices and authorization | schema:Notification; backend:notify; frontend:NotificationCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | EMP-012 | Assigned-trainee-only access (no student register browsing) | No existing implementation located by static probe |

### Internal Audit — `AUD-###` (AUDITOR)  🟢5 🟡9 🔴3

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | AUD-001 | Read-only audit dashboard | schema:Meeting; backend:governance; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | AUD-002 | Audit plan | Verified built (code audit 2026-10-15): Audit plan: POST/GET /compliance/audits (scope, auditor, schedule, status); AdminInternalAudits.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | AUD-003 | Audit engagements | Verified built (code audit 2026-10-15): Audit engagements: InternalAudit status lifecycle planned/in_progress/completed via PATCH /compliance/audits/:id; AdminInternalAudits.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | AUD-004 | Control catalogue | No existing implementation located by static probe |
| 🟡 | AUD-005 | Evidence requests | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | AUD-006 | Evidence review | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | AUD-007 | Findings | Verified built (code audit 2026-10-15): AuditFinding model (severity, evidence, status) + POST /compliance/audits/:id/findings, PATCH /audits/findings/:id; AdminInternalAudits.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | AUD-008 | Risk ratings | Verified built (code audit 2026-10-15): Risk ratings: RiskRegisterEntry likelihood x impact via /compliance/risks; AdminQaGovernance.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟢 | AUD-009 | Corrective actions | existing QA026 (Corrective actions) marked DONE in docs/feature-audit-400.md |
| 🟡 | AUD-010 | Follow-up verification | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | AUD-011 | Financial-control testing | No existing implementation located by static probe |
| 🟡 | AUD-012 | Permission-review reports | schema:RolePermission; backend:role-permissions; frontend:AdminRolePermissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | AUD-013 | Audit-log search | schema:AuditLog; backend:auditLog; frontend:AdminAuditLog — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | AUD-014 | Exportable audit evidence | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | AUD-015 | Audit report generation | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | AUD-016 | Audit closure history | No existing implementation located by static probe |
| 🟡 | AUD-017 | Auditor write-prevention on audited records | schema:Event; backend:community; frontend:AlumniDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Regulatory Inspection — `RIN-###` (REGULATORY_INSPECTOR)  🟢1 🟡7 🔴7

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔴 | RIN-001 | Authorized inspection workspace | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | RIN-002 | Time-limited access grants | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | RIN-003 | Inspection scope | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | RIN-004 | Evidence index | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RIN-005 | Approved institutional documents | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RIN-006 | Programme and staffing compliance evidence | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RIN-007 | Accreditation evidence | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RIN-008 | Quality-management evidence | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RIN-009 | Assessment-process evidence | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | RIN-010 | Inspection findings | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | RIN-011 | Official responses | No existing implementation located by static probe |
| 🟢 | RIN-012 | Corrective-action tracking | existing QA027 (Corrective-action tracking) marked DONE in docs/feature-audit-400.md |
| 🟡 | RIN-013 | Evidence-access history | schema:AuditLog; backend:auditLog; frontend:AdminAuditLog — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | RIN-014 | Exportable inspection packs | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | RIN-015 | No permanent unrestricted personal-data access | No existing implementation located by static probe |

### Shared Notification Service — `NTF-###` (ALL)  🟢3 🟡3 🔴4

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟢 | NTF-001 | In-app notifications | Verified built (code audit 2026-10-15): Notification model + GET /notifications/mine, unread-count, read, read-all; NotificationCentre.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | NTF-002 | Email notifications where configured | schema:Notification; backend:notify; frontend:NotificationCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | NTF-003 | Delivery status | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | NTF-004 | Retry handling | No existing implementation located by static probe |
| 🟢 | NTF-005 | Notification preferences | Verified built (code audit 2026-10-15): NotificationPreference + GET/PUT /notifications/preferences; NotificationCentre.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | NTF-006 | Approved templates | No existing implementation located by static probe |
| 🔴 | NTF-007 | Critical security alerts | No existing implementation located by static probe |
| 🟢 | NTF-008 | User notification history | Verified built (code audit 2026-10-15): GET /notifications/history; NotificationCentre.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | NTF-009 | Delivery-failure monitoring | No existing implementation located by static probe |
| 🟡 | NTF-010 | Sensitive-detail redaction in subjects and lock-screen previews | notify.ts exists; subject redaction policy not verified |

### Shared Support-Ticket Service — `TKT-###` (ALL)  🟢2 🟡9 🔴5

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟢 | TKT-001 | Central ticket creation | Verified built (code audit 2026-10-15): HelpdeskTicket + POST /support/tickets, GET /tickets/mine, GET /tickets, PATCH /tickets/:id; AdminSupportTickets.tsx, StudentSupport.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | TKT-002 | Department routing | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | TKT-003 | Assignment and reassignment | No existing implementation located by static probe |
| 🔴 | TKT-004 | Priority and severity | No existing implementation located by static probe |
| 🟡 | TKT-005 | SLA configuration | schema:Task; backend:task-escalation; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TKT-006 | Escalation | schema:Task; backend:task-escalation; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TKT-007 | Internal notes with role restrictions | schema:RolePermission; backend:role-permissions; frontend:AdminRolePermissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | TKT-008 | User-visible replies | No existing implementation located by static probe |
| 🟡 | TKT-009 | Attachments with safe storage | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TKT-010 | Status history | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TKT-011 | Resolution codes | schema:Meeting; backend:governance; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | TKT-012 | Reopening | No existing implementation located by static probe |
| 🔴 | TKT-013 | Feedback | No existing implementation located by static probe |
| 🟡 | TKT-014 | Ticket analytics | schema:HelpdeskTicket; backend:support; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TKT-015 | Privacy-aware reporting | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | TKT-016 | Single authoritative ticket record | HelpdeskTicket model with routes/support.ts |

### Shared Document and Evidence Service — `DOC-###` (ALL)  🟢1 🟡6 🔴6

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | DOC-001 | Controlled uploads | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | DOC-002 | File-type and size validation | No existing implementation located by static probe |
| 🔴 | DOC-003 | Malware scanning where infrastructure supports it | No scanner integration located in lib/ or media-storage.ts — _Configuration/infrastructure required_ |
| 🟡 | DOC-004 | Safe file storage | lib/media-storage.ts, signed-url.ts, admission-files.ts; public-directory exposure to verify |
| 🔴 | DOC-005 | Access-controlled downloads | No existing implementation located by static probe |
| 🟢 | DOC-006 | Document versioning | Verified built (code audit 2026-10-15): Document.version + POST /documents/:id/new-version; AdminDocuments.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🟡 | DOC-007 | Document metadata | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | DOC-008 | Expiry and renewal alerts | No existing implementation located by static probe |
| 🔴 | DOC-009 | Retention rules | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DOC-010 | Legal holds | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | DOC-011 | Document audit history | schema:AuditLog; backend:auditLog; frontend:AdminAuditLog — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DOC-012 | Verified download authorization | lib/signed-url.ts present; per-document ownership checks to verify |
| 🟡 | DOC-013 | No predictable public URLs for private documents | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Shared Workflow and Approval Service — `WFL-###` (ALL)  🟢1 🟡5 🔴8

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟢 | WFL-001 | Configurable workflow definitions | Verified built (code audit 2026-10-15): WorkflowDefinition/WorkflowStage + POST/GET /workflows/definitions, activation toggle, instances/act; AdminWorkflows.tsx. Confirmed by reading routes, schema and pages; not run against a live DB. |
| 🔴 | WFL-002 | Assigned approvers | No existing implementation located by static probe |
| 🟡 | WFL-003 | Delegation | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | WFL-004 | Approval thresholds | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | WFL-005 | Separation of duties | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | WFL-006 | Rejection and resubmission | No existing implementation located by static probe |
| 🟡 | WFL-007 | Evidence requirements | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | WFL-008 | Deadline alerts | No existing implementation located by static probe |
| 🟡 | WFL-009 | Escalation | schema:Task; backend:task-escalation; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | WFL-010 | Immutable decision history | schema:ExecutiveDecision; backend:decisions; frontend:AdminDecisionCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | WFL-011 | Workflow versioning | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | WFL-012 | Authorized cancellation | No existing implementation located by static probe |
| 🔴 | WFL-013 | Rollback or compensating actions | No existing implementation located by static probe |
| 🔴 | WFL-014 | Self-approval prevention | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |

### Shared Reporting Service — `RPT-###` (ALL)  🟢1 🟡11 🔴0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟢 | RPT-001 | Role-scoped reports | routes/reports.ts + role-scope + SavedReport |
| 🟡 | RPT-002 | Date and programme filters | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RPT-003 | Approved export formats | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RPT-004 | Export authorization | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RPT-005 | Redaction where appropriate | schema:IdempotencyRecord; backend:ssrf-guard; frontend:AdminSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RPT-006 | Export audit logs | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RPT-007 | Scheduled reporting | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RPT-008 | Failed-export monitoring | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RPT-009 | Report versioning | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RPT-010 | Data freshness indicators | schema:SavedReport; backend:kpis; frontend:AdminInstitutionalAnalytics — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RPT-011 | Reproducible report criteria | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | RPT-012 | Bounded report size and data minimisation | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### Authorization and Identity Security — `IAM-###` (SUPER_ADMIN)  🟢5 🟡13 🔴21

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔴 | IAM-001 | Deny-by-default authorization for protected actions | hasPermission() default-allows when no RolePermission row exists; role-scope middleware is path-prefix based and SUPER_ADMIN is listed in nearly every scope — _A1 adds lib/authz.ts strict resolver; migration of call sites continue |
| 🟡 | IAM-002 | Explicit permission grants | schema:RolePermission; backend:role-permissions; frontend:AdminRolePermissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | IAM-003 | Explicit denials | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | IAM-004 | Resource ownership checks | schema:LibraryResource; backend:library; frontend:AdminLibrary — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | IAM-005 | Department, programme, cohort and assignment scopes | schema:StaffProfile; backend:staff; frontend:AdminStaff — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | IAM-006 | Sensitive-field restrictions | No existing implementation located by static probe |
| 🔴 | IAM-007 | Context-aware authorization | No existing implementation located by static probe |
| 🔴 | IAM-008 | Time-limited privileged access | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | IAM-009 | Permission expiry | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | IAM-010 | Access reviews | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | IAM-011 | Permission-change auditing | schema:RolePermission; backend:role-permissions; frontend:AdminRolePermissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | IAM-012 | Immediate revocation or short-lived authorization caches | No existing implementation located by static probe |
| 🟡 | IAM-013 | Privilege self-escalation prevention | schema:Task; backend:task-escalation; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | IAM-014 | Public endpoint registry and review | No existing implementation located by static probe |
| 🔴 | IAM-015 | Unauthorized-access attempt logging and monitoring | No existing implementation located by static probe |
| 🟡 | IAM-016 | RESOURCE.ACTION permission naming convention | schema:RolePermission; backend:role-permissions; frontend:AdminRolePermissions — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | IAM-017 | Password hashing review | bcryptjs used in auth/users routes; lib/password-policy.ts |
| 🟢 | IAM-018 | Password reset and recovery hardening | PasswordResetToken model, /forgot-password, /reset-password, ForgotPassword page |
| 🟢 | IAM-019 | Temporary password handling | User.mustChangePassword enforced in requireAuth (PASSWORD_CHANGE_REQUIRED) |
| 🔴 | IAM-020 | Account verification | User.mfaEnabled column exists and is only reported on by /security; no TOTP/enrolment/verification code — _Implement TOTP enrolment and login challenge_ |
| 🔴 | IAM-021 | MFA for privileged users | User.mfaEnabled column only; no enrolment or challenge code — _Implement TOTP_ |
| 🔴 | IAM-022 | Step-up MFA for risk-sensitive operations | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | IAM-023 | Session and token lifetime policy | sessionTtlSeconds() in auth.ts; policy not admin-configurable |
| 🔴 | IAM-024 | Refresh-token handling | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | IAM-025 | Logout and session revocation | Stateless JWT; no server-side session store or revocation list located — _Token revocation (tokenVersion) planned_ |
| 🟢 | IAM-026 | Password change enforcement | requireAuth blocks all but /change-password when mustChangePassword |
| 🟢 | IAM-027 | Brute-force protection | FailedLoginAttempt + lib/login-throttle.ts + tests/login-identity.test.ts |
| 🟡 | IAM-028 | Account lockout and recovery | lockout implemented; unlock workflow (SECURITY.USER_UNLOCK) not located — _Add admin unlock with audit_ |
| 🔴 | IAM-029 | Authentication error response hardening | No existing implementation located by static probe |
| 🔴 | IAM-030 | Inactive account handling | No existing implementation located by static probe |
| 🔴 | IAM-031 | Staff offboarding access removal | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | IAM-032 | Compromised-account response | No existing implementation located by static probe |
| 🔴 | IAM-033 | Concurrent session policy | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | IAM-034 | Login notifications | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | IAM-035 | Secure token-storage design | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | IAM-036 | JWT issuer, audience, expiry and algorithm validation | expiry enforced (sessionTtlSeconds); algorithm/issuer/audience not pinned in middleware/auth.ts — _A1 pins algorithm; issuer/audience planned A2_ |
| 🟡 | IAM-037 | Secret management | schema:IdempotencyRecord; backend:ssrf-guard; frontend:AdminSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | IAM-038 | Password and token log redaction | schema:PasswordResetToken; backend:password-policy; frontend:ChangePassword — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | IAM-039 | Authorization regression test suite | tests/batch71-rbac-and-notices.test.ts, static-guards.test.ts exist; no cross-student/cross-department negative suite — _A1 adds authz tests; broaden in A2+_ |

### Data Protection (ODPC) — `DPR-###` (DATA_PROTECTION)  🟢0 🟡11 🔴42

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔴 | DPR-001 | Controller and processor registration applicability assessment | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-002 | DPO appointment applicability assessment | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-003 | Personal data inventory | No inventory model located; A1 delivers docs/portal-expansion/data-inventory.csv as documentation only — _Model/UI later_ |
| 🟡 | DPR-004 | Lawful-basis documentation | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | DPR-005 | Versioned privacy notices | privacy notice mentions in 4 backend and 3 frontend files; no versioned notice model |
| 🟡 | DPR-006 | Evidence of notice presentation | schema:Notification; backend:notify; frontend:NotificationCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | DPR-007 | Purpose-specific collection controls | No existing implementation located by static probe |
| 🔴 | DPR-008 | Consent records | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-009 | Consent withdrawal | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-010 | Preference management | No existing implementation located by static probe |
| 🔴 | DPR-011 | Data-sharing disclosures | No existing implementation located by static probe |
| 🔴 | DPR-012 | Vendor and processor records | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-013 | Retention schedules | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | DPR-014 | Data-subject access requests | DataRequest model + lib/data-requests.ts exist; scope and approval chain to verify — _Reuse model; do not duplicate_ |
| 🟡 | DPR-015 | Data-subject correction requests | DataRequest model (types to verify) |
| 🟡 | DPR-016 | Data-subject deletion requests | DataRequest model (types to verify) — _Preserve statutory records_ |
| 🔴 | DPR-017 | Objection to processing requests | No existing implementation located by static probe |
| 🔴 | DPR-018 | Restriction requests | No existing implementation located by static probe |
| 🟡 | DPR-019 | Data portability requests | DataRequest model; export path unverified |
| 🟡 | DPR-020 | Identity and authority verification for requests | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | DPR-021 | Request acknowledgment and deadline tracking | No existing implementation located by static probe |
| 🔴 | DPR-022 | Lawful exemptions and restrictions | No existing implementation located by static probe |
| 🟡 | DPR-023 | Response approval and secure delivery | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | DPR-024 | Retention-policy ownership | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-025 | Record-category retention rules | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-026 | Legal holds on records | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-027 | Archival controls | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-028 | Deletion approval | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-029 | Secure disposal workflow | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-030 | Deletion evidence | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-031 | Scheduled retention reviews | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-032 | Backup-expiry coordination | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-033 | Retention exceptions | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-034 | DPIA workflow | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-035 | High-risk processing flagging | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-036 | DPIA risk scoring and residual risk | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-037 | DPIA approval and review triggers | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-038 | Data breach incident register | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-039 | Breach risk and harm assessment | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-040 | 72-hour notification deadline tracking | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-041 | ODPC notification preparation (human-approved) | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | DPR-042 | Data-subject notification assessment | schema:Notification; backend:notify; frontend:NotificationCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | DPR-043 | Post-incident review | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-044 | Processor inventory | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-045 | Vendor risk assessment | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-046 | Data-processing agreement records | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-047 | Subprocessor records | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-048 | International transfer assessments | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-049 | Contract renewal and termination checks | No existing implementation located by static probe |
| 🔴 | DPR-050 | External-provider data minimisation (AI and cloud) | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | DPR-051 | Privacy-aware analytics aggregation | schema:SavedReport; backend:kpis; frontend:AdminInstitutionalAnalytics — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | DPR-052 | Small-cell suppression in analytics | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | DPR-053 | No public leaderboards of student data | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |

### Application Security Hardening — `SCR-###` (ICT_ADMIN)  🟢6 🟡11 🔴15

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔴 | SCR-001 | IDOR and BOLA test coverage | No existing implementation located by static probe |
| 🔴 | SCR-002 | Input validation coverage | No existing implementation located by static probe |
| 🔴 | SCR-003 | Output encoding review | No existing implementation located by static probe |
| 🔴 | SCR-004 | Parameterized database access review | No existing implementation located by static probe |
| 🟡 | SCR-005 | CSRF assessment | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | SCR-006 | SSRF controls | lib/ssrf-guard.ts + lib/safe-fetch.ts |
| 🟡 | SCR-007 | Insecure direct file access prevention | schema:Event; backend:community; frontend:AlumniDashboard — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | SCR-008 | Malicious upload controls | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | SCR-009 | Path traversal controls | No existing implementation located by static probe |
| 🔴 | SCR-010 | Command injection review | No existing implementation located by static probe |
| 🟡 | SCR-011 | Safe error handling | schema:IdempotencyRecord; backend:ssrf-guard; frontend:AdminSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | SCR-012 | Security headers | helmet() in index.ts (CSP tuning to verify) |
| 🟢 | SCR-013 | Strict CORS allowlists | lib/cors-origins.ts + index.ts originChecker |
| 🟢 | SCR-014 | Request-size limits | express.json limit 2mb; webhook raw limits |
| 🟡 | SCR-015 | Abuse monitoring | schema:IdempotencyRecord; backend:ssrf-guard; frontend:AdminSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | SCR-016 | Secret scanning | boot-check/jwt-secret guards exist; no secret-scanning CI step verified |
| 🟡 | SCR-017 | Dependency auditing | CI workflows present; npm audit results not captured in repo |
| 🔴 | SCR-018 | Security logging | No existing implementation located by static probe |
| 🟡 | SCR-019 | Sensitive-data redaction | schema:IdempotencyRecord; backend:ssrf-guard; frontend:AdminSecurity — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | SCR-020 | Encryption at rest assessment | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | SCR-021 | Backup encryption | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | SCR-022 | Restore testing | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🔴 | SCR-023 | Environment separation | No existing implementation located by static probe |
| 🔴 | SCR-024 | Secure configuration validation | No existing implementation located by static probe |
| 🟡 | SCR-025 | Least-privilege service accounts | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | SCR-026 | Database access restrictions | No existing implementation located by static probe |
| 🔴 | SCR-027 | Migration review | No existing implementation located by static probe |
| 🔴 | SCR-028 | Production deployment checks | No existing implementation located by static probe |
| 🟢 | SCR-029 | Webhook signature and replay protection | integration/signing.ts, card webhook raw body, tests/integration-vbl-signing.test.ts |
| 🟢 | SCR-030 | Payment replay and duplicate-processing protection | IdempotencyRecord model + lib/idempotency.ts |
| 🔴 | SCR-031 | Race-condition controls | No existing implementation located by static probe |
| 🟡 | SCR-032 | Unrestricted export prevention | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |

### TVETA and TVET-CDACC Alignment — `TVC-###` (QA_OFFICER)  🟢2 🟡28 🔴4

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | TVC-001 | Institutional policy register | schema:PolicyDocument; backend:policy; frontend:AdminGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-002 | Delegated-responsibility register | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-003 | Management decision records | schema:ExecutiveDecision; backend:decisions; frontend:AdminDecisionCentre — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-004 | Staff qualification records for regulators | schema:Transcript; backend:credentials; frontend:AdminQualificationRegister — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-005 | Programme and course approval evidence | schema:WorkflowDefinition; backend:workflows; frontend:AdminWorkflows — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-006 | Accreditation status tracking | schema:InstitutionalAccreditation; backend:programme-accreditation; frontend:AdminProgrammeAccreditation — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | TVC-007 | Regulatory deadline tracker | No existing implementation located by static probe |
| 🟡 | TVC-008 | Institutional regulatory reporting | schema:SavedReport; backend:report-runner; frontend:AdminReports — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | TVC-009 | Evidence retention for inspection | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | TVC-010 | Quality-management documentation | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-011 | Internal audit plans | schema:InternalAudit; backend:internal-audit; frontend:AdminInternalAudits — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟢 | TVC-012 | Programme reviews | existing QA035 (Programme review) marked DONE in docs/feature-audit-400.md |
| 🟢 | TVC-013 | Trainer evaluations | existing QA033 (Trainer evaluation) marked DONE in docs/feature-audit-400.md |
| 🟡 | TVC-014 | Management review minutes | schema:ManagementReview; backend:managementReview; frontend:AdminQaGovernance — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-015 | Regulatory evidence packs | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-016 | Assessment authorization | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-017 | Candidate and assessor records | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-018 | Assessment schedules | schema:ExamSession; backend:exams; frontend:AdminExams — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-019 | Assessment evidence traceability | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-020 | Results validation | schema:ResultsApprovalChain; backend:results-approval; frontend:AdminResultsApproval — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-021 | Moderation records | schema:ResultsApprovalChain; backend:results-approval; frontend:AdminResultsApproval — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-022 | Results amendment history | schema:ResultsApprovalChain; backend:results-approval; frontend:AdminResultsApproval — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-023 | Appeals and remarking process | schema:Appeal; backend:appeals; frontend:AdminAppeals — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | TVC-024 | Malpractice incident records | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | TVC-025 | Assessment audit trails | schema:AuditLog; backend:auditLog; frontend:AdminAuditLog — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-026 | ODeL learner-support referrals | schema:HelpdeskTicket; backend:support; frontend:AdminSupportTickets — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-027 | ODeL accessibility requests | schema:AccessibilityProfile; backend:accessibility; frontend:StudentAccessibility — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-028 | ODeL programme delivery monitoring | schema:Student; backend:registry; frontend:AdminRegistry — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-029 | ODeL technology-service incidents | schema:SystemSetting; backend:/health; frontend:AdminOperations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-030 | TVETS 05:2023 ODeL evidence mapping | schema:Document\b; backend:documents; frontend:AdminDocuments — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-031 | LMS integration contract and ownership boundaries | schema:IntegrationEvent; backend:integration; frontend:AdminIntegrations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🟡 | TVC-032 | VBL integration traceability | schema:IntegrationEvent; backend:integration; frontend:AdminIntegrations — _Domain module exists (static probe); the specific capability is not confirmed built_ |
| 🔴 | TVC-033 | Finance-based LMS access policy engine (configurable by course/programme/activity) | Absent or unenforced per static audit (no model/route/page found, or enforcement default-allow); see security-gap-register.csv |
| 🟡 | TVC-034 | Official timetable authoritative service for LMS and VBL | /timetable and /timetable-admin exist; LMS/VBL consumption contract not verified |
