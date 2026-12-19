# MEASUR Portal Expansion — Feature Status Board (Batch B1)

Legend: 🔵 **Done** (blue) · 🟡 **Partial** (yellow) · 🔴 **Unbuilt** (red) · 🟤 **Other module** (maroon: library, finance and exams are developed in other modules and integrated later, so not implemented here)

> **How to read this honestly.** B1 re-audited all 734 codes against the repository at batch A66. Many codes marked red or yellow in A1 are built under other registers (LMS, the original 400, registry-* batches); B1 credits them. Statuses are a *static* check: nothing was compiled, run or clicked through. 🔵 means the capability is present and wired in the code (service or route, plus a routed screen where one is needed), not that it is correct or runtime-verified. Rows marked *untested* map to features that could not be tested in the sandbox. The workbook `PORTAL_EXTENSION_REGISTER.xlsx` carries the same data with filters.

> **Rule for B1 and every later batch: nothing existing is removed. All work is additive.** B1 changed documents only. The A1 board is kept as `FEATURE_STATUS_BOARD_A1_archive.md`.

## Summary

| Status | A1 (15 Oct) | B1 | Change |
|---|---|---|---|
| 🔵 DONE | 126 | 403 | +277 |
| 🟡 PARTIAL | 389 | 171 | -218 |
| 🔴 UNBUILT | 219 | 63 | -156 |
| 🟤 OTHER MODULE | 0 | 97 | +97 |
| **Total new codes** | **734** | **734** | |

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

| Workspace | Prefix | Primary role | 🔵 | 🟡 | 🔴 | 🟤 | Total | A1 🟢→B1 🔵 |
|---|---|---|---|---|---|---|---|---|
| Root System Operations | ROOT | SUPER_ADMIN | 23 | 5 | 2 | 0 | 30 | 2→23 |
| Board Governance | BRD | BOARD_MEMBER | 11 | 7 | 3 | 0 | 21 | 4→11 |
| Executive (Principal and Deputy Principal) | DIR | PRINCIPAL | 16 | 10 | 2 | 0 | 28 | 3→16 |
| Registry | RGT | REGISTRAR | 29 | 3 | 0 | 0 | 32 | 16→29 |
| Finance | FIN | FINANCE_OFFICER | 0 | 0 | 0 | 37 | 37 | 18→0 |
| Accounting | ACT | ACCOUNTANT | 0 | 0 | 0 | 23 | 23 | 6→0 |
| ICT Operations | ICT | ICT_ADMIN | 28 | 4 | 0 | 0 | 32 | 3→28 |
| Quality Assurance | QMS | QA_OFFICER | 25 | 7 | 1 | 0 | 33 | 12→25 |
| Human Resources | HRM | HR_OFFICER | 11 | 9 | 8 | 0 | 28 | 3→11 |
| Admissions | ADS | ADMISSIONS_OFFICER | 8 | 6 | 5 | 0 | 19 | 5→8 |
| Examinations | EXO | EXAMINATION_OFFICER | 0 | 0 | 0 | 23 | 23 | 7→0 |
| Department Head | HOD | DEPARTMENT_HEAD | 9 | 7 | 1 | 0 | 17 | 1→9 |
| Programme Coordination | PCO | PROGRAMME_COORDINATOR | 5 | 5 | 0 | 0 | 10 | 1→5 |
| Trainer Administrative Workspace | TRO | TRAINER | 15 | 7 | 0 | 0 | 22 | 2→15 |
| Counselling | CNL | COUNSELLOR | 8 | 4 | 1 | 0 | 13 | 0→8 |
| Career Services | CAR | CAREER_OFFICER | 3 | 6 | 2 | 0 | 11 | 0→3 |
| Industrial Attachment | ATT | ATTACHMENT_OFFICER | 6 | 7 | 3 | 0 | 16 | 1→6 |
| Library Administration | LBR | LIBRARIAN | 0 | 0 | 0 | 14 | 14 | 0→0 |
| Student Portal Improvements | STD | STUDENT | 29 | 5 | 1 | 0 | 35 | 14→29 |
| Applicant Portal | APP | APPLICANT | 0 | 4 | 9 | 0 | 13 | 1→0 |
| Alumni Portal | ALU | ALUMNUS | 0 | 4 | 6 | 0 | 10 | 0→0 |
| Employer Portal | EMP | EMPLOYER | 1 | 7 | 4 | 0 | 12 | 0→1 |
| Internal Audit | AUD | AUDITOR | 10 | 6 | 1 | 0 | 17 | 5→10 |
| Regulatory Inspection | RIN | REGULATORY_INSPECTOR | 7 | 6 | 2 | 0 | 15 | 1→7 |
| Shared Notification Service | NTF | ALL | 7 | 3 | 0 | 0 | 10 | 3→7 |
| Shared Support-Ticket Service | TKT | ALL | 15 | 1 | 0 | 0 | 16 | 2→15 |
| Shared Document and Evidence Service | DOC | ALL | 11 | 2 | 0 | 0 | 13 | 1→11 |
| Shared Workflow and Approval Service | WFL | ALL | 1 | 5 | 8 | 0 | 14 | 1→1 |
| Shared Reporting Service | RPT | ALL | 10 | 2 | 0 | 0 | 12 | 1→10 |
| Authorization and Identity Security | IAM | SUPER_ADMIN | 31 | 8 | 0 | 0 | 39 | 5→31 |
| Data Protection (ODPC) | DPR | DATA_PROTECTION | 31 | 19 | 3 | 0 | 53 | 0→31 |
| Application Security Hardening | SCR | ICT_ADMIN | 26 | 5 | 1 | 0 | 32 | 6→26 |
| TVETA and TVET-CDACC Alignment | TVC | QA_OFFICER | 27 | 7 | 0 | 0 | 34 | 2→27 |

## Existing registry (preserved, not renumbered)

`docs/feature-audit-400.md`: 390 coded rows — ✅ DONE 381 · 🟡 PARTIAL 9 · ⬜ NOT BUILT 0. See `existing-feature-audit.csv`. Other existing families referenced in code/docs: VBI, LMS-*, QZ, ASG, CNT, GRD, COM, PRG, KFEAT, KSEC, KDATA, KFX, KOBS, KOPS, KPERF, KINT, KUX, KQA, KARC, KDR, KACC, KDB, KAI, KAPI.

## Feature-by-feature board

### Root System Operations — `ROOT-###` (SUPER_ADMIN)  🔵23 🟡5 🔴2 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | ROOT-001 | Institution and tenant configuration | LMS002/003/004/005 + ADM002 + EXTN016: setting -> /api/settings, campus-service (/registry-lms38/campuses), institution-config router; screens AdminSettings, AdminInstitutionConfig — **Gap:** single-tenant; multi-campus not multi-tenant |
| 🔵 | ROOT-002 | Account provisioning and controlled administrator onboarding | IAM043 + ONB003: account-provisioning, /registry-onb39/administrator-onboarding (start/tick/template); AdminUsers + onboarding desk |
| 🔵 | ROOT-003 | Role and permission administration | ADM005/ADM006 + ACL021/ACL028: /role-permissions, access-scope grants, access-ops; AdminRolePermissions, AdminAccessOps |
| 🔵 | ROOT-004 | Authentication policy configuration | IAM037 password policy + admin-mfa-enforcement-service + session-timeout-service (registry-iam37/sec37); AdminPolicyComplianceDesk |
| 🔵 | ROOT-005 | Security posture monitoring | SEC057 security-monitoring-service + /registry-sec37/alerts; SecNetwork/AdminSecurity |
| 🔵 | ROOT-006 | Privileged-account review | SEC053 privileged-access-review-service, /registry-sec37/reviews/privileged; sec65 desk |
| 🔵 | ROOT-007 | API keys and integration credentials management | A1 green kept: ApiKey /security/api-keys + /integration/v1/credentials (rotate); AdminSecurity, AdminCredentialsDesk |
| 🔵 | ROOT-008 | System configuration history | ADM register: setting-change-service + config-change-approval-service, /registry-adm39/config-changes (+decide/withdraw) and config-export; admin62 PolicyPanels |
| 🔵 | ROOT-009 | Audit-event search | ADM030 audit-log search: /api/admin-overview/audit (+facets, csv); AdminAuditLog |
| 🔵 | ROOT-010 | Service health and incident overview | ADM022 health dashboard (/api/admin-overview) + production-incident-rollback-service (/registry-rel41/incident-rollbacks) + exam incident routes |
| 🔵 | ROOT-011 | Background-job monitoring | ADM023 + PERF009 background-job monitoring (ScheduledJobRun, registry-ana42/monitoring); AdminOperations |
| 🔵 | ROOT-012 | Database and backup status reporting | BKP001/BKP009 database-backup-job-service (/registry-bkp39) + /registry-tst46/backup-restoration/status; AdminBackupSchedulesDesk — **Gap:** BKP rows Built not Verified |
| 🔵 | ROOT-013 | Integration health | A1 green kept: /integrations/status, /integration/v1/health, integration-health-report-service (RPT019); AdminIntegrations |
| 🔵 | ROOT-014 | Deployment and configuration checks | REL001/REL017 + /registry-lms38/deployments (current/compare) + build-and-deployment-automation-service (dev44); admin62 env panels |
| 🟡 | ROOT-015 | Data-protection control monitoring | PRV register controls (registry-prv38) + compliance dashboards exist, but no single data-protection control-monitoring view found — **Gap:** monitor view missing |
| 🟡 | ROOT-016 | Permission-conflict detection | /role-permissions/check route (lku65 panel) + access-scope scopeProblem; no conflict-detection report across overlapping grants/denials — **Gap:** detection report missing |
| 🔴 | ROOT-017 | Security exception management | no security-exception/waiver register found |
| 🔵 | ROOT-018 | Emergency access (break-glass) workflow | ACL030 access-emergency-service: /access-ops/emergency (+close/review); AdminAccessOps (acl65) |
| 🔵 | ROOT-019 | Change approval and rollback coordination | ChangeApproval + /registry-qa/change-approval, /registry-adm39/config-changes, /registry-rel41/incident-rollbacks, /registry-dev44/releases/rollback |
| 🟡 | ROOT-020 | Privileged-action notifications | ACL030 notifies SUPER_ADMIN/PRINCIPAL on emergency grants; ACL029 logs privileged actions; no general privileged-action alert rule — **Gap:** general rule missing |
| 🟡 | ROOT-021 | Configuration drift detection | /registry-rel41/secrets/drift (c/rel62 EnvPanels) detects environment secret drift only — **Gap:** config-wide drift not covered |
| 🔵 | ROOT-022 | Data-export authorization monitoring | export-authorization-service (GOV38) + data-export routes + audit; AdminDataExport/AdminExportDesk |
| 🔵 | ROOT-023 | Operational risk register | RiskRegisterEntry + /compliance/risks (A1 BRD-006 green); AdminQaGovernance |
| 🔵 | ROOT-024 | Disaster recovery status | BKP010/BKP016 + /registry-tst46/disaster-recovery (status/runs/findings) + disaster-recovery-service |
| 🔵 | ROOT-025 | Security and compliance reporting | RPT020 security audit reports + compliance-mapping-service + REG028; AdminCompliance |
| 🔴 | ROOT-026 | Separation of system administration from business-record access | insights/record-access log exists but no admin-vs-business-record separation rule found |
| 🔵 | ROOT-027 | Time-limited reason-coded break-glass access with second authorizer | ACL030: authoriser must differ, 4-hour cap, justification required, third-person review, watchers notified — **Gap:** reason is free text, not coded |
| 🔵 | ROOT-028 | Audit-log tamper protection (no silent erasure) | audit-log-seal-service + TST032 audit-log-integrity runs/findings + GOV020 chain integrity check; AdminAuditLog |
| 🔵 | ROOT-029 | Self-approval prevention for privileged requests | ACL021 access-change-request-service (second person decides) + ACL030 authoriser!=grantee |
| 🟡 | ROOT-030 | Bypass prevention for financial and academic approval chains | ResultsApprovalChain/tests-grade-approval-service + certificate approval chain (CER007); finance exception route; no unified bypass detector |

### Board Governance — `BRD-###` (BOARD_MEMBER)  🔵11 🟡7 🔴3 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | BRD-001 | Board agenda and meeting calendar | Meeting model (committee=Board, scheduledAt, agendaItems) + /governance/meetings, /agenda-items; AdminGovernance |
| 🟡 | BRD-002 | Board packs and approved documents | audit-packs (/audit-packs, verify, download) and /compliance/policy-documents exist; no board-pack assembly or approved-document library for board members — **Gap:** board pack missing |
| 🔴 | BRD-003 | Strategic-plan objectives | no strategic-plan objectives model or screen found |
| 🔵 | BRD-004 | Institutional performance indicators | /analytics/institutional, insights kpis, /registry-lms38/performance; AdminInstitutionalAnalytics |
| 🔵 | BRD-005 | Budget approval requests | A1 green kept: Budget + /budgets submit/decide (submitter cannot approve own); AdminBudgets |
| 🔵 | BRD-006 | Risk register summaries | A1 green kept: RiskRegisterEntry + /compliance/risks; AdminQaGovernance |
| 🔵 | BRD-007 | Internal audit summaries | A1 green kept: InternalAudit/AuditFinding + /compliance/audits; AdminInternalAudits; /registry-gov38/audit-trail/summary |
| 🔵 | BRD-008 | Quality-assurance summaries | DASH010 QA dashboard + /compliance/qms-overview + QA025/QA030; TrainerQualityDesk, AdminCompliance |
| 🔵 | BRD-009 | Accreditation status | InstitutionalAccreditation + /compliance/institutional-accreditation (+programme-accreditation); AdminProgrammeAccreditation, Accreditation page |
| 🔵 | BRD-010 | Regulatory compliance overview | /compliance/qms-overview, REG023/027/028/029 evidence, compliance-mapping; AdminCompliance, AdminRegulatoryRegister |
| 🟡 | BRD-011 | Approved institutional reports | /reports + /analytics/institutional + AdminReports and AdminInstitutionalAnalytics exist; no approval step marking a report as board-approved — **Gap:** approval flag missing |
| 🔴 | BRD-012 | Conflict-of-interest declarations | COI exists for appeal reviewers (APL011) and examiners (EXT019) only; no board declarations |
| 🔵 | BRD-013 | Board decisions and resolutions | A1 green kept: Meeting minutes, /governance/examination-board/ratify, /governance/academic-board/ratify-graduation, ExecutiveDecision; AdminGovernance, AdminDecisionCentre |
| 🔵 | BRD-014 | Decision implementation tracking | ExecutiveDecision (owner, due date, status open/in_progress/resolved, outcome, workflowInstance) + PATCH /decisions/:id; AdminDecisionCentre |
| 🟡 | BRD-015 | Committee membership and responsibilities | Meeting.committee label (Board, Academic Board, QA Committee, Examination Board) and /compliance/qa-committee/meetings; no membership roster or responsibilities — **Gap:** roster missing |
| 🟡 | BRD-016 | Policy review schedules | PolicyDocument (version, effectiveDate, approvedBy) + integrity-policy-review-service + QA review deadlines; no general review-schedule/reminders for policies — **Gap:** review schedule missing |
| 🔵 | BRD-017 | Governance action items | AgendaItem actionOwner/actionDueDate/status + PATCH /governance/agenda-items/:id + create-corrective-action from QA committee items |
| 🟡 | BRD-018 | Meeting attendance and minutes | Meeting.minutesText + PATCH /governance/meetings/:id/minutes; no per-member attendance record — **Gap:** attendance missing |
| 🟡 | BRD-019 | Restricted executive reports | role-gated /reports and /decisions; no restricted-executive report class |
| 🔴 | BRD-020 | Board-document access history | file-access-log exists for course files only; no board-document access history |
| 🟡 | BRD-021 | Aggregate-only data boundary (no student-level or transaction-level access) | BOARD_MEMBER limited by route role lists to /governance, /decisions, summaries; no dedicated aggregate-only enforcement rule — **Gap:** dedicated rule missing |

### Executive (Principal and Deputy Principal) — `DIR-###` (PRINCIPAL)  🔵16 🟡10 🔴2 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | DIR-001 | Institutional performance dashboard | /command-centre (8 live counts + at-risk) + insights /kpis + institutional-analytics; AdminCommandCentre, AdminInstitutionalAnalytics |
| 🟡 | DIR-002 | Admissions and enrolment trends | command-centre pending applications + insights status-lifecycle; no admissions/enrolment trend series — **Gap:** trend series missing |
| 🟡 | DIR-003 | Programme delivery overview | course-delivery + curriculum-reports + CRS014 delivery mode; no single programme delivery overview for executives |
| 🟡 | DIR-004 | Student progression and retention | insights status-lifecycle + at-risk + command-centre at-risk list; no retention/progression rates view |
| 🔵 | DIR-005 | Staffing and trainer workload | /registry-trn/workload (+department) trainer-workload-service; AdminTrainingOffice |
| 🔵 | DIR-006 | Financial performance summaries | /insights/finance-dashboard, /finance-report, /procurement/revenue-trend, /summary, /programme-economics; AdminFinancialPlanning, AdminProcurement |
| 🟡 | DIR-007 | Budget utilization | Budget model + /budgets approvals, procurement expenses and cashflow forecast; no budget-versus-actual utilisation report |
| 🔵 | DIR-008 | Procurement approvals | A1 green kept: /procurement/purchase-orders (+status), suppliers, expenses; AdminProcurement |
| 🔵 | DIR-009 | Academic performance | analytics-compare (cohorts/courses/thresholds), insights course-performance, GRD028/029; AdminAcademicStatistics |
| 🔵 | DIR-010 | Quality-assurance findings | /compliance/audits findings + DASH010 + QA025/QA030; AdminInternalAudits |
| 🔵 | DIR-011 | Accreditation readiness | /compliance/gap-analysis, /inspection-pack, institutional-accreditation, REG027-029; AdminCompliance |
| 🔵 | DIR-012 | Student support and complaint trends | /compliance/complaints-analytics + /insights/support + DASH009 learning-support dashboard |
| 🔵 | DIR-013 | Attendance and engagement | ATT025 attendance analytics, RPT009 attendance reports, registry-attendance |
| 🔵 | DIR-014 | Industrial attachment outcomes | /insights/attachments + /attachment-completion + workplace-assignments |
| 🟡 | DIR-015 | Risks and incidents | /compliance/risks, command-centre integrity cases, /insights/exam-incidents, REL020 incident rollback; no unified executive risk-and-incident view |
| 🟡 | DIR-016 | Regulatory reporting deadlines | /regulatory-reports batches + templates (AdminRegulatoryReports); no deadline calendar for returns — **Gap:** deadline tracker missing |
| 🟡 | DIR-017 | Staff performance and development | trainer-development (CPD) + /compliance/trainer-compliance; no staff performance review model |
| 🟡 | DIR-018 | Policy approval workflows | workflows engine (definitions/instances/act) + PolicyDocument.approvedById; no policy-specific approval chain |
| 🔵 | DIR-019 | Institutional action plans | FDB017 + QA017 improvement plans + /compliance/corrective-actions + qa-committee action items |
| 🔵 | DIR-020 | Management review | A1 green kept: ManagementReview + /compliance/management-reviews |
| 🔵 | DIR-021 | Executive decisions | A1 green kept: ExecutiveDecision + /decisions; AdminDecisionCentre |
| 🔵 | DIR-022 | Delegated approvals | ACL015 access-delegation-service (/access-ops delegations) + workflows instances act (mine-to-act) |
| 🔵 | DIR-023 | Service availability | PERF023 availability monitoring (/registry-perf39) + /ops/health |
| 🟡 | DIR-024 | Institutional performance against targets | analytics-compare thresholds (PUT /thresholds) and KPIs; no institution target-setting — **Gap:** targets missing |
| 🟡 | DIR-025 | Delegation limits configuration | ACL011 scoped admin grants + area-delegation-service + delegated-administration-service; no explicit delegation-limit rules — **Gap:** limits missing |
| 🔴 | DIR-026 | Approval thresholds configuration | WorkflowDefinition has stages only; no amount or value thresholds found |
| 🔴 | DIR-027 | Principal-versus-deputy permission differentiation | PRINCIPAL and DEPUTY_PRINCIPAL are separate roles but share route role lists; no differentiated permissions found |
| 🔵 | DIR-028 | Executive separation-of-duties enforcement | ACL012 dutyConflict + requester cannot approve own grant; workflow self-approval checks |

### Registry — `RGT-###` (REGISTRAR)  🔵29 🟡3 🔴0 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | RGT-001 | Applicant-to-student record conversion | A1 green kept: applications PATCH /:id/decision converts accepted applicant to student; AdminAdmissions |
| 🔵 | RGT-002 | Admission and registration records | /applications + /registry/programme-registration, /course-registration (+bulk), enrolment-ops history; AdminRegistry desks (rgs65) |
| 🔵 | RGT-003 | Student identity and registration numbers | student number issuance + /credentials/verify-student/:studentNumber + IAM033 identity matching |
| 🔵 | RGT-004 | Academic programme and cohort assignment | /registry/programme-registration + enrolment-ops allocation (members, summary, cohort PUT); rgs65, enr64 desks |
| 🔵 | RGT-005 | Course and unit registration | A1 green kept: /registry/course-registration, /me/register-unit(s), ENR004/ENR010/ENR015 |
| 🔵 | RGT-006 | Registration validation | A1 green kept: ENR010/CRS043 prerequisite validation, /me/register-unit validation |
| 🔵 | RGT-007 | Student status changes | /registry/record-changes (transfer, exemption, deferment, withdrawal, readmission) updates academicStatus and emits VBL status event; enrolment-ops /status |
| 🔵 | RGT-008 | Deferrals and resumptions | AcademicRecordChange types deferment and readmission via POST /registry/record-changes (audited, effective date) |
| 🔵 | RGT-009 | Transfers and credit-transfer decisions | A1 green kept: transfer/exemption record changes + credit-transfer router + enrolment-ops /transfer |
| 🔵 | RGT-010 | Academic progression | A1 green kept: /registry/progression-rules, academic-standing, ANA026 progression reports, PATH002/009 |
| 🔵 | RGT-011 | Student record corrections | PRV014 data correction requests (/insights/data-requests/:id/correction), ATT004 attendance corrections, /registry/record-changes |
| 🟡 | RGT-012 | Record-change approvals | record-changes are applied directly with approvedById = the registrar; second-person approval exists for results amendment (ResultsAmendmentRequest) and config changes but not for registry record changes — **Gap:** maker-checker for record changes missing |
| 🔵 | RGT-013 | Transcript requests and controlled issuance | A1 green kept: /credentials/transcripts (issue, history, revoke), CER024/CER025 |
| 🔵 | RGT-014 | Official letters | A1 green kept: /credentials/letters (issue, mine, request) |
| 🔵 | RGT-015 | Graduation eligibility | A1 green kept: /graduation list/:programmeId, /me/graduation-status, ENR009 eligibility |
| 🔵 | RGT-016 | Graduation clearance coordination | A1 green kept: /graduation/:studentId/issue-clearance + clearance-history; /finance clearance |
| 🔵 | RGT-017 | Academic calendars and examination schedules | A1 green kept: academic calendar (semesters router), CAL005/CAL021, exam schedules |
| 🔵 | RGT-018 | Official timetable administration | A1 green kept: official timetable (calendar admin + registry-cal40) |
| 🔵 | RGT-019 | Results approval workflows | A1 green kept: /results-approval chain (submit, advance, finalize), GRD016/QA011 |
| 🔵 | RGT-020 | Academic-board records | A1 green kept: /governance/academic-board/ratify-graduation + examination-board ratify |
| 🔵 | RGT-021 | Award and qualification registers | A1 green kept: /registry/qualification-register + awarding-bodies; AdminQualificationRegister |
| 🔵 | RGT-022 | Appeals and remarking records | A1 green kept: /appeals + APL012 decision records + GRD044 result-review requests |
| 🔵 | RGT-023 | Student document verification | /applications PATCH documents/:docId/verify, /credentials/verify/:documentId, CER011 verification pages |
| 🔵 | RGT-024 | Data-quality checks | GOV005 data quality rules + RPT022 data-quality reports + DATA017 duplicate detection |
| 🔵 | RGT-025 | Records retention | /registry/records-archive + retention-schedule (A15) + retention-enforcement-service (/registry-prv38) + /insights/retention (purge) |
| 🔵 | RGT-026 | Student-record access history | A1 green kept: /insights/record-access, enrolment-ops /access-log and /audit-access, ATT010/ATT016 |
| 🔵 | RGT-027 | Regulatory returns and evidence | /regulatory-reports batches, templates, KNQA qualification outcomes; AdminRegulatoryReports |
| 🔵 | RGT-028 | Secure record exports | data-export + export-authorization-service (GOV38) + DATA023 + audit; AdminDataExport |
| 🔵 | RGT-029 | Duplicate identity detection with human review | IAM032 duplicate-account detection + DATA017 duplicate detection with review queue |
| 🟡 | RGT-030 | Historical student-record reconciliation | enrolment-ops /reconciliation + DATA035 migration reconciliation + ATT018; no historical student-record reconciliation |
| 🟡 | RGT-031 | Versioned reason-coded academic record changes | AcademicRecordChange (typed, effective date, detail) + GRD021 grade history + GRD022; changes are not versioned snapshots and reason is free text |
| 🔵 | RGT-032 | Published-grade and issued-qualification immutability | GRD038 finalization + GRD039 grade locking after approval + credential revoke-not-edit (/credentials/*/revoke) |

### Finance — `FIN-###` (FINANCE_OFFICER)  🔵0 🟡0 🔴0 🟤37

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟤 | FIN-001 | Fee structures and versioning | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. FeeStructureItem (programme, semester, item, Decimal amount) and invoice generation; no effective-dated versions of a fee structure — **Gap:** versioning missing |
| 🟤 | FIN-002 | Student invoices | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: Invoice + InvoiceLineItem, /finance/invoices, /invoices/mine |
| 🟤 | FIN-003 | Invoice adjustments and credit notes | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. PATCH /finance/payments/:id/reverse and invoice line items; no credit-note or invoice-adjustment record — **Gap:** credit notes missing |
| 🟤 | FIN-004 | Receivables | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /finance/accounts-receivable |
| 🟤 | FIN-005 | Payment allocations | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. Payment linked to an invoice, installment items payable (PATCH installment-plans/items/:id/pay); no split allocation of one payment across invoices — **Gap:** split allocation missing |
| 🟤 | FIN-006 | M-Pesa reconciliation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. PendingMpesaPush + POST /finance/mpesa/stk-push + GET /finance/reconciliation + POST /insights/reconcile-invoices; no statement-level M-Pesa matching — **Gap:** statement matching missing |
| 🟤 | FIN-007 | Card-payment reconciliation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. Stripe webhook with signature check (card-gateway) + /finance/reconciliation; no card settlement reconciliation — **Gap:** settlement matching missing |
| 🟤 | FIN-008 | Receipts and receipt verification | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. Receipt model, POST /finance/receipts/:paymentId, GET /receipts/mine; public receipt verification not found — **Gap:** verification missing |
| 🟤 | FIN-009 | Refund requests and approvals | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: RefundRequest, POST /finance/refunds, PATCH /refunds/:id/decide, /refunds/pending |
| 🟤 | FIN-010 | Installment plans | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: InstallmentPlan + schedule items, /finance/installment-plans |
| 🟤 | FIN-011 | Scholarships and bursaries | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. Scholarship model (scholarship/sponsorship/discount, approvedBy) + scholarshipsRouter in finance-support; no application and award workflow — **Gap:** application workflow missing |
| 🟤 | FIN-012 | Sponsored-student accounts | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. Scholarship type sponsorship + DASH011 guardian/sponsor summary (guardian-sponsor-summary-service); no sponsor account/billing — **Gap:** sponsor billing missing |
| 🟤 | FIN-013 | Financial holds and authorized releases | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: FinancialHold, POST /finance/holds, PATCH /holds/:id/release, /clearance/:studentId |
| 🟤 | FIN-014 | Budget planning | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: Budget + POST /budgets; AdminBudgets |
| 🟤 | FIN-015 | Budget approval workflows | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: PATCH /budgets/:id/submit and /decide; submitter cannot approve |
| 🟤 | FIN-016 | Expenditure commitments | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. Expense (pay status) + PurchaseOrder status; no commitment/encumbrance against budget — **Gap:** commitments missing |
| 🟤 | FIN-017 | Procurement and purchase orders | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /procurement/purchase-orders (+status) |
| 🟤 | FIN-018 | Supplier records | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /procurement/suppliers |
| 🟤 | FIN-019 | Accounts payable and receivable | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /procurement/accounts-payable and /finance/accounts-receivable |
| 🟤 | FIN-020 | Cash-flow forecasts | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /procurement/cashflow-forecast |
| 🟤 | FIN-021 | Financial period management | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. ReportPeriod is for reports only (code, dates, isCurrent); no fiscal period with open/closed state |
| 🟤 | FIN-022 | General ledger | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /ledger/entries, /accounts, JournalEntry/JournalLine |
| 🟤 | FIN-023 | Chart of accounts | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: ChartOfAccount + /ledger/accounts |
| 🟤 | FIN-024 | Double-entry journal posting | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: JournalEntry/JournalLine double-entry posting |
| 🟤 | FIN-025 | Bank and payment-gateway reconciliation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. /finance/reconciliation + invoice-reconcile + data-reconciliation-service; no bank statement import — **Gap:** bank statement import missing |
| 🟤 | FIN-026 | Trial balance | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /ledger/trial-balance |
| 🟤 | FIN-027 | Income and expenditure reports | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. /insights/finance-report + /procurement/summary + programme-economics; no income and expenditure statement — **Gap:** statement missing |
| 🟤 | FIN-028 | Financial statements | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. trial balance + /ledger/export.csv; no balance sheet or income statement — **Gap:** statements missing |
| 🟤 | FIN-029 | Outstanding-balance analysis | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: outstanding balances in accounts-receivable + /insights/finance-dashboard |
| 🟤 | FIN-030 | Fee-policy administration | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. enrolment-ops /policy (access hold policy) + finance reminders/holds; no fee-policy admin (late fees, waivers) |
| 🟤 | FIN-031 | Financial audit trails | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: GET /ledger/audit-trail + auditLog on payments, refunds, reversals |
| 🟤 | FIN-032 | Reversal workflows | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. PATCH /finance/payments/:id/reverse (audited); no journal reversal workflow or approval — **Gap:** journal reversal missing |
| 🟤 | FIN-033 | Segregation-of-duties checks | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. budget submitter != approver, refund decision recorded, ACL012 dutyConflict; no cross-finance maker-checker check |
| 🟤 | FIN-034 | Period-close procedures | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. no period-close procedure found |
| 🟤 | FIN-035 | Financial export controls | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. /ledger/export.csv role-gated + data-export export-authorization-service; finance exports not individually authorised |
| 🟤 | FIN-036 | Integer-minor-unit or decimal money representation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. Decimal(10,2) amounts on Invoice, Payment, FeeStructureItem, Scholarship |
| 🟤 | FIN-037 | Authenticated idempotent payment callbacks reconciled to provider evidence | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. Stripe signature verification + idempotent() middleware + IdempotencyRecord + A45IntgPaymentEvent; M-Pesa callback authentication not confirmed — **Gap:** M-Pesa callback not confirmed |

### Accounting — `ACT-###` (ACCOUNTANT)  🔵0 🟡0 🔴0 🟤23

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟤 | ACT-001 | Chart-of-account maintenance subject to authorization | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. POST /ledger/accounts restricted to FINANCE_OFFICER/SUPER_ADMIN (ChartOfAccount unique code, typed accounts); AdminLedger |
| 🟤 | ACT-002 | Journal preparation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. POST /ledger/entries posts balanced lines directly (AdminLedger); no draft/prepared state — **Gap:** draft stage missing |
| 🟤 | ACT-003 | Journal approval and posting | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. journal posting exists (postJournalEntryLines, system-posted from payments/expenses); no separate approval before posting — **Gap:** approval step missing |
| 🟤 | ACT-004 | Double-entry validation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: UnbalancedEntryError, balanced-lines check on POST /ledger/entries |
| 🟤 | ACT-005 | General-ledger inquiry | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: GET /ledger/entries + /accounts; AdminLedger |
| 🟤 | ACT-006 | Trial balance | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: GET /ledger/trial-balance |
| 🟤 | ACT-007 | Bank reconciliation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. no bank statement import or bank reconciliation found |
| 🟤 | ACT-008 | Payment-gateway settlement reconciliation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. no gateway settlement reconciliation found (only payment-to-invoice /finance/reconciliation) |
| 🟤 | ACT-009 | Receipt and refund verification | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. Receipt + RefundRequest decision records; no accountant verification step |
| 🟤 | ACT-010 | Accounts payable | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /procurement/accounts-payable; AdminReceivablePayable |
| 🟤 | ACT-011 | Accounts receivable | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /finance/accounts-receivable |
| 🟤 | ACT-012 | Supplier statement reconciliation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. suppliers and AP exist; no supplier statement reconciliation |
| 🟤 | ACT-013 | Expense categorization | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. Expense records and ChartOfAccount types (asset/liability/equity/revenue/expense); no expense categorisation rules |
| 🟤 | ACT-014 | Accruals and adjustments | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. no accrual or adjustment journals found |
| 🟤 | ACT-015 | Financial period close | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. no financial period close found (ReportPeriod is reporting only) |
| 🟤 | ACT-016 | Suspense-account monitoring | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. no suspense account monitoring found |
| 🟤 | ACT-017 | Unreconciled transaction queues | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. no unreconciled transaction queue found |
| 🟤 | ACT-018 | Duplicate transaction detection | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. idempotent() middleware + IdempotencyRecord prevent duplicate payment posting; no duplicate-transaction detection report |
| 🟤 | ACT-019 | Audit evidence preparation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. /audit-packs + /ledger/export.csv + /ledger/audit-trail; no finance-specific audit evidence pack |
| 🟤 | ACT-020 | Financial statement preparation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. trial balance + CSV export; no financial statements |
| 🟤 | ACT-021 | Financial export controls | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. role-gated /ledger/export.csv; export-authorization-service covers data-export not finance exports |
| 🟤 | ACT-022 | Posting and reversal history | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: GET /ledger/audit-trail, payment reversal audit entries |
| 🟤 | ACT-023 | Maker-checker-reconciler segregation enforcement | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. no maker-checker-reconciler role separation found |

### ICT Operations — `ICT-###` (ICT_ADMIN)  🔵28 🟡4 🔴0 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | ICT-001 | Application and API health | /api/health, /ready, /ops/health/deps, LMS022 apm-service, ADM022 health dashboard; AdminOperations |
| 🔵 | ICT-002 | Database connectivity and health | ADM022 databaseMs, PERF019 capacity, PERF024 slow-query-service (/registry-perf39) — **Gap:** PERF019/024 untested without live DB |
| 🔵 | ICT-003 | Background-job status | ADM023 + PERF009 job queues (ScheduledJobRun); AdminOperations |
| 🔵 | ICT-004 | Integration health | A1 green kept: integration health (/integration/v1/health, RPT019); AdminIntegrations |
| 🔵 | ICT-005 | Service error rates | error-rate-alert-service + slo-monitor-service (/registry-perf39) + LMS022 APM percentiles |
| 🔵 | ICT-006 | Performance and availability | PERF023 availability monitoring + slo-monitor-service + admin-overview performance panel |
| 🔵 | ICT-007 | Failed authentication patterns | A1 green kept: SEC024 auth event logging, IAM025/IAM026/IAM027, /security-events (suspicious, mine) |
| 🔵 | ICT-008 | Suspicious access events | IAM025 suspicious login detection + /security-events/suspicious + SEC057 alerts |
| 🔵 | ICT-009 | Account lockouts | IAM026 account lockout and recovery + login-throttle + SEC016 brute-force protection |
| 🔵 | ICT-010 | Vulnerability and dependency reports | SEC031 dependency-report parser + SEC034 penetration-testing support (/registry-sec36) — **Gap:** no npm audit run in sandbox |
| 🔵 | ICT-011 | Configuration validation | SEC054 evaluateSecurityConfig (GET /ops/security-config, no secret values) + DEV026 + REL017 |
| 🟡 | ICT-012 | TLS and domain configuration status | SEC054 config validation covers security settings; no TLS certificate or domain status check found — **Gap:** TLS/domain check missing |
| 🔵 | ICT-013 | Backup job results | BKP register: database-backup-job-service + backup-monitoring-dashboard-service (/registry-bkp39); AdminBackupSchedulesDesk |
| 🔵 | ICT-014 | Restore-test results | /registry-tst46/backup-restoration (runs, status) + post-recovery-reconciliation-service |
| 🔵 | ICT-015 | Disaster-recovery readiness | BKP010/BKP016 + TST037 + /registry-tst46/disaster-recovery status |
| 🔵 | ICT-016 | Incident response | SEC029 incident-response-workflow-service (state machine, SLA sweep) + REL020 incident rollback |
| 🟡 | ICT-017 | Security patch tracking | SEC031 dependency vulnerability report import; no patch-level tracking or deployment of fixes — **Gap:** patch tracker missing |
| 🔵 | ICT-018 | User provisioning support | IAM043/IAM011 account provisioning + registry-iam temp-accounts + AdminUsers |
| 🔵 | ICT-019 | Session and token management | SEC055 session timeout + IAM023 administrator session revocation + /auth/logout-all |
| 🔵 | ICT-020 | API-key lifecycle | A1 green kept: /security/api-keys (revoke, lastUsedAt) + /integration/v1/credentials/rotate |
| 🟡 | ICT-021 | Secrets rotation reminders | SEC021 key rotation + /registry-rel41/secrets register/drift + INTG050 rotation; no scheduled rotation reminders — **Gap:** reminders missing |
| 🔵 | ICT-022 | Integration credential rotation | INTG050 /integration/v1/credentials/rotate; AdminCredentialsDesk |
| 🔵 | ICT-023 | Rate-limit monitoring | PERF013 rate limits + /registry-sec37/abuse and /dos + role-rate-limit-service |
| 🔵 | ICT-024 | File-upload security | SEC013 file-upload security (allow-list, caps, sha256, private storage) + TST016 |
| 🔵 | ICT-025 | Storage capacity | PERF020 storage-capacity-service (/registry-perf39) |
| 🔵 | ICT-026 | Logging and alerting | LMS020 structured logging + SEC024 + SEC057 alerts + observability middleware |
| 🔵 | ICT-027 | Database migration status | REL007 migration deployment + scripts/compare-schema-db.py + registry-rel41 maintenance — **Gap:** REL007 untested without DB |
| 🔵 | ICT-028 | Deployment change history | /registry-lms38/deployments (current/compare) + registry-dev44 releases |
| 🔵 | ICT-029 | Access-review evidence | /access-review (A19) + REG027 access-control evidence + registry-reg37 |
| 🔵 | ICT-030 | Technical service tickets | SUP018 technical-support referrals + /support-workflow + /support |
| 🔵 | ICT-031 | Disaster-recovery runbooks | BKP010 disaster recovery procedures + /registry-bkp39 + TST037 |
| 🟡 | ICT-032 | Secret and hash redaction from dashboards | SEC054 returns no secret values; /registry-sec37/fields masked reads; no blanket hash/secret redaction rule for all dashboards — **Gap:** blanket rule missing |

### Quality Assurance — `QMS-###` (QA_OFFICER)  🔵25 🟡7 🔴1 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | QMS-001 | Quality-management system | /compliance (qms-overview, quality-standards, iqa-reviews) + quality-reviews router + registry-qa (46 routes); AdminCompliance, QaGovernance |
| 🟡 | QMS-002 | Quality objectives | registry-sec36 objectives (create/approve) exists for security objectives; RPT026 quality-improvement reports; no institution-wide quality objectives register — **Gap:** general objectives missing |
| 🔵 | QMS-003 | Institutional self-assessment | /compliance/gap-analysis + /compliance/iqa-reviews + RPT026; AdminCompliance |
| 🔵 | QMS-004 | Programme approval and review | CMP021/QA002 curriculum approval workflows, /curriculum/programmes/:id/route-for-approval, /compliance/programme-reviews |
| 🔵 | QMS-005 | Curriculum and competency coverage | CMP024 unit coverage dashboards, CMP025 outcome coverage, CMP026 competency completion reports |
| 🔵 | QMS-006 | Trainer qualifications and evidence | /compliance/trainer-compliance (licence/qualification) + trainers licence expiry + QA register; AdminTrainers and AdminQaGovernance |
| 🟡 | QMS-007 | Training delivery reviews | quality-reviews (subjects incl. courses/units) and registry-qa reviews; no dedicated training-delivery observation review |
| 🔵 | QMS-008 | Student feedback | A1 green kept: course feedback + FDB register + APL018 |
| 🔵 | QMS-009 | Trainer evaluation | A1 green kept: FDB003 trainer feedback forms, CRS041 course evaluation, TRN044 self-evaluation |
| 🔵 | QMS-010 | Assessment quality reviews | QA005 assessment quality review, QA006 paper moderation, QA010 competency assessment moderation |
| 🔵 | QMS-011 | Internal moderation | A1 green kept: QA008/QA009 moderation and rubric review, registry-qa assessments |
| 🔵 | QMS-012 | External moderation coordination | A1 green kept: external examiner router (/examiner) + registry-ext (EXT register, 44 routes) |
| 🟡 | QMS-013 | Results-quality checks | grade-reconciliation-service + QA011 grade approval + exam-ops; no results-quality check report |
| 🔵 | QMS-014 | Complaints and appeals trends | /compliance/complaints-analytics + APL018 appeal reporting |
| 🔵 | QMS-015 | Internal audit planning | A1 green kept: InternalAudit scheduling /compliance/audits; AdminInternalAudits |
| 🔵 | QMS-016 | Audit findings | A1 green kept: AuditFinding via /compliance/audits/:id/findings |
| 🔵 | QMS-017 | Corrective and preventive actions | A1 green kept: /compliance/corrective-actions, REG024/QA018, quality-reviews corrective-actions |
| 🔴 | QMS-018 | Root-cause analysis | CorrectiveAction has description/status/evidence only; no root-cause analysis fields or tool |
| 🔵 | QMS-019 | Evidence management | /compliance/requirements/:id/evidence (+history, versioned file) + QualityEvidence + QA019 repository |
| 🟡 | QMS-020 | Policy and procedure review | policy-documents (version, approvedBy) + QA014 integrity policy review; no general policy review cycle |
| 🔵 | QMS-021 | Accreditation requirements | A1 green kept: ComplianceRequirement + requirements/by-category + REG register |
| 🔵 | QMS-022 | Inspection preparation | A1 green kept: /compliance/inspection-pack + ACL017 read-only inspection access |
| 🔵 | QMS-023 | Management reviews | A1 green kept: ManagementReview + /compliance/management-reviews |
| 🔵 | QMS-024 | Risk registers | A1 green kept: RiskRegisterEntry /compliance/risks |
| 🔵 | QMS-025 | Improvement plans | FDB017 + QA017 course improvement action plans (CourseImprovementAction) + RPT026 |
| 🔵 | QMS-026 | Continuous improvement tracking | FDB018 feedback-to-action tracking (feedback-action-tracking-service) + RPT026 |
| 🟡 | QMS-027 | Equality, accessibility and inclusion monitoring | accessibility register (registry-acc42, RPT021 accessibility audit reports); no equality/inclusion monitoring beyond accessibility — **Gap:** equality monitoring missing |
| 🔵 | QMS-028 | Regulatory reporting | A1 green kept: /regulatory-reports + REG023/027/028/029 |
| 🟡 | QMS-029 | Audit closure verification | AuditFinding and CorrectiveAction status (verified, closed); no independent closure verification step on audits |
| 🔵 | QMS-030 | Evidence retention | REG026 retention-policy mapping (retention-policy-mapping-service) + CBA033 evidence retention |
| 🔵 | QMS-031 | Quality dashboards | DASH010 QA dashboard, QA026 review dashboard, REG025 compliance status dashboards, /quality-reviews/dashboard |
| 🔵 | QMS-032 | Versioned quality documents | PolicyDocument.version + requirement evidence version history (versionId files) + REG003 requirement version tracking |
| 🟡 | QMS-033 | Evidence record with owner, date, source, version, approval status and classification | QualityEvidence (target, title, url/file, note, addedBy, date) + ComplianceEvidenceSnapshot (hash, attested); missing owner/classification/approval-status fields on a single evidence record — **Gap:** fields missing |

### Human Resources — `HRM-###` (HR_OFFICER)  🔵11 🟡9 🔴8 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔴 | HRM-001 | Staff recruitment | no staff recruitment or vacancy model found |
| 🔴 | HRM-002 | Applicant tracking | no applicant tracking for staff found |
| 🔵 | HRM-003 | Staff onboarding | registry-onb39 administrator-onboarding (start, tick, template) + trainer-onboarding-service + staff onboarding checklists |
| 🟡 | HRM-004 | Personnel records | StaffProfile (staff number, national ID, hire date, contract type, department) and Trainer; no personnel file or documents — **Gap:** personnel file missing |
| 🟡 | HRM-005 | Employment contracts | StaffProfile.contractType only; no contract records — **Gap:** contract records missing |
| 🔵 | HRM-006 | Staff identifiers | staffNumber unique on StaffProfile and Trainer |
| 🔵 | HRM-007 | Trainer qualification records | Trainer.qualifications + tvetaLicenceNumber; AdminTrainers |
| 🔵 | HRM-008 | Trainer licensing evidence | PATCH /trainers/:id/verify-licence (TP039) with scanned certificate attachment |
| 🔵 | HRM-009 | Credential expiry alerts | /compliance/expiry-alerts preview and run (licence expiry) |
| 🔵 | HRM-010 | Staff assignments | CRS018 course manager assignment + ACL009 trainer assignment + /organization assigned-to-me |
| 🟡 | HRM-011 | Department assignments | department field on StaffProfile/Trainer and departments router; no department assignment history — **Gap:** history missing |
| 🔵 | HRM-012 | Workload allocation | /registry-trn/workload (+department) + trainer-workload-service |
| 🔴 | HRM-013 | Leave requests and approvals | no leave requests found |
| 🔴 | HRM-014 | Staff attendance | no staff attendance found |
| 🔴 | HRM-015 | Performance reviews | no staff performance reviews found |
| 🔵 | HRM-016 | Professional development | TRN048 trainer professional development (trainer-development router) |
| 🔵 | HRM-017 | CPD tracking | cpd-rules + trainer-development CPD tracking |
| 🔵 | HRM-018 | Training records | TRN048 records + PRV029 privacy training acknowledgements (registry-prv38/training) |
| 🔴 | HRM-019 | Contract renewals | no contract renewal tracking found |
| 🟡 | HRM-020 | Staff offboarding | IAM044 automated offboarding and IAM031 deactivation; no HR offboarding checklist — **Gap:** checklist missing |
| 🔵 | HRM-021 | Account deactivation coordination | IAM031 account deactivation and archival + onboarding-offboarding-service |
| 🔴 | HRM-022 | Asset-return workflows | no asset-return workflow found (inventory router tracks assets, not returns) |
| 🟡 | HRM-023 | Confidential personnel document access | StaffProfile reachable only through role-gated routes; no personnel-document access control or history — **Gap:** document access missing |
| 🟡 | HRM-024 | HR reporting | /data-export/staff.csv; no HR reports — **Gap:** HR reports missing |
| 🟡 | HRM-025 | Personnel-record correction requests | GOV007 data correction workflows (generic); not staff-specific — **Gap:** staff flow missing |
| 🟡 | HRM-026 | Retention and disposal workflows | GOV012 secure disposal and retention schedules (generic); no HR schedule — **Gap:** HR schedule missing |
| 🔴 | HRM-027 | Staff grievance routing | no staff grievance routing found |
| 🟡 | HRM-028 | Data minimisation for personnel records | GOV018 field-level sensitivity and SEC050 masking; nationalIdNo stored unmasked — **Gap:** minimisation unenforced |

### Admissions — `ADS-###` (ADMISSIONS_OFFICER)  🔵8 🟡6 🔴5 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | ADS-001 | Application intake | A1 green kept: public Admissions page + POST /applications; refNumber, programme, study mode |
| 🔵 | ADS-002 | Application validation | zod validation, KCSE fields, duplicate email/phone account check on /applications |
| 🟡 | ADS-003 | Required-document checklists | required documents (id_document, certificate, portrait_photo) enforced before admit; list is fixed, not configurable per programme — **Gap:** per-programme checklist missing |
| 🔵 | ADS-004 | Document verification | A1 green kept: PATCH /applications/:id/documents/:docId/verify; AdminAdmissions |
| 🟡 | ADS-005 | Eligibility checks | KCSE index/grade captured and KUCCPS placement import; no programme entry-requirement rule engine — **Gap:** rule engine missing |
| 🔴 | ADS-006 | Missing-information requests | no request-to-applicant for missing information; only an admit-time error |
| 🔵 | ADS-007 | Application review | A1 green kept: AdminAdmissions review queue, RPL application review (/rpl) |
| 🔵 | ADS-008 | Decision recording | A1 green kept: PATCH /applications/:id/decision with reviewedBy and decisionNote |
| 🔴 | ADS-009 | Admission offer generation | no offer letter generation for applicants found (letters are for enrolled students) |
| 🔴 | ADS-010 | Offer acceptance | no offer acceptance step found |
| 🟡 | ADS-011 | Applicant communication | applicant track by refNumber and decision notices; no template-based applicant messaging |
| 🔵 | ADS-012 | Applicant-to-student conversion | A1 green kept: admit creates Student and account from Application |
| 🟡 | ADS-013 | Duplicate-application detection | duplicate account check at admit and DATA017 duplicate detection; no duplicate-application flag at intake |
| 🟡 | ADS-014 | Admission statistics | /registry/statistics and /population-analytics; no admissions funnel stats |
| 🔴 | ADS-015 | Programme-capacity monitoring | no per-programme intake capacity found (only infrastructure capacity) |
| 🔵 | ADS-016 | Enrolment reconciliation | ENR014 enrolment reconciliation report + /enrolment-ops/reconciliation |
| 🟡 | ADS-017 | Application audit trails | reviewedById and auditLog on decisions; no dedicated application audit trail view |
| 🔵 | ADS-018 | Controlled import and export | /kuccps import/placement-results and export/intake + DATA register import/export controls |
| 🔴 | ADS-019 | Admission-decision appeals routing | appeals router covers academic results only; no admission-decision appeals |

### Examinations — `EXO-###` (EXAMINATION_OFFICER)  🔵0 🟡0 🔴0 🟤23

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟤 | EXO-001 | Assessment calendar coordination | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: EXM002 scheduling, EXM008 windows, CAL005 exam events |
| 🟤 | EXO-002 | Assessment registration | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. EXM005 examination enrolment synchronisation + EXM004 eligibility; registry-exams desks |
| 🟤 | EXO-003 | Examination-entry eligibility | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. EXM004 examination eligibility validation + EXM009 access authorisation |
| 🟤 | EXO-004 | Candidate lists | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. EXM005 enrolment sync and invigilator lists (/registry-exams/assessments/:id/invigilators); no candidate list export for the exam office — **Gap:** candidate list missing |
| 🟤 | EXO-005 | Examination schedules | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. EXM002/EXM006 scheduling and timetable display + EXM035 reassessment scheduling |
| 🟤 | EXO-006 | Examination-room or venue allocation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. invigilators are assigned but no venue or room allocation found |
| 🟤 | EXO-007 | Approved accommodation records | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. EXM022 examination accommodations (exam-accommodations router) + EXM023 additional-time approval + /registry-acc42/accommodations |
| 🟤 | EXO-008 | Assessment-material custody records | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. EXM011 paper version control, EXM041 export/print controls, EXM042 secure document storage; no custody hand-over log — **Gap:** custody log missing |
| 🟤 | EXO-009 | Assessor and verifier assignments | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. EXM020 invigilator assignment, EXM026 marking allocation, CMP017 assessor assignment, EXM029 moderation |
| 🟤 | EXO-010 | Assessment incident reporting | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: EXM018 incident reporting, INT010, CBA032 |
| 🟤 | EXO-011 | Malpractice case routing | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. INT010 integrity incident + INT016 workflows + a45 tier recipient roles (second offence to REGISTRAR) + EXM038 investigation records |
| 🟤 | EXO-012 | Results import and validation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. GRD024 grade import with validation + DATA034 migration validation |
| 🟤 | EXO-013 | Missing-results monitoring | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. /grade-ops/missing (+/:assessmentId) + GRD034 missing-assessment handling; AdminGradeOps |
| 🟤 | EXO-014 | Results moderation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: EXM029 independent moderation, GRD017, CBA024 |
| 🟤 | EXO-015 | Results-board preparation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. EXM046 examination board export + /governance/examination-board flagged-results and ratify |
| 🟤 | EXO-016 | Results approval workflows | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /results-approval chain, EXM030, GRD016 |
| 🟤 | EXO-017 | Remarking and appeal coordination | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: /appeals exam-decision, EXM034, registry-apl40 |
| 🟤 | EXO-018 | Results amendment requests | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: ResultsAmendmentRequest (second approver) + EXM033 |
| 🟤 | EXO-019 | Results publication authorization | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. A1 green kept: EXM031 publication + EXM032 withholding + /results-approval finalize |
| 🟤 | EXO-020 | Official record reconciliation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. EXM047 results synchronisation + grade-reconciliation-service + GRD041 |
| 🟤 | EXO-021 | CDACC reporting preparation | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. /regulatory-reports templates and KNQA qualification outcomes; no CDACC-specific pack |
| 🟤 | EXO-022 | Examination audit trails | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. EXM040 examination audit trails (exam-audit-trail-service) |
| 🟤 | EXO-023 | Assessment-body authority boundary notice | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Red. no assessment-body authority notice (CDACC/TVETA boundary) found in exam screens |

### Department Head — `HOD-###` (DEPARTMENT_HEAD)  🔵9 🟡7 🔴1 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | HOD-001 | Department dashboard | registry-dash40 academic-coordinator dashboard (RoleDashboardPage) + LMS003 departments + ADM012 |
| 🔵 | HOD-002 | Staff workload | /registry-trn/workload/department (AdminTrainingOffice) + TRN036 |
| 🔵 | HOD-003 | Trainer assignment | ACL009 trainer assignment-based authorisation + CRS018 course manager assignment + department/programme links (organization) |
| 🟡 | HOD-004 | Programme delivery monitoring | CRS014 delivery mode + coordinator dashboard counts; no dedicated delivery-monitoring view |
| 🔵 | HOD-005 | Unit coverage | CMP024 unit coverage dashboards + CMP025 outcome coverage |
| 🔵 | HOD-006 | Competency coverage | CMP025/CMP026 competency completion + CMP033 attainment |
| 🟡 | HOD-007 | Timetable conflict reporting | CAL019 deadline-conflict-service (/registry-cal40/deadline-conflicts); covers assessment deadlines, not timetable clashes — **Gap:** timetable clash report missing |
| 🔵 | HOD-008 | Attendance summaries | ATT015 course attendance summaries + ATT024 participation tracking |
| 🔵 | HOD-009 | At-risk student referrals | A1 green kept: WEL001/TRN030 learning-support referrals, at-risk router |
| 🟡 | HOD-010 | Assessment completion | /grade-ops/missing + STU045/CBA035 completion; no department-level completion view |
| 🔵 | HOD-011 | Results moderation | EXM029 independent moderation + GRD017 + CBA024 assessor moderation |
| 🔴 | HOD-012 | Programme resource requests | no programme resource request workflow found |
| 🟡 | HOD-013 | Staff development needs | trainer-development CPD records (TRN048); no department development-needs capture |
| 🟡 | HOD-014 | Quality findings | quality-reviews and /compliance/audits findings are institution-wide; no department-scoped view |
| 🟡 | HOD-015 | Corrective-action follow-up | REG024/QA018 corrective-action tracking; no department-scoped follow-up view |
| 🟡 | HOD-016 | Authorized departmental exports | data-export and CBA034 evidence export are role-gated; no department-scoped export |
| 🔵 | HOD-017 | Department, programme, cohort and assigned-staff scope enforcement | ACL028 row-level scopes (scopedIds) + access-scope grants by department/programme/course + ACL025 |

### Programme Coordination — `PCO-###` (PROGRAMME_COORDINATOR)  🔵5 🟡5 🔴0 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | PCO-001 | Programme dashboard | A1: academic-coordinator dashboard (registry-dash40) + QA026 |
| 🔵 | PCO-002 | Programme reviews | A1 green kept: /compliance/programme-reviews + QA registry reviews |
| 🔵 | PCO-003 | Curriculum review coordination | QA002 curriculum approval workflows + QA027 curriculum change approval + CMP021 |
| 🟡 | PCO-004 | Industrial attachment coordination | /insights/attachments and workplace-assignments; no coordinator-specific attachment desk |
| 🔵 | PCO-005 | Programme outcome reporting | QA016 learning-outcome reports + CMP026 + CMP005 |
| 🟡 | PCO-006 | Programme-level timetable conflict reporting | CAL019 deadline conflicts only |
| 🔵 | PCO-007 | Programme-level unit and competency coverage | CMP005 framework + CMP015 gap identification + CMP025 coverage |
| 🟡 | PCO-008 | Programme-level attendance summaries | ATT015 course-level summaries; no programme roll-up |
| 🟡 | PCO-009 | Programme-level at-risk referrals | at-risk router and WEL001 referrals; no programme-level roll-up |
| 🟡 | PCO-010 | Programme-level assessment completion | /grade-ops/missing + CBA035; no programme roll-up |

### Trainer Administrative Workspace — `TRO-###` (TRAINER)  🔵15 🟡7 🔴0 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | TRO-001 | Assigned-unit overview | TRN001 trainer dashboard + /trainer-self/courses + EXT004 assigned-course visibility |
| 🔵 | TRO-002 | Assigned-student roster | /trainer-self/roster/:courseId (+export.csv) |
| 🔵 | TRO-003 | Official timetable | CAL register calendar (CAL021 event sources) + TrainerCalendar |
| 🔵 | TRO-004 | Attendance records or approved attendance summaries | ATT015/ATT016 + registry-attendance + TrainerAttendance |
| 🔵 | TRO-005 | Student progression summaries | TRN028/TRN031 student progress and performance + /trainer-self/student-performance |
| 🔵 | TRO-006 | Competency-evidence review | TRN034 practical-evidence review + CBA022/CBA023 |
| 🔵 | TRO-007 | Grade-submission status | TRN023 grade submission workflows + TRN021 bulk grading |
| 🔵 | TRO-008 | Results approval status | /results-approval/course/:courseId/status + pending |
| 🔵 | TRO-009 | Workload overview | TRN036 workload overview + /trainer-self/dashboard |
| 🔵 | TRO-010 | Student intervention referrals | TRN030 + WEL001 referrals + /trainer-self/at-risk/:courseId |
| 🔵 | TRO-011 | Student-support referrals | WEL001 learning-support referrals + SUP019/SUP020 support referrals |
| 🔵 | TRO-012 | Programme announcements | CRS031 course announcements + POST /trainer-self/announcements |
| 🔵 | TRO-013 | Professional-development records | TRN048 trainer professional development (trainer-development router) |
| 🔵 | TRO-014 | CPD tracking | cpd-rules + trainer-development CPD tracking |
| 🟡 | TRO-015 | Trainer qualification status | licence and qualification data in Trainer (AdminTrainers verify-licence); no trainer self-view of qualification status |
| 🟡 | TRO-016 | Staff notices | /notices router and COM020 maintenance notices; no staff-notice audience |
| 🟡 | TRO-017 | Internal quality-review tasks | quality-reviews assignable tasks (PATCH /:id/assign); no trainer task inbox |
| 🟡 | TRO-018 | Department communications | /trainer-self/messages + announcements; no department communications channel |
| 🟡 | TRO-019 | Industrial attachment coordination where authorized | workplace-assignments router and attachment logbooks; trainer-side coordination not found |
| 🔵 | TRO-020 | Academic record correction requests | ResultsAmendmentRequest (anyone can request, second user approves) + ATT004 + GOV007 correction workflows |
| 🟡 | TRO-021 | Secure student-record access history | ATT010 attendance audit history + enrolment-ops access-log; no trainer-facing record-access history |
| 🟡 | TRO-022 | LMS hand-off link via integration contract | integration contract for VBL (integration-vbl, SSO doc); LMS hand-off from main portal not found as a screen link |

### Counselling — `CNL-###` (COUNSELLOR)  🔵8 🟡4 🔴1 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | CNL-001 | Assigned support cases | /wellbeing/counselling (handledBy, status) + /registry-wel41/barriers/queue; AdminWellbeingDesk |
| 🔵 | CNL-002 | Confidential case notes | CounsellingRequest.counsellorNote private to staff, never sent to the student + WEL009 confidentiality |
| 🔵 | CNL-003 | Appointment scheduling | WEL007 appointment scheduling (scheduledAt) + /registry-sup37/appointments (respond, cancel) |
| 🔵 | CNL-004 | Referral management | WEL006 referral to authorised services + /wellbeing/referral-services + status referred |
| 🔵 | CNL-005 | Follow-up reminders | WEL017 learning-support reminders (registry-wel41) |
| 🟡 | CNL-006 | Student support plans | WEL012 intervention tracking and WEL013 outcome reviews; no structured support-plan record — **Gap:** support plan missing |
| 🔵 | CNL-007 | Escalation workflows | WEL016 /registry-wel41/escalation (ladder, auto, resolve) |
| 🟡 | CNL-008 | Case closure | counselling status completed/referred; no closure checklist or reason |
| 🟡 | CNL-009 | Restricted case statistics | WEL019 support workload analytics (support-workload-analytics-service); not restricted to case statistics |
| 🟡 | CNL-010 | Authorized wellbeing-service reporting | WEL006/WEL010/WEL002 reports and registry-wel41 catalogue usage; no wellbeing-service report pack |
| 🔵 | CNL-011 | Access history | WEL020 /registry-wel41/audit-trail + support-confidentiality-control-service |
| 🔴 | CNL-012 | Retention and closure workflows | no case retention or closure-disposal workflow found |
| 🔵 | CNL-013 | Case-level access control | WEL009 confidentiality levels (/registry-wel41/confidentiality, clear) + ACL row-level scoping |

### Career Services — `CAR-###` (CAREER_OFFICER)  🔵3 🟡6 🔴2 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | CAR-001 | Career guidance referrals | career router (roles, cv-draft, mock-interview) + WEL001 referrals; no career-guidance referral record |
| 🟡 | CAR-002 | Career appointments | generic appointment scheduling (SUP031/WEL007); not career-specific |
| 🔵 | CAR-003 | Employer relationships | /employers (Employer, EmployerProfile, postings, placements); EmployerDashboard |
| 🟡 | CAR-004 | Career-event administration | community events (Event model); no career-event administration |
| 🔴 | CAR-005 | Graduate-outcome surveys | end-of-course surveys exist (FDB006); no graduate-outcome survey |
| 🔵 | CAR-006 | Internship and employment opportunities | /employers/postings, applications, matches (student-side matches/mine); EmployerPostings, StudentJobMatches |
| 🔵 | CAR-007 | Employability support | /career my-roles, roles/:programmeSlug, cv-draft, mock-interview |
| 🟡 | CAR-008 | CV and interview-service referrals | CV draft and mock-interview tools exist; no referral to institutional CV or interview services |
| 🟡 | CAR-009 | Placement outcomes | /insights/attachment-completion and placements; no employment-outcome tracking |
| 🔴 | CAR-010 | Career-programme evaluations | no career-programme evaluation found |
| 🟡 | CAR-011 | Authorized employment statistics | /insights placements counts; no authorised graduate-employment statistics |

### Industrial Attachment — `ATT-###` (ATTACHMENT_OFFICER)  🔵6 🟡7 🔴3 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | ATT-001 | Industrial attachment opportunities | /employers/postings (create, list); EmployerPostings |
| 🔵 | ATT-002 | Placement approvals | /employers/applications/:id/decide + postings applications; EmployerPlacements |
| 🟡 | ATT-003 | Employer verification | employers.industry-verify backend route exists; no screen (listed in NEXT_BATCH follow-ups) — **Gap:** screen missing |
| 🔵 | ATT-004 | Placement allocation | AttachmentPlacement (student, employer, dates, status) + workplace-assignments router |
| 🟡 | ATT-005 | Attachment agreements | AttachmentPlacement has no agreement or document fields; generic documents router only — **Gap:** agreement record missing |
| 🔵 | ATT-006 | Student placement records | AttachmentPlacement + /me/attachment + /employers/placements |
| 🔵 | ATT-007 | Supervisor assignments | A1 green kept: AttachmentPlacement.supervisorName + workplace-assignments |
| 🟡 | ATT-008 | Logbook review status | LogbookEntry + /me/attachment/logbook; employer sign-off route exists but no list-by-placement route (NEXT_BATCH) — **Gap:** review list missing |
| 🔵 | ATT-009 | Progress monitoring | /insights/attachments + /insights/attachment-completion + TRN028 progress monitoring |
| 🟡 | ATT-010 | Employer feedback | logbook sign-off by employer; no structured employer feedback form |
| 🔴 | ATT-011 | Workplace visit records | no workplace visit record found |
| 🔴 | ATT-012 | Incident escalation | no attachment incident escalation found (exam and security incidents only) |
| 🟡 | ATT-013 | Completion verification | /insights/attachment-completion; no formal completion verification step |
| 🟡 | ATT-014 | Attachment assessment coordination | /me/attachment/logbook and CBA workplace tasks (CBA004/CBA005); no attachment assessment coordination |
| 🔴 | ATT-015 | Evidence retention | generic retention (REG026) not applied to attachment evidence |
| 🟡 | ATT-016 | Placement outcome reports | /insights/attachments and attachment-completion; no placement outcome report |

### Library Administration — `LBR-###` (LIBRARIAN)  🔵0 🟡0 🔴0 🟤14

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟤 | LBR-001 | Resource catalogue | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB001 searchable catalogue + LIB016 categorisation + /library (28 routes) + registry-lib (75 routes); AdminLibraryDesk |
| 🟤 | LBR-002 | Metadata maintenance | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB010/011/012/013 metadata, author/publisher, edition, ISBN/DOI |
| 🟤 | LBR-003 | Resource approval | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB029 resource review and approval + QA012 learning-resource quality review |
| 🟤 | LBR-004 | Subscription management | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. LIB008 licensed database integration + licence expiry warnings (/registry-lib/licences/expiring, warn); no subscription/renewal records — **Gap:** subscription records missing |
| 🟤 | LBR-005 | License records | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB025/LIB035 + /registry-lib/resources/:id/licence + /registry-lib/licences/expiring |
| 🟤 | LBR-006 | Access entitlements | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB025 licensed-access restrictions + LIB026 resource-access-expiry-service |
| 🟤 | LBR-007 | Broken-resource reports | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB028 broken-resource reporting + POST /library/check-links |
| 🟤 | LBR-008 | Reading-list administration | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB020/021/022 personal, course and trainer-recommended reading lists + LIB044 completion tracking |
| 🟤 | LBR-009 | Copyright and license compliance | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB035 copyright and licensing notices + registry-cnt43 licence check-use + registry-dev44 licences |
| 🟤 | LBR-010 | Resource usage analytics | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB036 resource usage analytics + RPT012 learning-resource usage report |
| 🟤 | LBR-011 | Vendor integration status | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. LIB009 library API integration + generic integration health; no per-vendor status board |
| 🟤 | LBR-012 | Accessibility metadata | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB031 accessible alternatives + /registry-lib/missing-alternatives |
| 🟤 | LBR-013 | Resource retention and withdrawal | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Yellow. LIB038 version tracking and LIB026 expiry; no withdrawal or retention workflow for resources |
| 🟤 | LBR-014 | Restricted-resource administration | Developed in another module (library, finance or exams) and integrated later; not to be implemented here. Audit before reassignment: Blue. LIB025 licensed-access restrictions + LIB034 download permissions + role-gated AdminLibraryDesk |

### Student Portal Improvements — `STD-###` (STUDENT)  🔵29 🟡5 🔴1 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | STD-001 | Personal profile | A1 green kept: /me/profile (PATCH), StudentProfile page |
| 🔵 | STD-002 | Student identity and registration details | /me/whoami + student ID card (/credentials/student-id/mine) + registration number |
| 🔵 | STD-003 | Official academic record | StudentRecord page + /me/results, /me/learning-history, /self-service-2/transcript |
| 🔵 | STD-004 | Course registration | A1 green kept: /me/register-unit(s), /me/term-registration, StudentCourseRegistration |
| 🟡 | STD-005 | Registration confirmation | /me/term-registration shows registration state; no explicit confirmation slip |
| 🔵 | STD-006 | Academic calendar | A1 green kept: academic calendar + /self/calendar.ics |
| 🔵 | STD-007 | Official timetable | A1 green kept: official timetable events via calendar agenda (CAL021) |
| 🔵 | STD-008 | Student notices | /notices + /self-service-2/announcements + STU021 announcements |
| 🔵 | STD-009 | Academic progression | /me/roadmap + /self/progression + ANA026 |
| 🔵 | STD-010 | Results and transcript requests | /credentials/transcripts/mine + /credentials/letters/mine (request) + /me/results |
| 🔵 | STD-011 | Results correction requests | GRD044 result-review requests + PRV014 correction requests |
| 🔵 | STD-012 | Graduation status | A1 green kept: /me/graduation-status |
| 🔵 | STD-013 | Fees and invoices | A1 green kept: /finance/invoices/mine, /self/fee-account |
| 🔵 | STD-014 | Payment history | /me/receipts + /self/statement + /self/fee-account |
| 🔵 | STD-015 | Receipts | A1 green kept: /finance/receipts/mine |
| 🟡 | STD-016 | Installment-plan requests | installment plans can be created by finance; no student request flow — **Gap:** request flow missing |
| 🔴 | STD-017 | Scholarship applications | Scholarship records exist; no student application flow |
| 🔵 | STD-018 | Financial-clearance status | A1 green kept: /me/financial-clearance |
| 🔵 | STD-019 | Official letters | A1 green kept: /credentials/letters/mine (GET, POST) |
| 🔵 | STD-020 | Student ID verification | A1 green kept: student ID card + /credentials/verify-student |
| 🔵 | STD-021 | Industrial attachment status | /me/attachment + logbook entries |
| 🔵 | STD-022 | Support tickets | A1 green kept: /support tickets + SUP008 conversation history |
| 🔵 | STD-023 | Appeals and complaints | A1 green kept: /appeals, /complaints |
| 🔵 | STD-024 | Data-protection rights requests | A1 green kept: /self/data-requests + PRV014/PRV015/PRV016 |
| 🔵 | STD-025 | Personal data correction requests | PRV014 + SEC042 + GOV007 personal data correction workflows |
| 🔵 | STD-026 | Consent and preference management | /self-service-2/consents + COM035 + SEC040 consent management |
| 🔵 | STD-027 | Account security settings | AccountSecurity page + /security-events/mine + IAM037/IAM038 |
| 🔵 | STD-028 | Active-session visibility | IAM021/IAM022 concurrent sessions and user-initiated revocation; AccountSecurity |
| 🔵 | STD-029 | Login history | IAM024 device and login history + /security-events/mine |
| 🔵 | STD-030 | Notification preferences | COM021 notification preferences (/notifications/preferences) + CommsPreferences |
| 🔵 | STD-031 | Accessibility preferences | STU039 accessibility preferences + ACC register |
| 🟡 | STD-032 | Document requests | /documents/mine and letters request; no general document-request catalogue |
| 🟡 | STD-033 | Application for institutional services | /self-service-2/services + WEL006 referral; no generic institutional service application |
| 🟡 | STD-034 | Request-status tracking | APL016, PRV015, WEL012 status tracking in each module; no single request tracker |
| 🔵 | STD-035 | Own-record-only visibility (no internal risk notes or counselling records) | counsellorNote never sent to student, PRV006 sensitive record protection, ACL025 server-side enforcement |

### Applicant Portal — `APP-###` (APPLICANT)  🔵0 🟡4 🔴9 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | APP-001 | Application dashboard | public Admissions page with reference number after submit and document upload; no signed-in applicant dashboard (no applicant pages) — **Gap:** dashboard missing |
| 🔴 | APP-002 | Application progress | no applicant-facing progress view found |
| 🟡 | APP-003 | Required documents | DocumentUpload on Admissions (id_document, certificate, portrait_photo) lists required types |
| 🟡 | APP-004 | Document-upload status | upload confirmation per document at submission; no later status page for applicants |
| 🔴 | APP-005 | Missing-information requests | no missing-information request to applicants (admit-time error only) |
| 🔴 | APP-006 | Admission decision | decision is recorded for staff (decisionNote); no applicant-facing decision view |
| 🔴 | APP-007 | Offer acceptance | no offer acceptance step found |
| 🔴 | APP-008 | Communication preferences | COM035/SEC040 consent preferences cover signed-in students and staff, not applicants |
| 🔴 | APP-009 | Application correspondence | no applicant correspondence log found |
| 🟡 | APP-010 | Data-protection notice | public Privacy page and /settings/public notice; no acknowledgement captured at application |
| 🔴 | APP-011 | Correction requests | PRV014 correction requests are for enrolled students; none for applicants |
| 🔴 | APP-012 | Support requests | support tickets require an account; none for applicants |
| 🔴 | APP-013 | Application closure and retention notices | no application closure or retention notice found |

### Alumni Portal — `ALU-###` (ALUMNUS)  🔵0 🟡4 🔴6 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | ALU-001 | Alumni profile | ALUMNUS role and AlumniDashboard (greeting and events); no alumni profile — **Gap:** profile missing |
| 🟡 | ALU-002 | Qualification verification requests | public /credentials/verify/:documentId and verify-student pages; no alumni-initiated request workflow |
| 🟡 | ALU-003 | Transcript and document requests | /credentials/transcripts and letters are issued to students; no alumni request flow |
| 🔴 | ALU-004 | Graduate surveys | no graduate survey found |
| 🔴 | ALU-005 | Career opportunities | job postings and matches are student-facing; none for alumni |
| 🔴 | ALU-006 | Alumni communications | no alumni communications channel found |
| 🟡 | ALU-007 | Events and engagement | /community/events and clubs shown on AlumniDashboard/StudentEvents |
| 🔴 | ALU-008 | Contact-preference management | consent and communication preferences exist for students only |
| 🔴 | ALU-009 | Data correction requests | PRV014 correction requests exist for students; none for alumni |
| 🔴 | ALU-010 | Restricted alumni analytics for authorized staff | no alumni analytics found |

### Employer Portal — `EMP-###` (EMPLOYER)  🔵1 🟡7 🔴4 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | EMP-001 | Organization profile | Employer + EmployerProfile (one user per employer) and EmployerDashboard; no editable organisation profile |
| 🟡 | EMP-002 | Employer verification | competency records industry-verify route exists in backend; no employer verification screen (NEXT_BATCH follow-up) — **Gap:** screen missing |
| 🔵 | EMP-003 | Authorized placement opportunities | /employers/postings (create, list), applications decide, matches; EmployerPostings |
| 🟡 | EMP-004 | Attachment-supervisor assignments | AttachmentPlacement.supervisorName only; no supervisor assignment workflow |
| 🟡 | EMP-005 | Assigned-trainee progress where authorized | /employers/placements lists the employer's trainees; progress detail limited to logbook entries |
| 🟡 | EMP-006 | Supervisor feedback | PATCH /employers/logbook/:entryId/sign-off exists; no list-by-placement route or screen — **Gap:** screen and list route missing |
| 🟡 | EMP-007 | Attachment verification | logbook sign-off and competency industry-verify routes exist; no attachment verification screen |
| 🔴 | EMP-008 | Placement completion confirmation | no placement completion confirmation by employer found |
| 🔴 | EMP-009 | Employer communication | no employer messaging channel found |
| 🔴 | EMP-010 | Organization-user management | EmployerProfile allows one user per employer; no organisation user management |
| 🔴 | EMP-011 | Data-sharing notices and authorization | no data-sharing notice or authorisation for employers found |
| 🟡 | EMP-012 | Assigned-trainee-only access (no student register browsing) | employer routes are scoped to the employer's own postings and placements; no explicit assigned-trainee-only rule test |

### Internal Audit — `AUD-###` (AUDITOR)  🔵10 🟡6 🔴1 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | AUD-001 | Read-only audit dashboard | ACL017 read-only audit and inspection + role-scope /audit prefix for AUDITOR + AdminAuditLog, AdminInternalAudits |
| 🔵 | AUD-002 | Audit plan | A1 green kept: InternalAudit planning /compliance/audits |
| 🔵 | AUD-003 | Audit engagements | A1 green kept: InternalAudit engagements + findings |
| 🟡 | AUD-004 | Control catalogue | ComplianceRequirement + REG register act as requirements catalogue; no control catalogue with test procedures |
| 🟡 | AUD-005 | Evidence requests | QA evidence and audit-packs; no auditor evidence request workflow |
| 🟡 | AUD-006 | Evidence review | requirement evidence history/versions and QualityEvidence review; no auditor review state |
| 🔵 | AUD-007 | Findings | A1 green kept: AuditFinding POST/PATCH |
| 🔵 | AUD-008 | Risk ratings | A1 green kept: findings with severity and RiskRegisterEntry likelihood/impact |
| 🔵 | AUD-009 | Corrective actions | A1 green kept: /compliance/corrective-actions, REG024 |
| 🟡 | AUD-010 | Follow-up verification | CorrectiveAction status verified/closed; no auditor follow-up verification step |
| 🔴 | AUD-011 | Financial-control testing | no financial-control testing found |
| 🔵 | AUD-012 | Permission-review reports | /permission-audit (AdminPermissionAudit) + /access-review + ACL023 effective-permission inspection |
| 🔵 | AUD-013 | Audit-log search | ADM030 audit-log search + role-scope /audit for AUDITOR; AdminAuditLog |
| 🔵 | AUD-014 | Exportable audit evidence | /audit-packs (create, download, verify) + DATA029 audit-log export |
| 🟡 | AUD-015 | Audit report generation | audit-packs and findings exports; no generated audit report document |
| 🟡 | AUD-016 | Audit closure history | REG023 compliance review history + audit status; no audit closure history view |
| 🔵 | AUD-017 | Auditor write-prevention on audited records | AUDITOR limited to read endpoints by role lists and role-scope; ACL017 |

### Regulatory Inspection — `RIN-###` (REGULATORY_INSPECTOR)  🔵7 🟡6 🔴2 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | RIN-001 | Authorized inspection workspace | REGULATORY_INSPECTOR role (role-scope /audit, REG_READ) + ACL017 + /compliance/inspection-pack; AdminCompliance |
| 🔵 | RIN-002 | Time-limited access grants | ACL016 time-limited access grants (renew, expiring) + access-expiry-service |
| 🟡 | RIN-003 | Inspection scope | access-scope grants by scope type; no inspection scope definition record |
| 🟡 | RIN-004 | Evidence index | /compliance/inspection-pack and audit-packs list evidence; no evidence index |
| 🟡 | RIN-005 | Approved institutional documents | /compliance/policy-documents and public-status; no approved-document library for inspectors |
| 🔵 | RIN-006 | Programme and staffing compliance evidence | /compliance/trainer-compliance + programme accreditation + REG010/QA024 + inspection-pack |
| 🔵 | RIN-007 | Accreditation evidence | /compliance/institutional-accreditation + programme-accreditation + inspection-pack |
| 🔵 | RIN-008 | Quality-management evidence | REG027/028/029 evidence + ComplianceEvidenceSnapshot + QA evidence |
| 🟡 | RIN-009 | Assessment-process evidence | CBA/EXT evidence and EXM046 board export; no inspector assessment-evidence view |
| 🔴 | RIN-010 | Inspection findings | AuditFinding is internal; no inspection findings record |
| 🔴 | RIN-011 | Official responses | no official response workflow found |
| 🔵 | RIN-012 | Corrective-action tracking | A1 green kept: /compliance/corrective-actions, REG010/REG024 |
| 🟡 | RIN-013 | Evidence-access history | REG023 history and audit-packs verify; no evidence-access log for inspectors |
| 🔵 | RIN-014 | Exportable inspection packs | /audit-packs (generate, download, verify) + /compliance/inspection-pack |
| 🟡 | RIN-015 | No permanent unrestricted personal-data access | time-limited grants and role scoping; no explicit prohibition test on permanent personal-data access |

### Shared Notification Service — `NTF-###` (ALL)  🔵7 🟡3 🔴0 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | NTF-001 | In-app notifications | A1 green kept: COM001/COM033 in-app notification centre (/notifications), NotificationCentre page |
| 🟡 | NTF-002 | Email notifications where configured | COM002 email notifications built but no SMTP configured or real send ever made (register note) — **Gap:** real send unproven |
| 🔵 | NTF-003 | Delivery status | COM023 delivery-tracking-service (NotificationDelivery rows) via /registry-com |
| 🔵 | NTF-004 | Retry handling | COM024 notification-retry-service (5 min doubling, cap 6 h, 5 tries) + sweep |
| 🔵 | NTF-005 | Notification preferences | A1 green kept: COM021 preferences (/notifications/preferences) + COM029 quiet hours |
| 🔵 | NTF-006 | Approved templates | COM022 notification-template-service via /registry-com |
| 🟡 | NTF-007 | Critical security alerts | SEC057 security monitoring alerts and COM032 escalation; no dedicated critical-security-alert channel that bypasses preferences |
| 🔵 | NTF-008 | User notification history | A1 green kept: COM026 notification history + /notifications/mine |
| 🔵 | NTF-009 | Delivery-failure monitoring | COM031 bounce-handling-service (suppression list) + COM023 tracking |
| 🟡 | NTF-010 | Sensitive-detail redaction in subjects and lock-screen previews | notification bodies are written by each module; no central redaction of sensitive details in subjects or lock-screen previews — **Gap:** central redaction missing |

### Shared Support-Ticket Service — `TKT-###` (ALL)  🔵15 🟡1 🔴0 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | TKT-001 | Central ticket creation | A1 green kept: SUP002 ticket creation (/support, /support-workflow) |
| 🔵 | TKT-002 | Department routing | SUP005 support-team routing + SUP003 categorisation (support-workflow) |
| 🔵 | TKT-003 | Assignment and reassignment | SUP004 assignment + SUP011 reassignment (support-workflow) |
| 🔵 | TKT-004 | Priority and severity | SUP006 ticket priority levels (escalation raises priority) |
| 🔵 | TKT-005 | SLA configuration | SUP014 SupportSlaTarget config (PUT /support-workflow/sla) + SUP015 response-time reporting |
| 🔵 | TKT-006 | Escalation | SUP010 escalation (POST /support-workflow/tickets/:id/escalate) |
| 🔵 | TKT-007 | Internal notes with role restrictions | internal notes on tickets with staff-only visibility + SUP029 ticket privacy controls |
| 🔵 | TKT-008 | User-visible replies | SUP007 status tracking + SUP008 conversation history (student-visible replies) |
| 🔵 | TKT-009 | Attachments with safe storage | SUP009 ticket attachment uploads (media private storage) + SUP034 attachment retention |
| 🔵 | TKT-010 | Status history | ticket events history (status changes, reopened, escalated) in support-workflow |
| 🔵 | TKT-011 | Resolution codes | SUP012 ticket resolution records |
| 🔵 | TKT-012 | Reopening | SUP013 ticket reopening (14-day window, 2 reopen limit) |
| 🔵 | TKT-013 | Feedback | SUP016 student support feedback + registry-sup37 |
| 🔵 | TKT-014 | Ticket analytics | SUP035 support analytics + SUP027 workload dashboard + /support-workflow/workload |
| 🟡 | TKT-015 | Privacy-aware reporting | SUP029 ticket privacy controls + ANA035 privacy-aware aggregation; no ticket-specific suppression rule for small groups |
| 🔵 | TKT-016 | Single authoritative ticket record | A1 green kept: single Ticket record for all support types (SUP001/SUP012) |

### Shared Document and Evidence Service — `DOC-###` (ALL)  🔵11 🟡2 🔴0 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | DOC-001 | Controlled uploads | FIL001 secure uploads + media router + registry-fil/registry-fil38 |
| 🔵 | DOC-002 | File-type and size validation | FIL003 file-type validation + FIL004 size restrictions + SEC013 |
| 🟡 | DOC-003 | Malware scanning where infrastructure supports it | FIL005/SEC014 ClamAV adapter written; never run against a scanner — **Gap:** unproven against real scanner |
| 🔵 | DOC-004 | Safe file storage | SEC013 private storage, sha256, signed expiring URLs + FIL014 private file storage |
| 🔵 | DOC-005 | Access-controlled downloads | ACL027 attachment authorisation + FIL013 file access permissions + FIL016 signed links |
| 🔵 | DOC-006 | Document versioning | A1 green kept: /documents/:id/new-version + FIL011 versioning + FIL012 replacement history |
| 🔵 | DOC-007 | Document metadata | FIL010 file metadata management + documents router metadata |
| 🟡 | DOC-008 | Expiry and renewal alerts | compliance /expiry-alerts and licence warnings exist for specific records; no generic document expiry and renewal alerts |
| 🔵 | DOC-009 | Retention rules | FIL024 file retention policies (file-retention-service, hourly sweep) + REG026 mapping |
| 🔵 | DOC-010 | Legal holds | GOV011 record-legal-hold-service honoured by archival and deletion |
| 🔵 | DOC-011 | Document audit history | FIL035 file-access audit logs (file-access-log-service) + FIL012 replacement history |
| 🔵 | DOC-012 | Verified download authorization | ACL027 + FIL016/FIL017 HMAC signed expiring links |
| 🔵 | DOC-013 | No predictable public URLs for private documents | signed-url.ts HMAC tokens with expiry; media URLs minted only for owner or course members (SEC013) |

### Shared Workflow and Approval Service — `WFL-###` (ALL)  🔵1 🟡5 🔴8 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | WFL-001 | Configurable workflow definitions | A1 green kept: WorkflowDefinition/Stage + /workflows definitions (POST, PATCH active) + EXTN016 per-institution stage settings; AdminWorkflows |
| 🟡 | WFL-002 | Assigned approvers | each stage names an approverRole (not a named person or group); instances list mine-to-act — **Gap:** named approvers missing |
| 🟡 | WFL-003 | Delegation | ACL015 temporary delegated permissions (access-delegation-service) apply to access, not workflow stages — **Gap:** workflow delegation missing |
| 🔴 | WFL-004 | Approval thresholds | stages carry no amount or value thresholds |
| 🟡 | WFL-005 | Separation of duties | ACL012 duty-conflict rules and results-amendment second approver in domain flows; not enforced in the shared engine — **Gap:** engine check missing |
| 🔴 | WFL-006 | Rejection and resubmission | reject ends the instance; no resubmission path |
| 🔴 | WFL-007 | Evidence requirements | stages carry no required-evidence rule |
| 🔴 | WFL-008 | Deadline alerts | no deadline or overdue alerts on workflow instances |
| 🔴 | WFL-009 | Escalation | no workflow escalation (support escalation is separate) |
| 🟡 | WFL-010 | Immutable decision history | WorkflowStageAction rows (stage, action, actor, comment) are append-only by code; no tamper protection |
| 🔴 | WFL-011 | Workflow versioning | definitions are edited in place; no versions |
| 🔴 | WFL-012 | Authorized cancellation | status cancelled exists in the model but no cancel route |
| 🔴 | WFL-013 | Rollback or compensating actions | no rollback or compensating action support |
| 🟡 | WFL-014 | Self-approval prevention | domain flows block self-approval (ACL021, ResultsAmendmentRequest, budgets); the shared engine lets a starter with the approver role approve own instance — **Gap:** engine check missing |

### Shared Reporting Service — `RPT-###` (ALL)  🔵10 🟡2 🔴0 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | RPT-001 | Role-scoped reports | A1 green kept: role-scope prefixes + RPT030 distribution permissions + ACL003/011 scopes |
| 🔵 | RPT-002 | Date and programme filters | ANA031 date-range filtering + RPT028 report filters (course/programme) |
| 🔵 | RPT-003 | Approved export formats | RPT031 PDF + RPT032 spreadsheet + RPT033 CSV export |
| 🔵 | RPT-004 | Export authorization | export-authorization-service (GOV013) + DATA029 audit-log export for authorised users |
| 🔵 | RPT-005 | Redaction where appropriate | RPT039 data anonymisation options + ANA035 privacy-aware aggregation + anonymised export |
| 🔵 | RPT-006 | Export audit logs | RPT037 report access logging + export-authorization records |
| 🔵 | RPT-007 | Scheduled reporting | RPT029 report scheduling + RPT038 scheduled delivery (in-app notice; email unproven) |
| 🔵 | RPT-008 | Failed-export monitoring | RPT040 report-generation failure handling |
| 🔵 | RPT-009 | Report versioning | RPT036 report version history |
| 🟡 | RPT-010 | Data freshness indicators | reports show generated time; no explicit data-freshness indicator |
| 🔵 | RPT-011 | Reproducible report criteria | RPT034 saved templates store criteria + RPT035 calculation documentation |
| 🟡 | RPT-012 | Bounded report size and data minimisation | CSV exports and report limits exist per report; no global size bound or minimisation rule |

### Authorization and Identity Security — `IAM-###` (SUPER_ADMIN)  🔵31 🟡8 🔴0 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | IAM-001 | Deny-by-default authorization for protected actions | A1 authz-core deny-by-default + ACL025/ACL026 server-side enforcement + audit-routes.mjs; tests/a1-authz.test.ts |
| 🔵 | IAM-002 | Explicit permission grants | ACL011 scoped administrator grants (/access-scope/grants) + ACL015 delegations |
| 🔵 | IAM-003 | Explicit denials | RolePermission restriction overlays (/role-permissions) act as explicit denials; AdminRolePermissions |
| 🔵 | IAM-004 | Resource ownership checks | ownership checks: ACL027 file/attachment authorisation, ACL003/ACL006 course/unit permissions, own-record routes under /me |
| 🔵 | IAM-005 | Department, programme, cohort and assignment scopes | access-scope grants by department/programme/cohort/course + ACL009 assignment-based authorisation + ACL028 scopedIds |
| 🔵 | IAM-006 | Sensitive-field restrictions | GOV018 field-level sensitivity + SEC050 masking (/registry-sec37/fields masked) + PRV006 |
| 🟡 | IAM-007 | Context-aware authorization | session guard revalidates account state; no IP, device or time-of-day policy on authorisation decisions — **Gap:** context rules missing |
| 🔵 | IAM-008 | Time-limited privileged access | ACL016 time-limited access grants + ACL030 break-glass 4-hour cap |
| 🔵 | IAM-009 | Permission expiry | access-expiry-service (expiring list, renew, remind) + IAM036 temporary account expiry |
| 🔵 | IAM-010 | Access reviews | /access-review (A19) + ADM031 user access review + SEC049 data-access reviews |
| 🔵 | IAM-011 | Permission-change auditing | ACL029 privileged action logging + /permission-audit + role-permission change audit |
| 🔵 | IAM-012 | Immediate revocation or short-lived authorization caches | A1 session-guard revalidates account state with 30 s cache (AUTH_REVALIDATE_TTL_SECONDS); sessionsValidFrom on logout-all |
| 🔵 | IAM-013 | Privilege self-escalation prevention | ACL021 changes need a second person; privileged upgrades need super admin or principal; requester cannot approve own |
| 🔵 | IAM-014 | Public endpoint registry and review | scripts/audit-routes.mjs fails the build on unguarded routes; reviewed public list (ACL026) — **Gap:** list is a build-time script, not an in-app registry |
| 🔵 | IAM-015 | Unauthorized-access attempt logging and monitoring | ACL024 AccessDenial logging + unauthorizedBursts (5+ in 15 min) + /security-events |
| 🟡 | IAM-016 | RESOURCE.ACTION permission naming convention | A1 authz-core defines permission strings; routes still gate by role lists, not RESOURCE.ACTION — **Gap:** not wired into routes |
| 🔵 | IAM-017 | Password hashing review | SEC002 secure password hashing (hash-only storage, passwordHash) |
| 🔵 | IAM-018 | Password reset and recovery hardening | IAM016 secure password reset + IAM017 account recovery + account-recovery-hardening-service |
| 🔵 | IAM-019 | Temporary password handling | TempAccount + mustChangePassword + IAM036 expiry; applicant temporary passwords hashed |
| 🔵 | IAM-020 | Account verification | IAM013 email verification + IAM014 phone verification |
| 🔵 | IAM-021 | MFA for privileged users | SEC052 admin-mfa-enforcement-service + IAM018 TOTP (mfa-totp-service) + /registry-iam37/staff-mfa |
| 🟡 | IAM-022 | Step-up MFA for risk-sensitive operations | MFA is enforced at login for privileged roles; no per-operation step-up challenge found — **Gap:** step-up missing |
| 🔵 | IAM-023 | Session and token lifetime policy | SEC055 session timeout configuration + IAM020 session creation/expiry (session-timeout-service) |
| 🟡 | IAM-024 | Refresh-token handling | access tokens only with sessionsValidFrom revocation; no refresh-token flow exists — **Gap:** no refresh tokens |
| 🔵 | IAM-025 | Logout and session revocation | IAM022 user session revocation + IAM023 admin revocation + POST /auth/logout-all |
| 🔵 | IAM-026 | Password change enforcement | mustChangePassword enforcement + IAM038 password change history; ChangePassword page |
| 🔵 | IAM-027 | Brute-force protection | SEC016 brute-force protection + IAM027 login-throttle |
| 🔵 | IAM-028 | Account lockout and recovery | IAM026 account lockout and recovery policy |
| 🔵 | IAM-029 | Authentication error response hardening | SEC056 secure error messages + error-handler middleware (JSON errors, no stack traces) |
| 🟡 | IAM-030 | Inactive account handling | IAM031 deactivation and archival and IAM036 temporary expiry; no automatic inactivity sweep for ordinary accounts — **Gap:** inactivity sweep missing |
| 🔵 | IAM-031 | Staff offboarding access removal | IAM044 automated onboarding and offboarding (onboarding-offboarding-service) + IAM031 deactivation |
| 🟡 | IAM-032 | Compromised-account response | SEC020 compromised-key handling (/registry-sec37/encryption/compromised) + account suspension + logout-all; no account-compromise playbook — **Gap:** playbook missing |
| 🔵 | IAM-033 | Concurrent session policy | IAM021 concurrent session management |
| 🔵 | IAM-034 | Login notifications | IAM039 login notification settings |
| 🟡 | IAM-035 | Secure token-storage design | a44-client-crypto tests cover client-side crypto; token storage design not documented or tested — **Gap:** storage design unconfirmed |
| 🟡 | IAM-036 | JWT issuer, audience, expiry and algorithm validation | A1 pinned HS256 and expiry checks (middleware/auth.ts, jwt-secret test); issuer and audience claims not checked — **Gap:** issuer/audience missing |
| 🔵 | IAM-037 | Secret management | SEC018 secrets management + /registry-rel41/secrets register and drift |
| 🔵 | IAM-038 | Password and token log redaction | observability middleware redacts sensitive fields in logs |
| 🔵 | IAM-039 | Authorization regression test suite | tests/a1-authz.test.ts + batch71-rbac-and-notices + tst007 role-permission matrix (registry-tst45) |

### Data Protection (ODPC) — `DPR-###` (DATA_PROTECTION)  🔵31 🟡19 🔴3 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | DPR-001 | Controller and processor registration applicability assessment | applicability assessment written as docs/portal-expansion/data-protection-applicability.md; not captured in the app — **Gap:** document only |
| 🟡 | DPR-002 | DPO appointment applicability assessment | DPO applicability covered in the same document; no DPO appointment record in the app — **Gap:** document only |
| 🔵 | DPR-003 | Personal data inventory | PRV003 data inventory (/registry-prv38/inventory, inventory.csv) + GOV001 + docs/portal-expansion/data-inventory.csv |
| 🟡 | DPR-004 | Lawful-basis documentation | PRV002 data collection-purpose documentation (/registry-prv38/processing); lawful basis not a distinct field — **Gap:** lawful basis field missing |
| 🔵 | DPR-005 | Versioned privacy notices | ADM018 PrivacyPolicyVersion (versioned, effective date, publish) + PRV001 publication |
| 🔵 | DPR-006 | Evidence of notice presentation | /self-service-2/privacy-notice/acknowledge records acknowledgements |
| 🟡 | DPR-007 | Purpose-specific collection controls | PRV002 purposes per processing activity + SEC038 data minimisation; no collection-form enforcement — **Gap:** enforcement missing |
| 🔵 | DPR-008 | Consent records | SEC040 consent-service + /registry-prv38/consent + /self-service-2/consents |
| 🔵 | DPR-009 | Consent withdrawal | PRV017 consent-withdrawal-service |
| 🔵 | DPR-010 | Preference management | PRV007 student privacy settings + COM035 communication consent and preferences |
| 🔵 | DPR-011 | Data-sharing disclosures | PRV009 third-party integration disclosure + PRV008 authorised data sharing (/registry-prv38/sharing, revoke) |
| 🔵 | DPR-012 | Vendor and processor records | GOV015 processor-governance-service + SEC047 processor inventory (/registry-prv38/processors, gaps) |
| 🔵 | DPR-013 | Retention schedules | PRV010/GOV009 retention schedules (retention-schedule, /registry-prv38/retention) + PRV011 automated enforcement |
| 🔵 | DPR-014 | Data-subject access requests | DataRequest type access with dueAt + PRV015 data access requests; /self/data-requests, /insights/data-requests |
| 🔵 | DPR-015 | Data-subject correction requests | DataRequest type correction + PRV014 + SEC042 correctable fields |
| 🔵 | DPR-016 | Data-subject deletion requests | DataRequest type erasure + PRV013 lawful deletion workflow (/registry-prv38/deletion queue, decide, execute) |
| 🔵 | DPR-017 | Objection to processing requests | DataRequest type objection (DATA_REQUEST_TYPES) |
| 🔵 | DPR-018 | Restriction requests | DataRequest type restriction |
| 🔵 | DPR-019 | Data portability requests | PRV016 data portability requests + /self/data-export |
| 🟡 | DPR-020 | Identity and authority verification for requests | requests come from signed-in users; no identity or authority check for requests made on behalf of others — **Gap:** third-party verification missing |
| 🔵 | DPR-021 | Request acknowledgment and deadline tracking | DataRequest.dueAt with status index + overdue view in /insights/data-requests |
| 🟡 | DPR-022 | Lawful exemptions and restrictions | resolutionNote and rejected status can record a refusal reason; no exemption catalogue — **Gap:** exemption catalogue missing |
| 🟡 | DPR-023 | Response approval and secure delivery | handledById, resolutionNote and /self/data-export; no approval step before releasing a response — **Gap:** approval step missing |
| 🔵 | DPR-024 | Retention-policy ownership | GOV002 data ownership assignment + GOV003 stewardship roles |
| 🔵 | DPR-025 | Record-category retention rules | retention-schedule by record category (A15) + REG026 retention-policy mapping |
| 🔵 | DPR-026 | Legal holds on records | GOV011 record-legal-hold-service honoured by archival and deletion |
| 🔵 | DPR-027 | Archival controls | PRV012 secure archival + GOV010 archival workflows |
| 🔵 | DPR-028 | Deletion approval | /registry-prv38/deletion/:id/decide + FIL026 file deletion approval |
| 🔵 | DPR-029 | Secure disposal workflow | GOV012 secure disposal workflows + deletion execute |
| 🟡 | DPR-030 | Deletion evidence | deletion execution is audited; no deletion certificate or evidence pack — **Gap:** evidence pack missing |
| 🟡 | DPR-031 | Scheduled retention reviews | retention enforcement sweep runs hourly; no scheduled review cycle owners — **Gap:** review cycle missing |
| 🟡 | DPR-032 | Backup-expiry coordination | BKP006 backup retention policies; no link between deletions and backup expiry — **Gap:** coordination missing |
| 🔴 | DPR-033 | Retention exceptions | no retention exception record found (legal hold only) |
| 🔵 | DPR-034 | DPIA workflow | SEC045 privacy-impact assessment support + PRV021 feature reviews (/registry-prv38/feature-reviews) |
| 🟡 | DPR-035 | High-risk processing flagging | processing register review (/registry-prv38/processing/:id/review); no automatic high-risk flag — **Gap:** auto flag missing |
| 🟡 | DPR-036 | DPIA risk scoring and residual risk | feature reviews record privacy review outcomes; no scoring or residual-risk calculation — **Gap:** scoring missing |
| 🟡 | DPR-037 | DPIA approval and review triggers | feature review sign-off exists; no re-review triggers — **Gap:** triggers missing |
| 🔵 | DPR-038 | Data breach incident register | PRV019 privacy incident logging + /registry-prv38/incidents (move, note, escalate) + registry-sec36 breach |
| 🟡 | DPR-039 | Breach risk and harm assessment | incidents carry severity and notes; no structured harm assessment — **Gap:** harm assessment missing |
| 🔵 | DPR-040 | 72-hour notification deadline tracking | PRV020 breach escalation + /registry-prv38/incidents-overdue + /registry-sec36/breach/deadline-check |
| 🟡 | DPR-041 | ODPC notification preparation (human-approved) | incident escalation produces internal notices; no ODPC notification template or approval — **Gap:** template missing |
| 🔴 | DPR-042 | Data-subject notification assessment | no data-subject notification assessment found |
| 🟡 | DPR-043 | Post-incident review | incident move/note states reach closure; no post-incident review record — **Gap:** review record missing |
| 🔵 | DPR-044 | Processor inventory | GOV015 + SEC047 processor inventory with gap report |
| 🟡 | DPR-045 | Vendor risk assessment | /registry-prv38/processors/gaps flags missing information; no vendor risk scoring — **Gap:** risk scoring missing |
| 🟡 | DPR-046 | Data-processing agreement records | processor records exist; no data-processing agreement fields or files — **Gap:** DPA fields missing |
| 🟡 | DPR-047 | Subprocessor records | processor records; no subprocessor relationships — **Gap:** subprocessors missing |
| 🔵 | DPR-048 | International transfer assessments | SEC048 cross-border data-transfer review |
| 🔴 | DPR-049 | Contract renewal and termination checks | no contract renewal or termination checks for processors found |
| 🔵 | DPR-050 | External-provider data minimisation (AI and cloud) | ai-privacy-controls-service + PRV022 AI data-use disclosure + PRV023 AI conversation retention + AI opt-in/out (/registry-prv38/ai) |
| 🔵 | DPR-051 | Privacy-aware analytics aggregation | ANA035 privacy-aware aggregation + PRV024/PRV025 analytics privacy |
| 🔵 | DPR-052 | Small-cell suppression in analytics | anonymity-rules (A15) small-group suppression in analytics |
| 🔵 | DPR-053 | No public leaderboards of student data | GAM optional leaderboard with leaderboard-privacy-setting-service (opt-in only) |

### Application Security Hardening — `SCR-###` (ICT_ADMIN)  🔵26 🟡5 🔴1 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🟡 | SCR-001 | IDOR and BOLA test coverage | a1-authz, batch71-rbac and tst007 role-permission matrix tests; no systematic IDOR/BOLA test per resource — **Gap:** coverage partial |
| 🔵 | SCR-002 | Input validation coverage | zod validation on routes + sanitize-input middleware + SEC011 |
| 🔵 | SCR-003 | Output encoding review | SEC012 output encoding (React escaping, sanitise-input)  |
| 🔵 | SCR-004 | Parameterized database access review | SEC004 Prisma parameterised access |
| 🔵 | SCR-005 | CSRF assessment | SEC006 /registry-sec37/csrf |
| 🔵 | SCR-006 | SSRF controls | safe-fetch library for server-side fetches |
| 🔵 | SCR-007 | Insecure direct file access prevention | ACL027 + SEC013 signed expiring URLs, private storage |
| 🔵 | SCR-008 | Malicious upload controls | SEC013 allow-list, size caps, sha256 + FIL005 scanner adapter (unrun) — **Gap:** scanner unproven |
| 🟡 | SCR-009 | Path traversal controls | a44-dev-fs path handling and storage keys by id; no dedicated traversal test — **Gap:** no test |
| 🔴 | SCR-010 | Command injection review | no command-injection review found |
| 🔵 | SCR-011 | Safe error handling | SEC056 + error-handler middleware |
| 🔵 | SCR-012 | Security headers | helmet() + SEC009 CSP (/registry-sec37/csp, csp-report) + SEC010 |
| 🔵 | SCR-013 | Strict CORS allowlists | cors with originChecker and FRONTEND_ORIGIN allowlist (index.ts) |
| 🔵 | SCR-014 | Request-size limits | raw body limits on webhooks (100kb-2mb) and default JSON limit |
| 🔵 | SCR-015 | Abuse monitoring | SEC017 abuse switch/unblock (/registry-sec37/abuse) + SEC058 dos |
| 🔵 | SCR-016 | Secret scanning | secret-scanning-service (A37 SEC) |
| 🔵 | SCR-017 | Dependency auditing | SEC031 dependency vulnerability report parser (no real report imported) — **Gap:** untested |
| 🔵 | SCR-018 | Security logging | SEC024 authentication logging + SEC025 sensitive-data access logging + security-events |
| 🔵 | SCR-019 | Sensitive-data redaction | observability redaction + SEC050 masking |
| 🔵 | SCR-020 | Encryption at rest assessment | SEC019 encryption at rest (/registry-sec37/encryption: rotate, reencrypt) |
| 🔵 | SCR-021 | Backup encryption | BKP004 encrypted backup storage (built, untested) — **Gap:** untested |
| 🔵 | SCR-022 | Restore testing | SEC036 backup restoration testing + /registry-tst46/backup-restoration |
| 🔵 | SCR-023 | Environment separation | LMS028 development and production environments + SEC051 production-data protection in test |
| 🔵 | SCR-024 | Secure configuration validation | SEC054 evaluateSecurityConfig (GET /ops/security-config) |
| 🔵 | SCR-025 | Least-privilege service accounts | SEC022 least-privilege service accounts (/registry-sec37/service-accounts) |
| 🟡 | SCR-026 | Database access restrictions | Prisma single connection role; no restriction evidence or per-service database roles — **Gap:** infrastructure item |
| 🟡 | SCR-027 | Migration review | scripts/compare-schema-db.py and migration folders; no formal migration review record — **Gap:** review record missing |
| 🔵 | SCR-028 | Production deployment checks | REL017 production configuration validation + REL007 migration deployment |
| 🔵 | SCR-029 | Webhook signature and replay protection | Stripe signature check, bounce webhook shared secret (COM031), VBL signing tests, INTG037; replay window not confirmed — **Gap:** replay window unconfirmed |
| 🔵 | SCR-030 | Payment replay and duplicate-processing protection | idempotent() middleware + IdempotencyRecord on payments |
| 🟡 | SCR-031 | Race-condition controls | finance routes use prisma.$transaction; no systematic race-condition test — **Gap:** coverage partial |
| 🔵 | SCR-032 | Unrestricted export prevention | export-authorization-service + role-gated exports |

### TVETA and TVET-CDACC Alignment — `TVC-###` (QA_OFFICER)  🔵27 🟡7 🔴0 🟤0

| | Code | Feature | Evidence / gap |
|---|---|---|---|
| 🔵 | TVC-001 | Institutional policy register | /compliance/policies + /policy-documents (versioned) + registry-lms38 policies; AdminPolicyComplianceDesk |
| 🔵 | TVC-002 | Delegated-responsibility register | REG011 responsible-person assignment (registry-reg37) |
| 🔵 | TVC-003 | Management decision records | ExecutiveDecision + /decisions + ManagementReview + meeting resolutions |
| 🔵 | TVC-004 | Staff qualification records for regulators | Trainer qualifications and licence verification + /compliance/trainer-compliance + regulatory-reports |
| 🔵 | TVC-005 | Programme and course approval evidence | curriculum versions and route-for-approval, CRS024 course approval, programme-accreditation |
| 🔵 | TVC-006 | Accreditation status tracking | InstitutionalAccreditation + programme-accreditation routers |
| 🟡 | TVC-007 | Regulatory deadline tracker | /compliance/expiry-alerts (licences, requirements) and REG requirement deadlines; no dedicated regulatory deadline calendar — **Gap:** calendar missing |
| 🔵 | TVC-008 | Institutional regulatory reporting | /regulatory-reports batches, templates, KNQA outcomes |
| 🔵 | TVC-009 | Evidence retention for inspection | REG026 retention-policy mapping + /audit-packs |
| 🔵 | TVC-010 | Quality-management documentation | /compliance/policy-documents + QA register documents + quality-standards |
| 🔵 | TVC-011 | Internal audit plans | A1 green kept: /compliance/audits planning |
| 🔵 | TVC-012 | Programme reviews | A1 green kept: /compliance/programme-reviews |
| 🔵 | TVC-013 | Trainer evaluations | A1 green kept: FDB003 trainer feedback + TRN044 + course evaluation |
| 🔵 | TVC-014 | Management review minutes | ManagementReview + Meeting.minutesText |
| 🔵 | TVC-015 | Regulatory evidence packs | /audit-packs + /compliance/inspection-pack + ComplianceEvidenceSnapshot |
| 🔵 | TVC-016 | Assessment authorization | EXM009 access authorisation + CBA017 assessor identity and authorisation + EXT002 |
| 🟡 | TVC-017 | Candidate and assessor records | CMP017 assessor assignment and invigilator lists; no candidate record list for assessment bodies — **Gap:** candidate records missing |
| 🔵 | TVC-018 | Assessment schedules | EXM002 scheduling + CBA029 practical assessment scheduling |
| 🔵 | TVC-019 | Assessment evidence traceability | CMP009 practical-evidence mapping + CBA evidence-to-criterion links |
| 🔵 | TVC-020 | Results validation | GRD024 grade import validation + grade-reconciliation-service + EXM047 |
| 🔵 | TVC-021 | Moderation records | EXM029 independent moderation + CBA024 + QA008-QA010 moderation records |
| 🔵 | TVC-022 | Results amendment history | ResultsAmendmentRequest + GRD022 grade change audit logs + GRD021 history |
| 🔵 | TVC-023 | Appeals and remarking process | /appeals + registry-apl40 + EXM034 |
| 🔵 | TVC-024 | Malpractice incident records | INT010 integrity incident + EXM038 investigation records |
| 🔵 | TVC-025 | Assessment audit trails | EXM040 examination audit trails + CBA audit history |
| 🔵 | TVC-026 | ODeL learner-support referrals | WEL001 + SUP017-SUP021 referrals |
| 🔵 | TVC-027 | ODeL accessibility requests | WEL011 accommodation requests + SUP019 + registry-acc42 |
| 🟡 | TVC-028 | ODeL programme delivery monitoring | course-delivery, analytics and ATT summaries; no ODeL-specific delivery monitoring — **Gap:** ODeL view missing |
| 🟡 | TVC-029 | ODeL technology-service incidents | SUP018 technical-support referrals + PERF/ops health; no ODeL technology incident log — **Gap:** incident log missing |
| 🟡 | TVC-030 | TVETS 05:2023 ODeL evidence mapping | compliance-mapping-service and CMP035 regulatory mapping with source exist; no TVETS 05:2023 mapping populated — **Gap:** standard mapping missing |
| 🔵 | TVC-031 | LMS integration contract and ownership boundaries | sync-contract router + /integration/v1 + docs/VBL_MAIN_PORTAL_INTEGRATION_ARCHITECTURE/API |
| 🔵 | TVC-032 | VBL integration traceability | /integration-vbl (46 routes), event catalogue doc, signing/versioning tests |
| 🟡 | TVC-033 | Finance-based LMS access policy engine (configurable by course/programme/activity) | enrolment-ops holds and /policy (PUT) + FinancialHold; no per-course/activity finance rule engine — **Gap:** rule engine missing |
| 🟡 | TVC-034 | Official timetable authoritative service for LMS and VBL | CAL020 master timetable integration; VBL consumption of an authoritative timetable not confirmed — **Gap:** VBL feed unconfirmed |

## Batch B7 update

B7 built 20 rows (QMS-007/013/020/027/029/033, CNL-006/008/009/010, ATT-003/010/011/012/014, TVC-017/028/030/033/034). **Four flipped to Done** because a form on their screen was submitted in Chromium and the backend flows pass: QMS-007, QMS-027, CNL-006, TVC-034. The other 16 stay **Partial**: backend flows pass and the screens load against the live API, but their forms were not clicked. TVC-033 has a further gap: access policies are stored, approved and simulated, but real lesson gating does not call them yet. Totals in the workbook: 449 Done, 188 Partial, 97 Other module, 0 Unbuilt. The per-workspace table above is the B1 snapshot and was not recomputed; use the workbook.
