export type PortalKind = "student" | "trainer" | "admin" | "employer" | "alumni" | "applicant";

const ALL_STAFF = [
  "SUPER_ADMIN",
  "BOARD_MEMBER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "HR_OFFICER",
  "QA_OFFICER",
  "ICT_ADMIN",
  "LIBRARIAN",
  "ADMISSIONS_OFFICER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "EXTERNAL_EXAMINER",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
] as const;

const LEADERSHIP = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "BOARD_MEMBER"] as const;
const FINANCE = ["FINANCE_OFFICER", "ACCOUNTANT"] as const;
const REGISTRY = ["REGISTRAR"] as const;
const ADMISSIONS = ["ADMISSIONS_OFFICER", "REGISTRAR"] as const;
// A18: EXTERNAL_EXAMINER is no longer here; examiners use /admin/examiner only.
const EXAMS = ["EXAMINATION_OFFICER", "REGISTRAR"] as const;
const QUALITY = ["QA_OFFICER", "REGULATORY_INSPECTOR"] as const;
const ACADEMIC_LEADS = ["DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "REGISTRAR"] as const;
const pathRoles: Record<string, readonly string[]> = {
  "/admin/dashboard": ALL_STAFF.filter((r) => r !== "COUNSELLOR"),
  "/admin/accessibility-ops": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD"],
  "/admin/my-files": ALL_STAFF,
  "/admin/my-settings": ALL_STAFF,
  "/admin/my-security": ALL_STAFF,
  "/admin/my-privacy": ALL_STAFF,
  "/admin/my-notifications": ALL_STAFF,
  "/admin/help-centre": ALL_STAFF,
  "/admin/dashboard": ALL_STAFF.filter((r) => r !== "COUNSELLOR"),
  "/admin/command-centre": [...LEADERSHIP, "SUPER_ADMIN", "ICT_ADMIN"],
  "/admin/decision-centre": [...LEADERSHIP, "SUPER_ADMIN"],
  "/admin/institutional-analytics": [...LEADERSHIP, "SUPER_ADMIN", "REGISTRAR", "QA_OFFICER"],
  "/admin/reports": [...LEADERSHIP, "SUPER_ADMIN", "REGISTRAR", "FINANCE_OFFICER", "ACCOUNTANT", "AUDITOR", "QA_OFFICER"],
  "/admin/admin-assistant": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "ICT_ADMIN"],
  "/admin/ai-governance": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"],
  "/admin/ai-operations": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"],
  "/admin/access-desk": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER", "AUDITOR", "PRINCIPAL"],
  "/admin/identity-desk": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER", "PRINCIPAL", "AUDITOR"],
  "/admin/data-desk": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER", "EXAMINATION_OFFICER", "ADMISSIONS_OFFICER", "LIBRARIAN"],
  "/admin/continuity-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "AUDITOR", "QA_OFFICER"],
  "/admin/file-governance": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL"],
  "/admin/my-files": ALL_STAFF,
  "/admin/privacy-office": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER", "AUDITOR"],
  "/admin/training-office": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "COUNSELLOR", "DEPUTY_PRINCIPAL"],
  "/admin/help-centre": ALL_STAFF,
  "/admin/help-office": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "REGISTRAR", "LIBRARIAN", "COUNSELLOR", "PRINCIPAL"],
  "/admin/wellbeing-desk": ["SUPER_ADMIN", "COUNSELLOR", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "ICT_ADMIN"],
  "/admin/examiner-office": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "EXAMINATION_OFFICER", "QA_OFFICER", "DEPUTY_PRINCIPAL", "AUDITOR"],
  "/admin/regulatory-register": ["SUPER_ADMIN", "QA_OFFICER", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR", "REGULATORY_INSPECTOR", "ICT_ADMIN"],
  "/admin/compliance-evidence": ["SUPER_ADMIN", "QA_OFFICER", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR", "REGULATORY_INSPECTOR", "ICT_ADMIN"],
  "/admin/feedback-office": ["SUPER_ADMIN", "QA_OFFICER", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "EXAMINATION_OFFICER"],
  "/admin/delivery-desk": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR"],
  "/admin/message-studio": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "EXAMINATION_OFFICER", "ADMISSIONS_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"],
  "/admin/my-security": ALL_STAFF,
  "/admin/my-privacy": ALL_STAFF,
  "/admin/my-notifications": ALL_STAFF,
  "/admin/library-desk": ["SUPER_ADMIN", "LIBRARIAN", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  "/admin/path-desk": ["SUPER_ADMIN", "QA_OFFICER", ...ACADEMIC_LEADS],
  "/admin/admissions": ["SUPER_ADMIN", ...ADMISSIONS],
  "/admin/students": ["SUPER_ADMIN", ...ADMISSIONS, ...REGISTRY, "ATTACHMENT_OFFICER"],
  "/admin/registry": ["SUPER_ADMIN", ...REGISTRY, ...ADMISSIONS, ...EXAMS, "ATTACHMENT_OFFICER"],
  "/admin/academic-calendar": ["SUPER_ADMIN", ...REGISTRY, ...ACADEMIC_LEADS, "EXAMINATION_OFFICER"],
  "/admin/timetable-admin": ["SUPER_ADMIN", ...REGISTRY, ...ACADEMIC_LEADS, "EXAMINATION_OFFICER"],
  "/admin/semesters": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", ...REGISTRY],
  "/admin/curriculum": ["SUPER_ADMIN", ...ACADEMIC_LEADS],
  "/admin/courses": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", ...ACADEMIC_LEADS, ...REGISTRY],
  "/admin/exams": ["SUPER_ADMIN", ...EXAMS, ...QUALITY],
  // A21 QA011: the approval API admits QA_OFFICER but not REGULATORY_INSPECTOR, so the page does not either
  "/admin/results-approval": ["SUPER_ADMIN", ...EXAMS, "QA_OFFICER"],
  "/admin/graduation": ["SUPER_ADMIN", ...REGISTRY, "PRINCIPAL"],
  "/admin/statistics": ["SUPER_ADMIN", ...LEADERSHIP, ...REGISTRY, ...QUALITY],
  "/admin/qualifications": ["SUPER_ADMIN", ...REGISTRY, ...QUALITY, "REGULATORY_INSPECTOR"],
  "/admin/credit-transfer": ["SUPER_ADMIN", ...REGISTRY, ...ACADEMIC_LEADS],
  "/admin/kuccps": ["SUPER_ADMIN", ...REGISTRY, ...ADMISSIONS],
  "/admin/finance": ["SUPER_ADMIN", ...FINANCE, ...LEADERSHIP],
  "/admin/ledger": ["SUPER_ADMIN", ...FINANCE, "AUDITOR"],
  "/admin/receivable-payable": ["SUPER_ADMIN", ...FINANCE, "AUDITOR"],
  "/admin/installments": ["SUPER_ADMIN", ...FINANCE],
  "/admin/budgets": ["SUPER_ADMIN", ...FINANCE, ...LEADERSHIP],
  "/admin/inventory": ["SUPER_ADMIN", ...FINANCE, "HR_OFFICER"],
  "/admin/financial-planning": ["SUPER_ADMIN", ...FINANCE, ...LEADERSHIP],
  "/admin/fee-structure": ["SUPER_ADMIN", ...FINANCE, "REGISTRAR", "ADMISSIONS_OFFICER"],
  "/admin/procurement": ["SUPER_ADMIN", ...FINANCE, "HR_OFFICER"],
  "/admin/trainers": ["SUPER_ADMIN", "HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  "/admin/staff": ["SUPER_ADMIN", "HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  "/admin/users": ["SUPER_ADMIN", "ICT_ADMIN", "HR_OFFICER"],
  "/admin/role-permissions": ["SUPER_ADMIN"],
  "/admin/settings": ["SUPER_ADMIN", "ICT_ADMIN"],
  "/admin/security": ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"],
  "/admin/operations": ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"],
  "/admin/insights": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"],
  "/admin/permission-audit": ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"],
  "/admin/audit-log": ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "REGULATORY_INSPECTOR"], // A19: inspector was allowed by the API but not the screen
  "/admin/integrations": ["SUPER_ADMIN", "ICT_ADMIN"],
  "/admin/data-export": ["SUPER_ADMIN", "REGISTRAR", "ADMISSIONS_OFFICER", "HR_OFFICER", "PROGRAMME_COORDINATOR", "EXAMINATION_OFFICER", "PRINCIPAL", "QA_OFFICER", "ICT_ADMIN", "AUDITOR"], // A19: roles with at least one export kind (finance roles had none)
  "/admin/data-import": ["SUPER_ADMIN", ...REGISTRY, ...ADMISSIONS, "PROGRAMME_COORDINATOR", "EXAMINATION_OFFICER"], // A19: matches the API matrix (ICT_ADMIN saw the page but every import returned 403)
  "/admin/documents": ["SUPER_ADMIN", "ICT_ADMIN", ...REGISTRY, ...ADMISSIONS, ...QUALITY],
  "/admin/library": ["SUPER_ADMIN", "LIBRARIAN", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  "/admin/library-admin": ["SUPER_ADMIN", "LIBRARIAN"],
  // A21 QA017/REG008: aligned to the /api/compliance gates (QA_OFFICER, PRINCIPAL, SUPER_ADMIN; inspectors read the register) — deputy principal and board member only ever saw 403s
  "/admin/compliance": ["SUPER_ADMIN", ...QUALITY, "PRINCIPAL"],
  "/admin/qa-governance": ["SUPER_ADMIN", "QA_OFFICER", "PRINCIPAL"],
  "/admin/assignment-moderation": ["SUPER_ADMIN", "QA_OFFICER", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"],
  "/admin/programme-accreditation": ["SUPER_ADMIN", ...ACADEMIC_LEADS, ...QUALITY],
  "/admin/content-catalogue": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "EXAMINATION_OFFICER"], // A26 — mirrors CONTENT_ADMIN_ROLES
  "/admin/course-evaluations": ["SUPER_ADMIN", ...QUALITY, "HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "ICT_ADMIN"],
  "/admin/internal-audits": ["SUPER_ADMIN", "AUDITOR", ...QUALITY],
  "/admin/quality-reviews": ["SUPER_ADMIN", "QA_OFFICER", "REGULATORY_INSPECTOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "EXAMINATION_OFFICER", "REGISTRAR", "AUDITOR"],
  "/admin/examiner": ["EXTERNAL_EXAMINER"],
  "/admin/examiner-desk": ["EXTERNAL_EXAMINER"],
  "/admin/examiner-evidence": ["EXTERNAL_EXAMINER", "SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "QA_OFFICER", "PRINCIPAL", "AUDITOR"], // A60 EXT010
  "/admin/my-settings": ALL_STAFF, // A60
  "/admin/performance-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "AUDITOR"], // A60 PERF
  "/admin/question-bank": ["SUPER_ADMIN", "EXAMINATION_OFFICER", "QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "EXTERNAL_EXAMINER"], // A61 QBN
  "/admin/quality-desk": ["SUPER_ADMIN", "QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "REGISTRAR", "EXTERNAL_EXAMINER"], // A61 QA
  "/admin/exam-office": ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "DEPARTMENT_HEAD"], // A61 EXM/EXO
  "/admin/testing-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"], // A62
  "/admin/authoring-studio": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A62
  "/admin/administration-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR"], // A62
  "/admin/discussion-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A62
  "/admin/developer-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"], // A62
  "/admin/release-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], // A62
  "/admin/ai-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "AUDITOR"], // A62
  "/admin/security-desk": ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"], // A61 SEC
  "/admin/data-governance": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "AUDITOR", "QA_OFFICER", "DATA_PROTECTION_OFFICER"], // A60 GOV
  "/admin/reports-hub": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER", "AUDITOR", "EXAMINATION_OFFICER"], // A60 RPT
  "/admin/export-desk": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "AUDITOR", "EXAMINATION_OFFICER", "QA_OFFICER", "PROGRAMME_COORDINATOR", "PRINCIPAL"], // A60 DATA
  "/admin/platform-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"], // A60 LMS004-LMS040
  "/admin/extensions-desk": ["SUPER_ADMIN", "ICT_ADMIN"], // A60 EXTN001-EXTN020
  "/admin/customise-desk": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A60 EXTN009-EXTN018
  "/admin/examiners": ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "QA_OFFICER"],
  "/admin/enrolment-requests": ["SUPER_ADMIN", "REGISTRAR", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"],
  "/admin/access-review": ["SUPER_ADMIN", "ICT_ADMIN"], // A19 (ADM031)
  "/admin/compliance-mapping": ["SUPER_ADMIN", "QA_OFFICER", "REGULATORY_INSPECTOR", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR"],
  "/admin/corrective-actions": ["SUPER_ADMIN", ...QUALITY, ...LEADERSHIP],
  "/admin/governance": ["SUPER_ADMIN", ...LEADERSHIP, "AUDITOR"],
  "/admin/support-analytics": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "REGISTRAR"], // A28 = insights "analytics" gate
  "/admin/record-exchange": ["SUPER_ADMIN", "REGISTRAR", "HR_OFFICER", "EXAMINATION_OFFICER", "ICT_ADMIN"], // A29 = sync-contract STAFF gate
  "/admin/integrity": ["SUPER_ADMIN", ...QUALITY, ...EXAMS, "REGISTRAR"],
  "/admin/appeals": ["SUPER_ADMIN", "FINANCE_OFFICER", ...REGISTRY, ...EXAMS, ...QUALITY],
  "/admin/quality-control": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"], // A55 same as the server DEV gate; recording a run is limited server-side to the first three
  "/admin/casework": ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "COUNSELLOR", "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A52 each queue is still limited by its own API gate
  "/admin/workplace-assignments": ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "EXAMINATION_OFFICER"],
  "/admin/analytics-compare": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "REGISTRAR", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"],
  "/admin/audit-packs": ["SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "AUDITOR", "REGULATORY_INSPECTOR", "REGISTRAR", "EXAMINATION_OFFICER", "HR_OFFICER"],
  "/admin/support-workflow": ["SUPER_ADMIN", "REGISTRAR", "COUNSELLOR", "ICT_ADMIN", "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "TRAINER", "LIBRARIAN", "EXAMINATION_OFFICER"],
  "/admin/competency-map": ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "QA_OFFICER", "EXAMINATION_OFFICER"],
  "/admin/access-scope": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"],
  "/admin/enrolment-ops": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"], // A32 ENR
  "/admin/exam-ops": ["SUPER_ADMIN", "EXAMINATION_OFFICER", "PRINCIPAL", "QA_OFFICER"], // A32 EXM
  "/admin/certificate-ops": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR"], // A32 CER
  "/admin/registry-ops": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "TRAINER", "PROGRAMME_COORDINATOR", "QA_OFFICER", "EXAMINATION_OFFICER"], // A33
  "/admin/attendance-ops": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "TRAINER", "PROGRAMME_COORDINATOR", "QA_OFFICER"], // A32 ATT
  "/admin/grade-ops": ["SUPER_ADMIN", "EXAMINATION_OFFICER", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"], // A32 GRD
  "/admin/access-ops": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"], // A32 ACL
  "/admin/institution-config": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR"],
  "/admin/rpl": ["SUPER_ADMIN", ...REGISTRY, ...ACADEMIC_LEADS],
  "/admin/complaints": ["SUPER_ADMIN", ...LEADERSHIP, "REGISTRAR", "COUNSELLOR", "QA_OFFICER"],
  "/admin/research": ["SUPER_ADMIN", ...ACADEMIC_LEADS, "PRINCIPAL"],
  "/admin/departments": ["SUPER_ADMIN", "DEPARTMENT_HEAD", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  "/admin/support-tickets": ["SUPER_ADMIN", "COUNSELLOR", "REGISTRAR", "ICT_ADMIN"],
  "/admin/counsellor-queue": ["SUPER_ADMIN", "COUNSELLOR", "REGISTRAR"], // A24: API gates are COUNSELLOR/SUPER_ADMIN (counselling) and +REGISTRAR (accommodations)
  "/admin/communication": ["SUPER_ADMIN", ...LEADERSHIP, "REGISTRAR", "ADMISSIONS_OFFICER", "HR_OFFICER"],
  "/admin/regulatory-reports": ["SUPER_ADMIN", ...QUALITY, "REGISTRAR", ...LEADERSHIP],
  "/admin/exam-security": ["SUPER_ADMIN", ...EXAMS, ...QUALITY, "ICT_ADMIN"],
  "/admin/similarity-checking": ["SUPER_ADMIN", ...EXAMS, ...QUALITY, ...ACADEMIC_LEADS],
  "/admin/knowledge-base": ["SUPER_ADMIN", "ICT_ADMIN", "LIBRARIAN", ...ACADEMIC_LEADS],
  "/admin/notifications": ALL_STAFF,
  "/admin/workflows": ["SUPER_ADMIN", ...LEADERSHIP, "REGISTRAR", "QA_OFFICER"],
  // A21 trap 1 fix: every /api/integration/v1 admin route is ICT_ADMIN / SUPER_ADMIN only, so the page is too (academic leads only ever saw 403s)
  "/admin/virtual-lab": ["SUPER_ADMIN", "ICT_ADMIN"],
  "/admin/learning-paths": ["SUPER_ADMIN", ...ACADEMIC_LEADS, "TRAINER"],
  "/admin/reliability-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL"], // A63
  "/admin/accessibility-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "AUDITOR", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "COUNSELLOR"], // A63
  "/admin/onboarding-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "HR_OFFICER"], // A63
  "/admin/integrity-desk": ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "AUDITOR", "REGULATORY_INSPECTOR"], // A63
  "/admin/support-desk": ["SUPER_ADMIN", "REGISTRAR", "STUDENT_SERVICES", "COUNSELLOR", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], // A63
  "/admin/gamification-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "DEPARTMENT_HEAD"], // A63
  "/admin/ai-trust-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A63
  "/admin/search-desk": ["SUPER_ADMIN", "ICT_ADMIN", "LIBRARIAN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A63
  "/admin/live-control": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR"], // A63
  "/admin/assignments-desk": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR"], // A64
  "/admin/mobile-ops": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A64
  "/admin/business-lab": ["SUPER_ADMIN", "ICT_ADMIN"], // A64
  "/admin/files-library": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "LIBRARIAN"], // A64
  "/admin/qa-peer-review": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "EXAMINATION_OFFICER", "EXTERNAL_EXAMINER", "AUDITOR"], // A64
  "/admin/enrolment-desk": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "ICT_ADMIN"], // A64
  "/admin/appeals-office": ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR"], // A64
  "/admin/grading-office": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR"], // A64
  "/admin/attendance-office": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A64
  "/admin/certificate-office": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "QA_OFFICER", "AUDITOR", "PROGRAMME_COORDINATOR"], // A64
  "/admin/skills-practice": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER"], // A64
  "/admin/exam-security-desk": ["SUPER_ADMIN", "EXAMINATION_OFFICER", "PRINCIPAL", "REGISTRAR", "QA_OFFICER", "AUDITOR"], // A64
  "/admin/competency-curriculum": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "EXAMINATION_OFFICER", "AUDITOR"], // A64
  "/admin/live-class-tools": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "ICT_ADMIN"], // A64
  "/admin/simulation-labs": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR"], // A64
  "/admin/exam-bank-desk": ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A65
  "/admin/library-workbench": ["SUPER_ADMIN", "LIBRARIAN", "ICT_ADMIN", "QA_OFFICER", "REGISTRAR"], // A65
  "/admin/practical-office": ["SUPER_ADMIN", "EXAMINATION_OFFICER", "QA_OFFICER", "PROGRAMME_COORDINATOR", "AUDITOR", "REGISTRAR", "PRINCIPAL"], // A65
  "/admin/feedback-quality-desk": ["SUPER_ADMIN", "QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "COUNSELLOR", "REGISTRAR", "LIBRARIAN", "AUDITOR"], // A65
  "/admin/usability-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "AUDITOR", "PROGRAMME_COORDINATOR"], // A65
  "/admin/calendar-desk": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "AUDITOR"], // A65
  "/admin/analytics-trust": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR", "REGISTRAR", "DEPARTMENT_HEAD", "ICT_ADMIN", "AUDITOR"], // A65
  "/admin/result-approval-watch-desk": ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER"], // A65
  "/admin/access-operations-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "REGISTRAR"], // A65
  "/admin/scheduled-reports-desk": ALL_STAFF, // A65
  "/admin/people-lookup-desk": ["SUPER_ADMIN", "ICT_ADMIN"], // A65
  "/admin/examiner-export-desk": ["EXTERNAL_EXAMINER"], // A65
  "/admin/examiner-trail-desk": ["SUPER_ADMIN", "QA_OFFICER", "REGISTRAR", "EXAMINATION_OFFICER", "PRINCIPAL"], // A65
  "/admin/grade-boundaries-desk": ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A65
  "/admin/regulator-returns-desk": ["SUPER_ADMIN", "REGISTRAR", "QA_OFFICER", "PRINCIPAL", "ICT_ADMIN", "DEPUTY_PRINCIPAL"], // A65
  "/admin/media-library-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A65
  "/admin/books-of-account-desk": ["SUPER_ADMIN", "FINANCE_OFFICER", "ACCOUNTANT", "PRINCIPAL"], // A65
  "/admin/kuccps-codes-desk": ["SUPER_ADMIN", "REGISTRAR", "ADMISSIONS_OFFICER"], // A65
  "/admin/support-actions-desk": ["SUPER_ADMIN", "REGISTRAR", "COUNSELLOR", "ICT_ADMIN", "QA_OFFICER"], // A65
  "/admin/exam-day-office-desk": ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER"], // A65
  "/admin/library-staff-desk": ["SUPER_ADMIN", "LIBRARIAN", "ICT_ADMIN"], // A65
  "/admin/knowledge-sources-desk": ["SUPER_ADMIN", "QA_OFFICER"], // A65
  "/admin/credentials-desk": ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER", "ICT_ADMIN"], // A65
  "/admin/institutional-oversight-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER", "AUDITOR", "EXAMINATION_OFFICER"], // A65
  "/admin/registrar-actions-desk": ["SUPER_ADMIN", "REGISTRAR", "AUDITOR"], // A65
  "/admin/policy-compliance-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], // A65
  "/admin/extension-tools-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A65
  "/admin/file-operations-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER"], // A65
  "/admin/data-ownership-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER"], // A65
  "/admin/security-scans-privacy-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], // A65
  "/admin/question-quality-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"], // A65
  "/admin/attendance-cases-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "REGISTRAR", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A65
  "/admin/quality-review-cases-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "REGISTRAR", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A65
  "/admin/path-rules-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"], // A65
  "/admin/compliance-evidence-desk": ["SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "ICT_ADMIN"], // A65
  "/admin/competency-catalogue-desk": ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "EXAMINATION_OFFICER"], // A65
  "/admin/role-dashboards-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "REGISTRAR", "QA_OFFICER", "EXAMINATION_OFFICER", "COUNSELLOR"], // A65
  "/admin/early-warning-model-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR", "REGISTRAR", "DEPARTMENT_HEAD"], // A65
  "/admin/research-office-desk": ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"], // A65
  "/admin/course-lifecycle-desk": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER"], // A65
  "/admin/content-review-desk": ["SUPER_ADMIN", "QA_OFFICER", "PROGRAMME_COORDINATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD"], // A65
  "/admin/security-resilience-desk": ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "QA_OFFICER"], // A65
  "/admin/institutional-reports-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "FINANCE_OFFICER", "QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD", "ICT_ADMIN"], // A65
  "/admin/portfolio-review-desk": ["SUPER_ADMIN", "REGISTRAR", "QA_OFFICER", "AUDITOR", "PRINCIPAL", "DEPARTMENT_HEAD"], // A65
  "/admin/proctoring-desk": ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "AUDITOR", "QA_OFFICER"], // A65
  "/admin/messages-alerts-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "AUDITOR", "QA_OFFICER"], // A65
  "/admin/backup-schedules-desk": ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "QA_OFFICER"], // A65
  "/admin/ai-oversight-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "AUDITOR"], // A65
  "/admin/certificate-office-desk": ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "QA_OFFICER"], // A65
  "/admin/learner-support-desk": ["SUPER_ADMIN", "COUNSELLOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR"], // A65
  "/admin/trainer-oversight-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "EXAMINATION_OFFICER", "REGISTRAR", "COUNSELLOR", "HR_OFFICER", "QA_OFFICER"], // A65
  "/admin/security-privacy-desk": ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "AUDITOR", "REGISTRAR", "HR_OFFICER"], // A65
  "/admin/badge-studio-desk": ["SUPER_ADMIN", "PROGRAMME_COORDINATOR"], // A66
  "/admin/path-viewer-desk": ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], // A66
  "/admin/stores-refunds-desk": ["SUPER_ADMIN", "FINANCE_OFFICER", "ACCOUNTANT", "ICT_ADMIN"], // A66
  "/admin/campus-events-desk": ["SUPER_ADMIN", "REGISTRAR"], // A66
  "/admin/audit-permissions-desk": ["SUPER_ADMIN", "AUDITOR", "QA_OFFICER", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A66
  "/admin/oral-review-desk": ["SUPER_ADMIN", "EXAMINATION_OFFICER"], // A66
  "/admin/support-queue-desk": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR"], // A66
  "/admin/privacy-register-desk": ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "REGULATORY_INSPECTOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A66
  "/admin/lifecycle-desk": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A66
  "/admin/report-hub-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER", "ICT_ADMIN", "EXAMINATION_OFFICER", "FINANCE_OFFICER"], // A66
  "/admin/export-jobs-desk": ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER", "PROGRAMME_COORDINATOR"], // A66
  "/admin/migration-check-desk": ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR"], // A66
  "/admin/assessment-snapshots-desk": ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A66
  "/admin/placement-matches-desk": ["SUPER_ADMIN", "ATTACHMENT_OFFICER", "REGISTRAR", "PROGRAMME_COORDINATOR"], // A66
  "/admin/workflow-desk": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "AUDITOR", "BOARD_MEMBER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow
  "/admin/workflow-approvals": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "AUDITOR", "BOARD_MEMBER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow
  "/admin/workflow-returned": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow
  "/admin/workflow-delegations": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "AUDITOR", "BOARD_MEMBER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow
  "/admin/workflow-designer": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow
  "/admin/approval-thresholds": ["AUDITOR", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow
  "/admin/workflow-versions": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow
  "/admin/workflow-overdue": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow
  "/admin/workflow-case": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow
  "/admin/admissions-journey-desk": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant
  "/admin/admissions-info-requests": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant
  "/admin/admissions-offers": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant
  "/admin/admissions-capacity": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant
  "/admin/admissions-appeals": ["DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant
  "/admin/admissions-corrections": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant
  "/admin/admissions-support": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant
  "/admin/admissions-retention": ["DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant
  "/admin/my-leave": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 hr
  "/admin/my-attendance": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 hr
  "/admin/my-appraisal": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 hr
  "/admin/my-grievance": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 hr
  "/admin/hr-desk": ["DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/hr-recruitment": ["DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/hr-personnel": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/hr-contracts": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/hr-leave-desk": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/hr-attendance-desk": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/hr-appraisal-desk": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/hr-offboarding": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/hr-grievances": ["HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/hr-roster": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/governance-desk": ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 governance
  "/admin/governance-objectives": ["AUDITOR", "BOARD_MEMBER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "HR_OFFICER", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 governance
  "/admin/governance-committees": ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 governance
  "/admin/governance-attendance": ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 governance
  "/admin/governance-conflicts": ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B2 governance
  "/admin/governance-packs": ["BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance
  "/admin/governance-library": ["BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance
  "/admin/governance-capabilities": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance
  "/admin/governance-security": ["AUDITOR", "ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance
  "/admin/governance-record-gate": ["AUDITOR", "ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance
  "/admin/admissions-overview": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant
  "/admin/governance-dashboard": ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance
  "/admin/hr-workforce": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr
  "/admin/workflow-performance": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow
  "/admin/applicant-notice": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant
  "/admin/doc-checklist": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant
  "/admin/eligibility-check": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant
  "/admin/applicant-duplicates": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant
  "/admin/admission-statistics": ["ADMISSIONS_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant
  "/admin/capacity-watch": ["ADMISSIONS_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant
  "/admin/applicant-audit-trail": ["ADMISSIONS_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant
  "/admin/applicant-comms": ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant
  "/admin/exec-overview": ["DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 executive
  "/admin/exec-trends": ["DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 executive
  "/admin/exec-delivery": ["DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 executive
  "/admin/exec-budget": ["DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 executive
  "/admin/exec-risks": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN", "TRAINER"], // B3 executive
  "/admin/exec-staff-performance": ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B3 executive
  "/admin/board-reports": ["ADMISSIONS_OFFICER", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 governance
  "/admin/service-requests": ["SUPER_ADMIN", "REGISTRAR", "FINANCE_OFFICER", "COUNSELLOR", "CAREER_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // B9
  "/admin/staff-notices": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "HR_OFFICER", "DEPARTMENT_HEAD", "QA_OFFICER", "COUNSELLOR", "CAREER_OFFICER", "FINANCE_OFFICER", "ADMISSIONS_OFFICER", "PROGRAMME_COORDINATOR", "ATTACHMENT_OFFICER", "ICT_ADMIN", "LIBRARIAN", "EXAMINATION_OFFICER", "ACCOUNTANT", "AUDITOR"], // B9
  "/admin/development-needs": ["SUPER_ADMIN", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "HR_OFFICER"], // B9
  "/admin/department-desk": ["SUPER_ADMIN", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR"], // B10
  "/admin/service-assurance": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "HR_OFFICER", "ICT_ADMIN", "AUDITOR", "QA_OFFICER", "COUNSELLOR"], // B12
  "/admin/identity-controls": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "AUDITOR", "QA_OFFICER"], // B12
  "/admin/assessment-evidence": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "EXAMINATION_OFFICER", "ICT_ADMIN", "AUDITOR", "QA_OFFICER", "REGULATORY_INSPECTOR"], // B12
  "/admin/career-appointments": ["SUPER_ADMIN", "CAREER_OFFICER"], // B12
  "/admin/platform-assurance": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "AUDITOR", "QA_OFFICER"], // B10
  "/admin/data-governance-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "ICT_ADMIN", "AUDITOR"], // B10
  "/admin/registry-control": ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR"], // B10
  "/admin/programme-desk": ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR"], // B10
  "/admin/career-desk": ["SUPER_ADMIN", "CAREER_OFFICER", "COUNSELLOR", "DEPUTY_PRINCIPAL", "PRINCIPAL"], // B9
  "/admin/audit-desk": ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "HR_OFFICER", "DEPARTMENT_HEAD", "QA_OFFICER", "COUNSELLOR", "CAREER_OFFICER", "FINANCE_OFFICER", "ADMISSIONS_OFFICER", "PROGRAMME_COORDINATOR", "ATTACHMENT_OFFICER", "ICT_ADMIN", "LIBRARIAN", "EXAMINATION_OFFICER", "ACCOUNTANT", "AUDITOR"], // B9
  "/admin/inspection-desk": ["SUPER_ADMIN", "REGISTRAR", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGULATORY_INSPECTOR"], // B9
  "/admin/board-library": ["BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 governance
  "/admin/policy-reviews": ["ADMISSIONS_OFFICER", "AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 governance
  "/admin/restricted-reports": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 governance
  "/admin/regulatory-deadlines": ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 governance
  "/admin/performance-targets": ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B3 governance
  "/admin/board-access": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 governance
  "/admin/hr-doc-access": ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr
  "/admin/hr-reports": ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr
  "/admin/my-record-correction": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN", "TRAINER"], // B3 hr
  "/admin/record-corrections": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr
  "/admin/hr-retention": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr
  "/admin/grievance-routing": ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr
  "/admin/hr-minimisation": ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr
  "/admin/hr-gate-coverage": ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr
  "/admin/threshold-history": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B3 workflow
  "/admin/reversal-follow-up": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B3 workflow
  "/admin/delegation-limits": ["ACCOUNTANT", "ADMISSIONS_OFFICER", "AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 workflow
  "/admin/policy-approvals": ["AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 workflow
  "/admin/chain-integrity": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B3 workflow
  "/admin/retention-exceptions": ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B4 dpr
  "/admin/breach-notification-assessment": ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B4 dpr
  "/admin/processor-contract-checks": ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B4 dpr
  "/admin/exec-department-spend": ["ACCOUNTANT", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B4 executive
  "/admin/programme-resource-requests": ["ACCOUNTANT", "AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "PROGRAMME_COORDINATOR", "REGISTRAR", "SUPER_ADMIN"], // B4 hod
  "/admin/root-cause-analysis": ["AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "SUPER_ADMIN"], // B4 qa
  "/admin/control-testing": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B5 aud
  "/admin/inspection-findings": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGULATORY_INSPECTOR", "SUPER_ADMIN"], // B5 rin
  "/admin/command-injection-review": ["AUDITOR", "ICT_ADMIN", "QA_OFFICER", "SUPER_ADMIN"], // B5 scr
  "/admin/scholarship-committee": ["AUDITOR", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B5 std
  "/admin/attachment-desk": ["ATTACHMENT_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B5 att
  "/admin/survey-studio": ["AUDITOR", "CAREER_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng
  "/admin/communications-desk": ["ATTACHMENT_OFFICER", "AUDITOR", "CAREER_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng
  "/admin/data-sharing-desk": ["ATTACHMENT_OFFICER", "AUDITOR", "CAREER_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng
  "/admin/retention-desk": ["ATTACHMENT_OFFICER", "AUDITOR", "COUNSELLOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng
  "/admin/alumni-desk": ["CAREER_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng
  "/admin/placement-completion-review": ["ATTACHMENT_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng
  "/admin/employer-feedback": ["ATTACHMENT_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng
  "/admin/data-protection-desk": ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 dpr
  "/admin/ict-security-desk": ["AUDITOR", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B6 ict
  "/admin/quality-compliance-desk": ["AUDITOR", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN", "TRAINER"], // B6 qms
  "/admin/attachment-agreements-desk": ["ATTACHMENT_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 att
  "/admin/attachment-assurance-desk": ["ATTACHMENT_OFFICER", "AUDITOR", "CAREER_OFFICER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "SUPER_ADMIN"], // B7 att
  "/admin/counselling-casework-desk": ["COUNSELLOR", "SUPER_ADMIN"], // B7 cnl
  "/admin/wellbeing-reporting-desk": ["BOARD_MEMBER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B7 cnl
  "/admin/quality-assurance-desk": ["AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B7 qa
  "/admin/equality-monitoring": ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B7 qa
  "/admin/assessment-bodies-desk": ["AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B7 tvc
  "/admin/odel-standards-desk": ["AUDITOR", "BOARD_MEMBER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "REGULATORY_INSPECTOR", "SUPER_ADMIN"], // B7 tvc
  "/admin/finance-access-desk": ["AUDITOR", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B7 tvc
  "/admin/official-timetable-desk": ["AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B7 tvc
};

const portalHome: Record<string, string> = {
  STUDENT: "/student/dashboard",
  TRAINER: "/trainer/dashboard",
  EMPLOYER: "/employer/dashboard",
  ALUMNUS: "/alumni/dashboard",
  APPLICANT: "/applicant/home", // B2: applicants land on their journey home
  FINANCE_OFFICER: "/admin/finance",
  ACCOUNTANT: "/admin/finance",
  REGISTRAR: "/admin/registry",
  ADMISSIONS_OFFICER: "/admin/admissions",
  EXAMINATION_OFFICER: "/admin/exams",
  QA_OFFICER: "/admin/quality-assurance-desk",
  REGULATORY_INSPECTOR: "/admin/regulatory-reports",
  LIBRARIAN: "/admin/library",
  HR_OFFICER: "/admin/staff",
  COUNSELLOR: "/admin/counsellor-queue",
  ICT_ADMIN: "/admin/command-centre",
  AUDITOR: "/admin/audit-packs",
  ATTACHMENT_OFFICER: "/admin/attachment-desk",
  CAREER_OFFICER: "/admin/career-desk",
  DEPARTMENT_HEAD: "/admin/department-desk",
  PROGRAMME_COORDINATOR: "/admin/programme-desk",
  PRINCIPAL: "/admin/command-centre",
  DEPUTY_PRINCIPAL: "/admin/command-centre",
  BOARD_MEMBER: "/admin/decision-centre",
  EXTERNAL_EXAMINER: "/admin/examiner",
  SUPER_ADMIN: "/admin/dashboard",
  OBSERVER: "/observer/home", // A37 IAM009
};

export function rolePortal(role: string | null): PortalKind | null {
  if (role === "STUDENT") return "student";
  if (role === "TRAINER") return "trainer";
  if (role === "EMPLOYER") return "employer";
  if (role === "ALUMNUS") return "alumni";
  if (role === "APPLICANT") return "applicant";
  if (role && (ALL_STAFF as readonly string[]).includes(role)) return "admin";
  return null;
}

export function portalHomeForRole(role: string | null): string {
  return (role && portalHome[role]) || "/login";
}

export function canAccessPath(role: string | null, path: string): boolean {
  if (!role) return false;
  if (role === "SUPER_ADMIN") return true;

  if (path === "/notifications") return rolePortal(role) !== null;
  if (path.startsWith("/transcript/")) return role === "STUDENT";
  if (path.startsWith("/student/")) return role === "STUDENT";
  if (path.startsWith("/trainer/")) return role === "TRAINER";
  if (path.startsWith("/observer/")) return role === "OBSERVER"; // A37 IAM009
  if (path.startsWith("/employer/")) return role === "EMPLOYER";
  if (path.startsWith("/applicant/")) return role === "APPLICANT"; // B2 applicant journey
  if (path.startsWith("/alumni/")) return role === "ALUMNUS";
  if (path === "/admin/f" || path.startsWith("/admin/f/")) return rolePortal(role) === "admin"; // A48: designed feature pages, the API decides per action
  if (path === "/admin/workspace" || path.startsWith("/admin/workspace/")) return rolePortal(role) === "admin"; // A47: the API still decides per action
  if (path.startsWith("/admin/")) return (pathRoles[path] ?? []).includes(role);
  return true;
}

