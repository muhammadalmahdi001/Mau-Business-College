# Route map (generated — run `npm run docs:routemap` in backend/)

## Backend: file -> mount -> routes (guards: role/auth/public)
| File (backend/src/routes) | Mount | Routes | Guards |
|---|---|---|---|
| access-ops.ts | /api/access-ops | 19 | role:16 auth:3 |
| access-review.ts | /api/access-review | 4 | auth:4 |
| access-scope.ts | /api/access-scope | 9 | role:9 |
| accessibility.ts | /api/accessibility | 3 | auth:3 |
| admin-overview.ts | /api/admin-overview | 6 | auth:6 |
| ai.ts | /api/ai | 29 | auth:12 role:17 |
| analytics-compare.ts | /api/analytics-compare | 6 | role:6 |
| appeals.ts | /api/appeals | 7 | auth:4 role:3 |
| applications.ts | /api/applications | 7 | NONE:3 role:3 auth:1 |
| assignments-v2.ts | /api/assignments | 37 | role:24 auth:13 |
| at-risk.ts | /api/at-risk | 2 | role:2 |
| attendance-ops.ts | /api/attendance-ops | 24 | auth:1 role:23 |
| attendance.ts | /api/attendance, /api/timetable | 10 | role:2 auth:8 |
| audit-packs.ts | /api/audit-packs | 5 | role:5 |
| audit.ts | /api/audit | 1 | role:1 |
| auth.ts | /api/auth | 6 | NONE:3 auth:3 |
| badges.ts | /api/badges | 6 | auth:3 role:3 |
| budget.ts | /api/budgets | 4 | role:4 |
| career.ts | /api/career | 5 | auth:5 |
| certificate-ops.ts | /api/certificate-ops | 22 | role:21 auth:1 |
| command-centre.ts | /api/command-centre | 1 | role:1 |
| community.ts | /api/community | 4 | auth:3 role:1 |
| competency-map.ts | /api/competency-map | 13 | role:13 |
| competency.ts | /api/competency | 19 | auth:9 role:10 |
| complaints.ts | /api/complaints | 3 | NONE:1 role:2 |
| compliance-mapping.ts | /api/compliance-mapping | 5 | auth:5 |
| compliance.ts | /api/compliance | 47 | NONE:1 role:43 auth:3 |
| content-admin.ts | /api/content-admin | 3 | role:3 |
| content.ts | /api/content | 39 | role:23 auth:16 |
| course-delivery.ts | /api/course-delivery | 4 | auth:4 |
| course-lifecycle.ts | /api/courses | 17 | role:15 auth:2 |
| course-reports.ts | /api/course-reports | 6 | auth:6 |
| courses.ts | /api/courses | 24 | auth:5 role:19 |
| credentials.ts | /api/credentials | 14 | role:7 NONE:2 auth:5 |
| credit-transfer.ts | /api/credit-transfer | 4 | auth:2 role:2 |
| curriculum-reports.ts | /api/curriculum-reports | 5 | role:5 |
| curriculum.ts | /api/curriculum | 11 | role:11 |
| dashboard-widgets.ts | /api/dashboard-widgets | 4 | role:4 |
| data-export.ts | /api/data-export | 7 | role:4 auth:3 |
| data-import.ts | /api/data-import | 6 | auth:6 |
| decisions.ts | /api/decisions | 3 | role:3 |
| developer-docs.ts | /api/developer-docs | 1 | role:1 |
| documents.ts | /api/documents | 4 | auth:3 role:1 |
| employers.ts | /api/employers | 10 | NONE:1 role:6 auth:3 |
| enrolment-ops.ts | /api/enrolment-ops | 33 | role:32 auth:1 |
| enrolment-requests.ts | /api/enrolment-requests | 4 | auth:4 |
| exam-accommodations.ts | /api/exams | 14 | role:10 auth:4 |
| exam-ops.ts | /api/exam-ops | 28 | role:28 |
| exam-security.ts | /api/exam-security | 7 | role:5 auth:2 |
| examiner.ts | /api/examiner | 10 | auth:10 |
| exams.ts | /api/exams | 61 | role:49 auth:11 NONE:1 |
| feedback.ts | /api/feedback | 10 | auth:2 role:8 |
| finance-support.ts | /api/fee-structure, /api/scholarships | 5 | auth:2 role:3 |
| finance.ts | /api/finance | 25 | auth:5 role:18 NONE:1 signed/token:1 |
| forums.ts | /api/forums | 4 | auth:4 |
| governance.ts | /api/governance | 9 | role:9 |
| grade-ops.ts | /api/grade-ops | 28 | role:28 |
| graduation.ts | /api/graduation | 4 | role:4 |
| insights.ts | /api/insights | 41 | role:41 |
| institution-config.ts | /api/institution-config | 3 | role:3 |
| institutional-analytics.ts | /api/analytics | 1 | role:1 |
| integration-vbl.ts | /api/integration | 47 | role:42 auth:4 signed/token:1 |
| integrations.ts | /api/integrations | 1 | role:1 |
| integrity.ts | /api/integrity | 6 | role:6 |
| inventory.ts | /api/inventory | 4 | role:4 |
| knowledge-base.ts | /api/knowledge-base | 12 | auth:3 role:9 |
| kuccps.ts | /api/kuccps | 5 | role:5 |
| learning-analytics.ts | /api/learning-analytics | 7 | auth:7 |
| learning-outcomes.ts | /api/curriculum | 10 | role:9 auth:1 |
| learning-paths.ts | /api/learning-paths | 8 | role:4 auth:4 |
| ledger.ts | /api/ledger | 7 | role:7 |
| library.ts | /api/library | 28 | role:8 auth:20 |
| live-classes.ts | /api/live-classes | 16 | role:9 auth:7 |
| live-ops.ts | /api/live-ops | 16 | role:12 auth:4 |
| lms-extras.ts | /api/lms | 60 | auth:32 role:28 |
| me.ts | /api/me | 27 | auth:27 |
| media.ts | /api/media | 6 | auth:2 role:3 NONE:1 |
| notices.ts | /api/notices | 4 | NONE:1 role:3 |
| notifications.ts | /api/notifications | 10 | auth:7 role:3 |
| office-hours.ts | /api/office-hours | 6 | role:6 |
| ops.ts | /api/ops | 9 | role:8 auth:1 |
| organization.ts | /api/departments, /api/tasks, /api/staff, /api/academic-calendar, /api/timetable-admin, /api/communication, /api/permission-audit | 21 | auth:4 role:17 |
| peer-review.ts | /api/peer-review | 8 | auth:8 |
| portfolio-review.ts | /api/portfolio-review | 6 | auth:3 role:3 |
| procurement.ts | /api/procurement | 15 | role:15 |
| programme-accreditation.ts | /api/programme-accreditation | 4 | role:4 |
| programmes.ts | /api/programmes | 2 | NONE:2 |
| quality-evidence.ts | /api/quality-evidence | 3 | role:3 |
| quality-reviews.ts | /api/quality-reviews | 15 | auth:15 |
| quiz-attempts.ts | /api/quiz-attempts | 9 | role:9 |
| quizzes-v2.ts | /api/quizzes | 24 | role:24 |
| quizzes.ts | /api/quizzes | 14 | role:14 |
| registry-acc42.ts | /api/registry-acc42 | 67 | role:49 auth:18 |
| registry-adm39.ts | /api/registry-adm39 | 52 | auth:52 |
| registry-ana41.ts | /api/registry-ana41 | 17 | auth:17 |
| registry-ana42.ts | /api/registry-ana42 | 9 | role:9 |
| registry-apl40.ts | /api/registry-apl40 | 31 | auth:31 |
| registry-assignments.ts | /api/registry-assignments | 48 | role:41 auth:7 |
| registry-attendance.ts | /api/registry-attendance | 10 | role:10 |
| registry-bkp39.ts | /api/registry-bkp39 | 68 | auth:68 |
| registry-cal.ts | /api/registry-cal, /api/calendar-feed | 22 | role:21 NONE:1 |
| registry-cal40.ts | /api/registry-cal40 | 19 | auth:19 |
| registry-cba.ts | /api/registry-cba | 50 | role:49 auth:1 |
| registry-certificates.ts | /api/registry-certificates | 15 | NONE:1 role:13 auth:1 |
| registry-cmp38.ts | /api/registry-cmp38 | 37 | auth:37 |
| registry-com.ts | /api/registry-com | 68 | role:48 auth:19 signed/token:1 |
| registry-dash40.ts | /api/registry-dash40 | 11 | auth:11 |
| registry-data37.ts | /api/registry-data37 | 13 | auth:12 role:1 |
| registry-dex.ts | /api/registry-dex | 11 | role:11 |
| registry-exam-ops.ts | /api/registry-exam-ops | 27 | role:27 |
| registry-exams.ts | /api/registry-exams | 38 | role:38 |
| registry-ext.ts | /api/registry-ext | 45 | role:45 |
| registry-fdb.ts | /api/registry-fdb | 70 | auth:12 role:58 |
| registry-fil.ts | /api/registry-fil | 64 | role:64 |
| registry-fil38.ts | /api/registry-fil38 | 33 | auth:33 |
| registry-gam41.ts | /api/registry-gam41 | 42 | auth:42 |
| registry-gov38.ts | /api/registry-gov38 | 62 | auth:62 |
| registry-iam.ts | /api/registry-iam | 51 | auth:24 role:27 |
| registry-iam37.ts | /api/registry-iam37 | 35 | NONE:4 role:7 auth:24 |
| registry-intg45.ts | /api/intg45-public | 5 | signed/token:1 NONE:4 |
| registry-lib.ts | /api/registry-lib | 76 | role:76 |
| registry-lms38.ts | /api/registry-lms38 | 74 | NONE:2 auth:72 |
| registry-onb39.ts | /api/registry-onb39 | 88 | auth:88 |
| registry-path42.ts | /api/registry-path42 | 53 | role:29 auth:23 NONE:1 |
| registry-perf39.ts | /api/registry-perf39 | 62 | auth:62 |
| registry-perf40.ts | /api/registry-perf40 | 40 | auth:40 |
| registry-port41.ts | /api/registry-port41 | 48 | auth:48 |
| registry-prv38.ts | /api/registry-prv38 | 68 | auth:68 |
| registry-qa.ts | /api/registry-qa | 47 | role:47 |
| registry-qbn.ts | /api/registry-qbn | 30 | role:30 |
| registry-quiz.ts | /api/registry-quiz | 38 | role:37 auth:1 |
| registry-reg37.ts | /api/registry-reg37 | 53 | auth:52 role:1 |
| registry-rel41.ts | /api/registry-rel41 | 57 | auth:57 |
| registry-rpt40.ts | /api/registry-rpt40 | 20 | auth:20 |
| registry-sec.ts | /api/registry-sec | 26 | role:22 auth:4 |
| registry-sec36.ts | /api/registry-sec36 | 42 | auth:39 role:3 |
| registry-sec37.ts | /api/registry-sec37 | 57 | NONE:2 auth:54 role:1 |
| registry-sim37.ts | /api/registry-sim37 | 28 | auth:26 role:2 |
| registry-skl42.ts | /api/registry-skl42 | 32 | role:22 auth:9 NONE:1 |
| registry-srch41.ts | /api/registry-srch41 | 36 | auth:36 |
| registry-stu.ts | /api/student-hub | 45 | role:45 |
| registry-sup37.ts | /api/registry-sup37 | 53 | auth:52 role:1 |
| registry-trn.ts | /api/registry-trn | 72 | role:69 auth:3 |
| registry-ux40.ts | /api/registry-ux40 | 29 | auth:29 |
| registry-wel41.ts | /api/registry-wel41 | 53 | auth:53 |
| registry.ts | /api/registry | 19 | role:19 |
| regulatory-reports.ts | /api/regulatory-reports | 5 | role:5 |
| reports.ts | /api/reports | 7 | role:2 auth:5 |
| research.ts | /api/research | 36 | auth:23 role:13 |
| results-approval.ts | /api/results-approval | 6 | role:6 |
| role-permissions.ts | /api/role-permissions | 4 | role:3 auth:1 |
| rpl.ts | /api/rpl | 9 | NONE:3 role:6 |
| rubrics.ts | /api/rubrics | 2 | role:1 auth:1 |
| scorm.ts | /api/scorm | 6 | role:2 auth:3 NONE:1 |
| search.ts | /api/search | 3 | auth:2 role:1 |
| security-events.ts | /api/security-events | 4 | auth:1 role:3 |
| security.ts | /api/security | 5 | role:5 |
| self-service-2.ts | /api/self | 16 | auth:16 |
| self-service.ts | /api/self | 9 | auth:9 |
| semesters.ts | /api/semesters | 6 | auth:6 |
| settings.ts | /api/settings | 3 | NONE:1 role:2 |
| similarity-checking.ts | /api/similarity-checking | 6 | role:6 |
| simulation.ts | /api/simulation | 6 | auth:6 |
| students.ts | /api/students | 2 | role:2 |
| support-kb.ts | /api/support-kb | 8 | auth:3 role:4 NONE:1 |
| support-workflow.ts | /api/support-workflow | 14 | role:12 auth:2 |
| support.ts | /api/support | 11 | auth:5 role:6 |
| sync-contract.ts | /api/sync | 4 | role:4 |
| trainer-development.ts | /api/cpd, /api/interventions | 5 | role:5 |
| trainer-self.ts | /api/trainer-self | 19 | auth:19 |
| trainers.ts | /api/trainers | 5 | role:5 |
| tutor-sessions.ts | /api/tutor-sessions | 5 | auth:5 |
| users.ts | /api/users | 3 | role:3 |
| viva.ts | /api/viva | 6 | auth:6 |
| wellbeing.ts | /api/wellbeing | 8 | auth:3 role:5 |
| workflows.ts | /api/workflows | 7 | role:2 auth:5 |
| workplace-assignments.ts | /api/workplace-assignments | 7 | role:7 |
| xapi.ts | /api/xapi | 5 | auth:2 role:3 |

## Frontend: URL -> page file -> roles (from lib/role-access.ts; blank = default portal rule)
| URL | Page | Roles |
|---|---|---|
| /change-password | frontend/src/pages/ChangePassword |  |
| /account/security | frontend/src/pages/AccountSecurity |  |
| /notifications | frontend/src/pages/NotificationCentre |  |
| /search | frontend/src/pages/shared/Search |  |
| /student/dashboard | frontend/src/pages/student/StudentDashboard |  |
| /student/courses | frontend/src/pages/student/StudentCourses |  |
| /student/tutor | frontend/src/pages/student/AiTutor |  |
| /student/grades | frontend/src/pages/student/StudentGrades |  |
| /transcript/:documentId | frontend/src/pages/TranscriptView |  |
| /student/fees | frontend/src/pages/student/StudentFees |  |
| /student/account | frontend/src/pages/student/StudentAccount |  |
| /student/record | frontend/src/pages/student/StudentRecord |  |
| /student/attachment | frontend/src/pages/student/StudentAttachment |  |
| /student/support | frontend/src/pages/student/StudentSupport |  |
| /student/help | frontend/src/pages/student/StudentHelpCentre |  |
| /student/labs | frontend/src/pages/student/StudentLabs |  |
| /lab/return | frontend/src/pages/student/StudentLabs |  |
| /observer/home | frontend/src/pages/observer/ObserverHome |  |
| /student/library | frontend/src/pages/student/StudentLibrary |  |
| /student/wellbeing | frontend/src/pages/student/StudentWellbeing |  |
| /student/events | frontend/src/pages/student/StudentEvents |  |
| /student/career | frontend/src/pages/student/StudentCareer |  |
| /student/simulation | frontend/src/pages/student/StudentSimulation |  |
| /student/viva | frontend/src/pages/student/StudentViva |  |
| /student/virtual-lab | frontend/src/pages/student/StudentVirtualLab |  |
| /student/passport | frontend/src/pages/student/StudentPassport |  |
| /student/appeals | frontend/src/pages/student/StudentAppeals |  |
| /dashboard/role/:slug | frontend/src/pages/shared/RoleDashboardPage |  |
| /guardian/summary | frontend/src/pages/shared/RoleDashboardPage |  |
| /student/profile | frontend/src/pages/student/StudentProfile |  |
| /student/graduation | frontend/src/pages/student/StudentGraduation |  |
| /student/id-card | frontend/src/pages/student/StudentIdCard |  |
| /student/achievements | frontend/src/pages/student/StudentAchievements |  |
| /student/learning-history | frontend/src/pages/student/StudentLearningHistory |  |
| /student/attendance | frontend/src/pages/student/StudentAttendance |  |
| /student/timetable | frontend/src/pages/student/StudentTimetable |  |
| /student/forums | frontend/src/pages/student/StudentForums |  |
| /student/assignments | frontend/src/pages/student/StudentAssignments |  |
| /student/peer-review/:assignmentId | frontend/src/pages/student/StudentPeerReview |  |
| /student/learning | frontend/src/pages/student/StudentLearning |  |
| /trainer/assignments | frontend/src/pages/trainer/TrainerAssignments |  |
| /trainer/lms-tools | frontend/src/pages/trainer/TrainerLmsTools |  |
| /student/roadmap | frontend/src/pages/student/StudentRoadmap |  |
| /student/job-matches | frontend/src/pages/student/StudentJobMatches |  |
| /student/exams | frontend/src/pages/student/StudentExams |  |
| /student/hub | frontend/src/pages/student/StudentHub |  |
| /student/alerts | frontend/src/pages/student/StudentAlerts |  |
| /student/notebook | frontend/src/pages/student/StudentNotebook |  |
| /student/portfolio | frontend/src/pages/student/StudentPortfolio |  |
| /student/advisor | frontend/src/pages/student/StudentAiAdvisor |  |
| /student/letters | frontend/src/pages/student/StudentLetters |  |
| /student/receipts | frontend/src/pages/student/StudentReceipts |  |
| /student/research | frontend/src/pages/student/StudentResearch |  |
| /student/messages | frontend/src/pages/student/StudentMessages |  |
| /student/accessibility | frontend/src/pages/student/StudentAccessibility |  |
| /student/my-paths | frontend/src/pages/student/StudentMyPaths |  |
| /student/practice | frontend/src/pages/student/StudentPractice |  |
| /student/privacy | frontend/src/pages/student/StudentPrivacyCentre |  |
| /student/library-guides | frontend/src/pages/student/StudentLibraryGuides |  |
| /student/guides | frontend/src/pages/student/StudentHelpGuides |  |
| /student/credit-transfer | frontend/src/pages/student/StudentCreditTransfer |  |
| /student/tutor-sessions | frontend/src/pages/student/StudentTutorSessions |  |
| /student/catalogue | frontend/src/pages/student/StudentCatalogue |  |
| /student/course-registration | frontend/src/pages/student/StudentCourseRegistration |  |
| /student/content-library | frontend/src/pages/student/StudentContentLibrary |  |
| /student/learning-analytics | frontend/src/pages/student/StudentLearningAnalytics |  |
| /trainer/dashboard | frontend/src/pages/trainer/TrainerDashboard |  |
| /trainer/courses | frontend/src/pages/trainer/TrainerCourses |  |
| /trainer/gradebook | frontend/src/pages/trainer/TrainerGradebook |  |
| /trainer/at-risk | frontend/src/pages/trainer/TrainerAtRisk |  |
| /trainer/virtual-lab | frontend/src/pages/trainer/TrainerVirtualLab |  |
| /trainer/ai-assistant | frontend/src/pages/trainer/TrainerAiAssistant |  |
| /trainer/attendance | frontend/src/pages/trainer/TrainerAttendance |  |
| /trainer/calendar | frontend/src/pages/trainer/TrainerCalendar |  |
| /trainer/cpd | frontend/src/pages/trainer/TrainerCpd |  |
| /trainer/performance | frontend/src/pages/trainer/TrainerPerformance |  |
| /trainer/rubrics | frontend/src/pages/trainer/TrainerRubrics |  |
| /trainer/practical-checklist | frontend/src/pages/trainer/TrainerPracticalChecklist |  |
| /trainer/simulation-review | frontend/src/pages/trainer/TrainerSimulationReview |  |
| /trainer/viva-review | frontend/src/pages/trainer/TrainerVivaReview |  |
| /trainer/forums | frontend/src/pages/trainer/TrainerForums |  |
| /trainer/content | frontend/src/pages/trainer/TrainerContent |  |
| /trainer/lesson-builder | frontend/src/pages/trainer/TrainerLessonBuilder |  |
| /trainer/quiz-builder | frontend/src/pages/trainer/TrainerQuizBuilder |  |
| /trainer/live | frontend/src/pages/trainer/TrainerLiveTeaching |  |
| /trainer/roster | frontend/src/pages/trainer/TrainerRoster |  |
| /trainer/analytics | frontend/src/pages/trainer/TrainerAnalytics |  |
| /trainer/communication | frontend/src/pages/trainer/TrainerCommunication |  |
| /trainer/evidence | frontend/src/pages/trainer/TrainerEvidenceReview |  |
| /trainer/portfolio-review | frontend/src/pages/trainer/TrainerPortfolioReview |  |
| /admin/dashboard | frontend/src/pages/admin/AdminDashboard | ALL_STAFF |
| /admin/admissions | frontend/src/pages/admin/AdminAdmissions | ["SUPER_ADMIN", ...ADMISSIONS] |
| /admin/students | frontend/src/pages/admin/AdminStudents | ["SUPER_ADMIN", ...ADMISSIONS, ...REGISTRY, "COUNSELLOR", "ATTACHMENT_OFFICER"] |
| /admin/finance | frontend/src/pages/admin/AdminFinance | ["SUPER_ADMIN", ...FINANCE, ...LEADERSHIP] |
| /admin/compliance | frontend/src/pages/admin/AdminCompliance | ["SUPER_ADMIN", ...QUALITY, "PRINCIPAL"] |
| /admin/trainers | frontend/src/pages/admin/AdminTrainers | ["SUPER_ADMIN", "HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL"] |
| /admin/exams | frontend/src/pages/admin/AdminExams | ["SUPER_ADMIN", ...EXAMS, ...QUALITY] |
| /admin/governance | frontend/src/pages/admin/AdminGovernance | ["SUPER_ADMIN", ...LEADERSHIP, "AUDITOR"] |
| /admin/regulatory-reports | frontend/src/pages/admin/AdminRegulatoryReports | ["SUPER_ADMIN", ...QUALITY, "REGISTRAR", ...LEADERSHIP] |
| /admin/integrity | frontend/src/pages/admin/AdminIntegrity | ["SUPER_ADMIN", ...QUALITY, ...EXAMS, "REGISTRAR"] |
| /admin/support-analytics | frontend/src/pages/admin/AdminSupportAnalytics | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "REGISTRAR"], // A28 = insights "analytics" gate |
| /admin/record-exchange | frontend/src/pages/admin/AdminSyncContract | ["SUPER_ADMIN", "REGISTRAR", "HR_OFFICER", "EXAMINATION_OFFICER", "ICT_ADMIN"], // A29 = sync-contract STAFF gate |
| /admin/graduation | frontend/src/pages/admin/AdminGraduation | ["SUPER_ADMIN", ...REGISTRY, "PRINCIPAL"] |
| /admin/statistics | frontend/src/pages/admin/AdminAcademicStatistics | ["SUPER_ADMIN", ...LEADERSHIP, ...REGISTRY, ...QUALITY] |
| /admin/qualifications | frontend/src/pages/admin/AdminQualificationRegister | ["SUPER_ADMIN", ...REGISTRY, ...QUALITY, "REGULATORY_INSPECTOR"] |
| /admin/ledger | frontend/src/pages/admin/AdminLedger | ["SUPER_ADMIN", ...FINANCE, "AUDITOR"] |
| /admin/receivable-payable | frontend/src/pages/admin/AdminReceivablePayable | ["SUPER_ADMIN", ...FINANCE, "AUDITOR"] |
| /admin/installments | frontend/src/pages/admin/AdminInstallments | ["SUPER_ADMIN", ...FINANCE] |
| /admin/budgets | frontend/src/pages/admin/AdminBudgets | ["SUPER_ADMIN", ...FINANCE, ...LEADERSHIP] |
| /admin/inventory | frontend/src/pages/admin/AdminInventory | ["SUPER_ADMIN", ...FINANCE, "HR_OFFICER"] |
| /admin/financial-planning | frontend/src/pages/admin/AdminFinancialPlanning | ["SUPER_ADMIN", ...FINANCE, ...LEADERSHIP] |
| /admin/staff | frontend/src/pages/admin/AdminStaff | ["SUPER_ADMIN", "HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL"] |
| /admin/academic-calendar | frontend/src/pages/admin/AdminAcademicCalendar | ["SUPER_ADMIN", ...REGISTRY, ...ACADEMIC_LEADS, "EXAMINATION_OFFICER"] |
| /admin/timetable-admin | frontend/src/pages/admin/AdminTimetableManagement | ["SUPER_ADMIN", ...REGISTRY, ...ACADEMIC_LEADS, "EXAMINATION_OFFICER"] |
| /admin/communication | frontend/src/pages/admin/AdminCommunication | ["SUPER_ADMIN", ...LEADERSHIP, "REGISTRAR", "ADMISSIONS_OFFICER", "HR_OFFICER"] |
| /admin/permission-audit | frontend/src/pages/admin/AdminPermissionAudit | ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"] |
| /admin/security | frontend/src/pages/admin/AdminSecurity | ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"] |
| /admin/reports | frontend/src/pages/admin/AdminReports | [...LEADERSHIP, "SUPER_ADMIN", "REGISTRAR", "FINANCE_OFFICER", "ACCOUNTANT", "AUDITOR", "QA_OFFICER"] |
| /admin/admin-assistant | frontend/src/pages/admin/AdminAiAssistant | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "ICT_ADMIN"] |
| /admin/ai-governance | frontend/src/pages/admin/AdminAiGovernance | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"] |
| /admin/library-admin | frontend/src/pages/admin/AdminLibraryAdmin | ["SUPER_ADMIN", "LIBRARIAN"] |
| /admin/kuccps | frontend/src/pages/admin/AdminKuccps | ["SUPER_ADMIN", ...REGISTRY, ...ADMISSIONS] |
| /admin/users | frontend/src/pages/admin/AdminUsers | ["SUPER_ADMIN", "ICT_ADMIN", "HR_OFFICER"] |
| /admin/audit-log | frontend/src/pages/admin/AdminAuditLog | ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "REGULATORY_INSPECTOR"], // A19: inspector was allowed by the API but not the screen |
| /admin/operations | frontend/src/pages/admin/AdminOperations | ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"] |
| /admin/insights | frontend/src/pages/admin/AdminInsights | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"] |
| /admin/settings | frontend/src/pages/admin/AdminSettings | ["SUPER_ADMIN", "ICT_ADMIN"] |
| /admin/curriculum | frontend/src/pages/admin/AdminCurriculum | ["SUPER_ADMIN", ...ACADEMIC_LEADS] |
| /admin/courses | frontend/src/pages/admin/AdminCourses | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", ...ACADEMIC_LEADS, ...REGISTRY] |
| /admin/command-centre | frontend/src/pages/admin/AdminCommandCentre | [...LEADERSHIP, "SUPER_ADMIN", "ICT_ADMIN"] |
| /admin/library | frontend/src/pages/admin/AdminLibrary | ["SUPER_ADMIN", "LIBRARIAN", "PRINCIPAL", "DEPUTY_PRINCIPAL"] |
| /admin/appeals | frontend/src/pages/admin/AdminAppeals | ["SUPER_ADMIN", "FINANCE_OFFICER", ...REGISTRY, ...EXAMS, ...QUALITY] |
| /admin/rpl | frontend/src/pages/admin/AdminRpl | ["SUPER_ADMIN", ...REGISTRY, ...ACADEMIC_LEADS] |
| /admin/analytics-compare | frontend/src/pages/admin/AdminAnalyticsCompare | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "REGISTRAR", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"] |
| /admin/audit-packs | frontend/src/pages/admin/AdminAuditPacks | ["SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "AUDITOR", "REGULATORY_INSPECTOR", "REGISTRAR", "EXAMINATION_OFFICER", "HR_OFFICER"] |
| /admin/support-workflow | frontend/src/pages/admin/AdminSupportWorkflow | ["SUPER_ADMIN", "REGISTRAR", "COUNSELLOR", "ICT_ADMIN", "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "TRAINER", "LIBRARIAN", "EXAMINATION_OFFICER"] |
| /admin/competency-map | frontend/src/pages/admin/AdminCompetencyMap | ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "QA_OFFICER", "EXAMINATION_OFFICER"] |
| /admin/access-scope | frontend/src/pages/admin/AdminAccessScope | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"] |
| /admin/enrolment-ops | frontend/src/pages/admin/AdminEnrolmentOps | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"], // A32 ENR |
| /admin/exam-ops | frontend/src/pages/admin/AdminExamOps | ["SUPER_ADMIN", "EXAMINATION_OFFICER", "PRINCIPAL", "QA_OFFICER"], // A32 EXM |
| /admin/access-ops | frontend/src/pages/admin/AdminAccessOps | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"], // A32 ACL |
| /admin/grade-ops | frontend/src/pages/admin/AdminGradeOps | ["SUPER_ADMIN", "EXAMINATION_OFFICER", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"], // A32 GRD |
| /admin/attendance-ops | frontend/src/pages/admin/AdminAttendanceOps | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "TRAINER", "PROGRAMME_COORDINATOR", "QA_OFFICER"], // A32 ATT |
| /admin/registry-ops | frontend/src/pages/admin/AdminRegistryOps | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "TRAINER", "PROGRAMME_COORDINATOR", "QA_OFFICER", "EXAMINATION_OFFICER"], // A33 |
| /admin/certificate-ops | frontend/src/pages/admin/AdminCertificateOps | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR"], // A32 CER |
| /admin/institution-config | frontend/src/pages/admin/AdminInstitutionConfig | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR"] |
| /trainer/workplace-assignments | frontend/src/pages/trainer/WorkplaceAssignmentsStaff |  |
| /admin/workplace-assignments | frontend/src/pages/trainer/WorkplaceAssignmentsStaff | ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "EXAMINATION_OFFICER"] |
| /student/workplace-assignments | frontend/src/pages/student/StudentWorkplaceAssignments |  |
| /admin/complaints | frontend/src/pages/admin/AdminComplaints | ["SUPER_ADMIN", ...LEADERSHIP, "REGISTRAR", "COUNSELLOR", "QA_OFFICER"] |
| /admin/departments | frontend/src/pages/admin/AdminDepartments | ["SUPER_ADMIN", "DEPARTMENT_HEAD", "PRINCIPAL", "DEPUTY_PRINCIPAL"] |
| /admin/fee-structure | frontend/src/pages/admin/AdminFeeStructure | ["SUPER_ADMIN", ...FINANCE, "REGISTRAR", "ADMISSIONS_OFFICER"] |
| /admin/research | frontend/src/pages/admin/AdminResearch | ["SUPER_ADMIN", ...ACADEMIC_LEADS, "PRINCIPAL"] |
| /admin/procurement | frontend/src/pages/admin/AdminProcurement | ["SUPER_ADMIN", ...FINANCE, "HR_OFFICER"] |
| /admin/corrective-actions | frontend/src/pages/admin/AdminCorrectiveActions | ["SUPER_ADMIN", ...QUALITY, ...LEADERSHIP] |
| /admin/quality-reviews | frontend/src/pages/admin/AdminQualityReviews | ["SUPER_ADMIN", "QA_OFFICER", "REGULATORY_INSPECTOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "EXAMINATION_OFFICER", "REGISTRAR", "AUDITOR"] |
| /admin/examiners | frontend/src/pages/admin/AdminExaminers | ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "QA_OFFICER"] |
| /admin/examiner | frontend/src/pages/admin/ExaminerWorkspace | ["EXTERNAL_EXAMINER"] |
| /admin/enrolment-requests | frontend/src/pages/admin/AdminEnrolmentRequests | ["SUPER_ADMIN", "REGISTRAR", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"] |
| /admin/access-review | frontend/src/pages/admin/AdminAccessReview | ["SUPER_ADMIN", "ICT_ADMIN"], // A19 (ADM031) |
| /admin/compliance-mapping | frontend/src/pages/admin/AdminComplianceMapping | ["SUPER_ADMIN", "QA_OFFICER", "REGULATORY_INSPECTOR", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR"] |
| /admin/support-tickets | frontend/src/pages/admin/AdminSupportTickets | ["SUPER_ADMIN", "COUNSELLOR", "REGISTRAR", "ICT_ADMIN"] |
| /admin/counsellor-queue | frontend/src/pages/admin/CounsellorQueue | ["SUPER_ADMIN", "COUNSELLOR", "REGISTRAR"], // A24: API gates are COUNSELLOR/SUPER_ADMIN (counselling) and +REGISTRAR (accommodations) |
| /admin/documents | frontend/src/pages/admin/AdminDocuments | ["SUPER_ADMIN", "ICT_ADMIN", ...REGISTRY, ...ADMISSIONS, ...QUALITY] |
| /admin/data-export | frontend/src/pages/admin/AdminDataExport | ["SUPER_ADMIN", "REGISTRAR", "ADMISSIONS_OFFICER", "HR_OFFICER", "PROGRAMME_COORDINATOR", "EXAMINATION_OFFICER", "PRINCIPAL", "QA_OFFICER", "ICT_ADMIN", "AUDITOR"], // A19: roles with at least one export kind (finance roles had none) |
| /admin/data-import | frontend/src/pages/admin/AdminDataImport | ["SUPER_ADMIN", ...REGISTRY, ...ADMISSIONS, "PROGRAMME_COORDINATOR", "EXAMINATION_OFFICER"], // A19: matches the API matrix (ICT_ADMIN saw the page but every import returned 403) |
| /admin/integrations | frontend/src/pages/admin/AdminIntegrations | ["SUPER_ADMIN", "ICT_ADMIN"] |
| /admin/virtual-lab | frontend/src/pages/admin/AdminVirtualLab | ["SUPER_ADMIN", "ICT_ADMIN"] |
| /admin/release-ops | frontend/src/pages/admin/AdminReleaseOps |  |
| /admin/role-permissions | frontend/src/pages/admin/AdminRolePermissions | ["SUPER_ADMIN"] |
| /admin/semesters | frontend/src/pages/admin/AdminSemesters | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", ...REGISTRY] |
| /admin/programme-accreditation | frontend/src/pages/admin/AdminProgrammeAccreditation | ["SUPER_ADMIN", ...ACADEMIC_LEADS, ...QUALITY] |
| /admin/credit-transfer | frontend/src/pages/admin/AdminCreditTransfer | ["SUPER_ADMIN", ...REGISTRY, ...ACADEMIC_LEADS] |
| /admin/exam-security | frontend/src/pages/admin/AdminExamSecurity | ["SUPER_ADMIN", ...EXAMS, ...QUALITY, "ICT_ADMIN"] |
| /admin/similarity-checking | frontend/src/pages/admin/AdminSimilarityChecking | ["SUPER_ADMIN", ...EXAMS, ...QUALITY, ...ACADEMIC_LEADS] |
| /admin/knowledge-base | frontend/src/pages/admin/AdminKnowledgeBase | ["SUPER_ADMIN", "ICT_ADMIN", "LIBRARIAN", ...ACADEMIC_LEADS] |
| /admin/notifications | frontend/src/pages/admin/AdminNotifications | ALL_STAFF |
| /admin/qa-governance | frontend/src/pages/admin/AdminQaGovernance | ["SUPER_ADMIN", "QA_OFFICER", "PRINCIPAL"] |
| /admin/accessibility-ops | frontend/src/pages/admin/AdminAccessibilityOps |  |
| /admin/a42-console | frontend/src/pages/admin/AdminA42Console |  |
| /admin/a43-console | frontend/src/pages/admin/AdminA43Console |  |
| /admin/a44-console | frontend/src/pages/admin/AdminA44Console |  |
| /admin/a45-console | frontend/src/pages/admin/AdminA45Console |  |
| /admin/a46-console | frontend/src/pages/admin/AdminA46Console |  |
| /live/:sessionId/whiteboard | frontend/src/pages/LiveWhiteboardPage |  |
| /admin/assignment-moderation | frontend/src/pages/admin/AdminAssignmentModeration | ["SUPER_ADMIN", "QA_OFFICER", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"] |
| /admin/learning-paths | frontend/src/pages/admin/AdminLearningPaths | ["SUPER_ADMIN", ...ACADEMIC_LEADS, "TRAINER"] |
| /admin/course-evaluations | frontend/src/pages/admin/AdminCourseEvaluations | ["SUPER_ADMIN", ...QUALITY, "HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "ICT_ADMIN"] |
| /admin/content-catalogue | frontend/src/pages/admin/AdminContentCatalogue | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "EXAMINATION_OFFICER"], // A26 — mirrors CONTENT_ADMIN_ROLES |
| /admin/internal-audits | frontend/src/pages/admin/AdminInternalAudits | ["SUPER_ADMIN", "AUDITOR", ...QUALITY] |
| /admin/registry | frontend/src/pages/admin/AdminRegistry | ["SUPER_ADMIN", ...REGISTRY, ...ADMISSIONS, ...EXAMS, "ATTACHMENT_OFFICER"] |
| /admin/results-approval | frontend/src/pages/admin/AdminResultsApproval | ["SUPER_ADMIN", ...EXAMS, "QA_OFFICER"] |
| /admin/workflows | frontend/src/pages/admin/AdminWorkflows | ["SUPER_ADMIN", ...LEADERSHIP, "REGISTRAR", "QA_OFFICER"] |
| /admin/institutional-analytics | frontend/src/pages/admin/AdminInstitutionalAnalytics | [...LEADERSHIP, "SUPER_ADMIN", "REGISTRAR", "QA_OFFICER"] |
| /admin/decision-centre | frontend/src/pages/admin/AdminDecisionCentre | [...LEADERSHIP, "SUPER_ADMIN"] |
| /employer/dashboard | frontend/src/pages/employer/EmployerDashboard |  |
| /employer/postings | frontend/src/pages/employer/EmployerPostings |  |
| /employer/placements | frontend/src/pages/employer/EmployerPlacements |  |
| /alumni/dashboard | frontend/src/pages/alumni/AlumniDashboard |  |
