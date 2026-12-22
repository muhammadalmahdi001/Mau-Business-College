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
| finance.ts | /api/finance | 24 | auth:5 role:17 NONE:1 signed/token:1 |
| forums.ts | /api/forums | 4 | auth:4 |
| governance.ts | /api/governance | 9 | role:9 |
| grade-ops.ts | /api/grade-ops | 28 | role:28 |
| graduation.ts | /api/graduation | 4 | role:4 |
| insights.ts | /api/insights | 41 | role:41 |
| institution-config.ts | /api/institution-config | 3 | role:3 |
| institutional-analytics.ts | /api/analytics | 1 | role:1 |
| integration-live-labs.ts | /api/sync | 1 | NONE:1 |
| integration-live.ts | /api/sync | 12 | NONE:9 auth:3 |
| integration-poe.ts | /api/sync | 7 | NONE:5 auth:2 |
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
| live-cohorts.ts | /api/sync | 4 | role:4 |
| live-ops.ts | /api/live-ops | 16 | role:12 auth:4 |
| lms-extras.ts | /api/lms | 60 | auth:32 role:28 |
| me.ts | /api/me | 28 | auth:28 |
| media.ts | /api/media | 6 | auth:2 role:3 NONE:1 |
| notices.ts | /api/notices | 4 | NONE:1 role:3 |
| notifications.ts | /api/notifications | 10 | auth:7 role:3 |
| office-hours.ts | /api/office-hours | 6 | role:6 |
| ops.ts | /api/ops | 9 | role:8 auth:1 |
| organization.ts | /api/departments, /api/tasks, /api/staff, /api/academic-calendar, /api/timetable-admin, /api/communication, /api/permission-audit | 23 | auth:5 role:18 |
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
| registry-b2-applicant.ts | /api/registry-b2-applicant | 1 | role:1 |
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
| role-permissions.ts | /api/role-permissions | 6 | role:5 auth:1 |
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
| users.ts | /api/users | 10 | role:10 |
| viva.ts | /api/viva | 6 | auth:6 |
| wellbeing.ts | /api/wellbeing | 8 | auth:3 role:5 |
| workflow-engine.ts | /api/workflows | 31 | auth:13 role:18 |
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
| /student/live-room | frontend/src/pages/student/StudentLiveRoom |  |
| /student/study-groups | frontend/src/pages/student/StudentStudyGroups |  |
| /student/study-aids | frontend/src/pages/student/StudentStudyAids |  |
| /student/reading | frontend/src/pages/student/StudentReadingShelf |  |
| /student/live-companion | frontend/src/pages/student/StudentLiveCompanion |  |
| /student/security | frontend/src/pages/student/StudentSecurityCentre |  |
| /student/files | frontend/src/pages/student/StudentFiles |  |
| /student/course-files | frontend/src/pages/student/StudentCourseFiles |  |
| /student/notification-settings | frontend/src/pages/student/StudentNotificationSettings |  |
| /student/path-coach | frontend/src/pages/student/StudentPathCoach |  |
| /student/ai-companion | frontend/src/pages/student/StudentAiCompanion |  |
| /student/integrity-centre | frontend/src/pages/student/StudentIntegrityCentre |  |
| /student/mobile-centre | frontend/src/pages/student/StudentMobileCentre |  |
| /student/competency-tracker | frontend/src/pages/student/StudentCompetencyTracker |  |
| /student/portfolio-studio | frontend/src/pages/student/StudentPortfolioStudio |  |
| /student/feedback | frontend/src/pages/student/StudentFeedbackCentre |  |
| /student/tutor | frontend/src/pages/student/AiTutor |  |
| /student/grades | frontend/src/pages/student/StudentGrades |  |
| /transcript/:documentId | frontend/src/pages/TranscriptView |  |
| /student/fees | frontend/src/pages/student/StudentFees |  |
| /student/account | frontend/src/pages/student/StudentAccount |  |
| /student/record | frontend/src/pages/student/StudentRecord |  |
| /student/attachment | frontend/src/pages/student/StudentAttachment |  |
| /student/support | frontend/src/pages/student/StudentSupport |  |
| /student/help | frontend/src/pages/student/StudentHelpCentre |  |
| /student/my-settings | frontend/src/pages/student/StudentMySettings |  |
| /student/my-data | frontend/src/pages/student/StudentMyData |  |
| /student/reassessments | frontend/src/pages/student/StudentReassessments |  |
| /student/course-documents | frontend/src/pages/student/StudentCurriculumDocs |  |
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
| /student/technology-labs | frontend/src/pages/student/StudentTechnologyLabs |  |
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
| /student/study-desk | frontend/src/pages/student/StudentStudyDesk |  |
| /student/integrity-appeals | frontend/src/pages/student/StudentIntegrityAppeals |  |
| /student/support-wellbeing | frontend/src/pages/student/StudentSupportWellbeing |  |
| /student/submission-help | frontend/src/pages/student/StudentSubmissionHelp |  |
| /student/certificates | frontend/src/pages/student/StudentCertificates |  |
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
| /student/privacy | frontend/src/pages/student/StudentPrivacyDesk |  |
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
| /trainer/technology-labs | frontend/src/pages/trainer/TrainerTechnologyLabs |  |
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
| /trainer/quiz-desk | frontend/src/pages/trainer/TrainerQuizDesk |  |
| /trainer/my-desk | frontend/src/pages/trainer/TrainerSelfDesk |  |
| /trainer/help-centre | frontend/src/pages/trainer/TrainerHelpCentre |  |
| /trainer/my-settings | frontend/src/pages/trainer/TrainerMySettings |  |
| /trainer/course-structure | frontend/src/pages/trainer/TrainerCourseStructure |  |
| /trainer/build-kit | frontend/src/pages/trainer/TrainerBuildKit |  |
| /trainer/reassessments | frontend/src/pages/trainer/TrainerReassessments |  |
| /trainer/practice-desk | frontend/src/pages/trainer/TrainerPracticeDesk |  |
| /trainer/course-care | frontend/src/pages/trainer/TrainerCourseCare |  |
| /trainer/grading-desk | frontend/src/pages/trainer/TrainerGradingDesk |  |
| /trainer/exam-tools | frontend/src/pages/trainer/TrainerExamTools |  |
| /trainer/attendance-disputes | frontend/src/pages/trainer/TrainerAttendanceDisputes |  |
| /trainer/quiz-builder | frontend/src/pages/trainer/TrainerQuizBuilder |  |
| /trainer/live | frontend/src/pages/trainer/TrainerLiveTeaching |  |
| /trainer/live-room | frontend/src/pages/trainer/TrainerLiveRoom |  |
| /trainer/discussion-desk | frontend/src/pages/trainer/TrainerDiscussionDesk |  |
| /trainer/lesson-quality | frontend/src/pages/trainer/TrainerLessonQuality |  |
| /trainer/reading-lists | frontend/src/pages/trainer/TrainerReadingLists |  |
| /trainer/live-ops | frontend/src/pages/trainer/TrainerLiveOps |  |
| /trainer/portfolio-desk | frontend/src/pages/trainer/TrainerPortfolioDesk |  |
| /trainer/path-desk | frontend/src/pages/trainer/TrainerPathDesk |  |
| /trainer/ai-controls | frontend/src/pages/trainer/TrainerAiControls |  |
| /trainer/security | frontend/src/pages/trainer/TrainerSecurityCentre |  |
| /trainer/files | frontend/src/pages/trainer/TrainerFiles |  |
| /trainer/course-files | frontend/src/pages/trainer/TrainerCourseFiles |  |
| /trainer/privacy | frontend/src/pages/trainer/TrainerPrivacyDesk |  |
| /trainer/notification-settings | frontend/src/pages/trainer/TrainerNotificationSettings |  |
| /trainer/message-studio | frontend/src/pages/trainer/TrainerMessageStudio |  |
| /trainer/ai-studio | frontend/src/pages/trainer/TrainerAiStudio |  |
| /trainer/integrity-desk | frontend/src/pages/trainer/TrainerIntegrityDesk |  |
| /trainer/competency-desk | frontend/src/pages/trainer/TrainerCompetencyDesk |  |
| /trainer/survey-studio | frontend/src/pages/trainer/TrainerSurveyStudio |  |
| /trainer/roster | frontend/src/pages/trainer/TrainerRoster |  |
| /trainer/analytics | frontend/src/pages/trainer/TrainerAnalytics |  |
| /trainer/communication | frontend/src/pages/trainer/TrainerCommunication |  |
| /trainer/evidence | frontend/src/pages/trainer/TrainerEvidenceReview |  |
| /trainer/portfolio-review | frontend/src/pages/trainer/TrainerPortfolioReview |  |
| /admin/dashboard | frontend/src/pages/admin/AdminDashboard | ALL_STAFF.filter((r) => r !== "COUNSELLOR") |
| /admin/admissions | frontend/src/pages/admin/AdminAdmissions | ["SUPER_ADMIN", ...ADMISSIONS] |
| /admin/students | frontend/src/pages/admin/AdminStudents | ["SUPER_ADMIN", ...ADMISSIONS, ...REGISTRY, "ATTACHMENT_OFFICER"] |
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
| /admin/ai-operations | frontend/src/pages/admin/AdminAiOperations | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"] |
| /admin/library-desk | frontend/src/pages/admin/AdminLibraryDesk | ["SUPER_ADMIN", "LIBRARIAN", "PRINCIPAL", "DEPUTY_PRINCIPAL"] |
| /admin/my-security | frontend/src/pages/admin/AdminMySecurity | ALL_STAFF |
| /admin/my-privacy | frontend/src/pages/admin/AdminMyPrivacy | ALL_STAFF |
| /admin/my-notifications | frontend/src/pages/admin/AdminMyNotifications | ALL_STAFF |
| /admin/message-studio | frontend/src/pages/admin/AdminMessageStudio | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "EXAMINATION_OFFICER", "ADMISSIONS_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"] |
| /admin/access-desk | frontend/src/pages/admin/AdminAccessDesk | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER", "AUDITOR", "PRINCIPAL"] |
| /admin/identity-desk | frontend/src/pages/admin/AdminIdentityDesk | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER", "PRINCIPAL", "AUDITOR"] |
| /admin/data-desk | frontend/src/pages/admin/AdminDataDesk | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER", "EXAMINATION_OFFICER", "ADMISSIONS_OFFICER", "LIBRARIAN"] |
| /admin/continuity-desk | frontend/src/pages/admin/AdminContinuityDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "AUDITOR", "QA_OFFICER"] |
| /admin/file-governance | frontend/src/pages/admin/AdminFileGovernance | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL"] |
| /admin/my-files | frontend/src/pages/admin/AdminMyFiles | ALL_STAFF |
| /admin/privacy-office | frontend/src/pages/admin/AdminPrivacyOffice | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER", "AUDITOR"] |
| /admin/delivery-desk | frontend/src/pages/admin/AdminDeliveryDesk | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR"] |
| /admin/feedback-office | frontend/src/pages/admin/AdminFeedbackOffice | ["SUPER_ADMIN", "QA_OFFICER", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "EXAMINATION_OFFICER"] |
| /admin/compliance-evidence | frontend/src/pages/admin/AdminComplianceEvidence | ["SUPER_ADMIN", "QA_OFFICER", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR", "REGULATORY_INSPECTOR", "ICT_ADMIN"] |
| /admin/regulatory-register | frontend/src/pages/admin/AdminRegulatoryRegister | ["SUPER_ADMIN", "QA_OFFICER", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR", "REGULATORY_INSPECTOR", "ICT_ADMIN"] |
| /admin/examiner-office | frontend/src/pages/admin/AdminExaminerOffice | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "EXAMINATION_OFFICER", "QA_OFFICER", "DEPUTY_PRINCIPAL", "AUDITOR"] |
| /admin/examiner-desk | frontend/src/pages/admin/ExaminerPortal | ["EXTERNAL_EXAMINER"] |
| /admin/performance-desk | frontend/src/pages/admin/AdminPerformanceDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "AUDITOR"], // A60 PERF |
| /trainer/question-bank | frontend/src/pages/trainer/TrainerQuestionBank |  |
| /trainer/quiz-studio | frontend/src/pages/trainer/TrainerQuizStudio |  |
| /trainer/quality-desk | frontend/src/pages/trainer/TrainerQualityDesk |  |
| /trainer/exam-office | frontend/src/pages/trainer/TrainerExamOffice |  |
| /trainer/report-incident | frontend/src/pages/trainer/TrainerReportIncident |  |
| /admin/question-bank | frontend/src/pages/admin/AdminQuestionBank | ["SUPER_ADMIN", "EXAMINATION_OFFICER", "QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "EXTERNAL_EXAMINER"], // A61 QBN |
| /admin/quality-desk | frontend/src/pages/admin/AdminQualityDesk | ["SUPER_ADMIN", "QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "REGISTRAR", "EXTERNAL_EXAMINER"], // A61 QA |
| /admin/exam-office | frontend/src/pages/admin/AdminExamOffice | ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "DEPARTMENT_HEAD"], // A61 EXM/EXO |
| /admin/security-desk | frontend/src/pages/admin/AdminSecurityDesk | ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"], // A61 SEC |
| /admin/data-governance | frontend/src/pages/admin/AdminDataGovernance | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "AUDITOR", "QA_OFFICER"], // A60 GOV |
| /admin/reports-hub | frontend/src/pages/admin/AdminReportsHub | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER", "AUDITOR", "EXAMINATION_OFFICER"], // A60 RPT |
| /admin/export-desk | frontend/src/pages/admin/AdminExportDesk | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "AUDITOR", "EXAMINATION_OFFICER", "QA_OFFICER", "PROGRAMME_COORDINATOR", "PRINCIPAL"], // A60 DATA |
| /admin/examiner-evidence | frontend/src/pages/admin/ExaminerEvidenceReview | ["EXTERNAL_EXAMINER", "SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "QA_OFFICER", "PRINCIPAL", "AUDITOR"], // A60 EXT010 |
| /admin/my-settings | frontend/src/pages/admin/AdminMySettings | ALL_STAFF |
| /admin/platform-desk | frontend/src/pages/admin/AdminPlatformDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"], // A60 LMS004-LMS040 |
| /admin/extensions-desk | frontend/src/pages/admin/AdminExtensionsDesk | ["SUPER_ADMIN", "ICT_ADMIN"], // A60 EXTN001-EXTN020 |
| /admin/customise-desk | frontend/src/pages/admin/AdminCustomiseDesk | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A60 EXTN009-EXTN018 |
| /admin/wellbeing-desk | frontend/src/pages/admin/AdminWellbeingDesk | ["SUPER_ADMIN", "COUNSELLOR", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "ICT_ADMIN"] |
| /admin/help-office | frontend/src/pages/admin/AdminHelpOffice | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "REGISTRAR", "LIBRARIAN", "COUNSELLOR", "PRINCIPAL"] |
| /admin/help-centre | frontend/src/pages/admin/AdminHelpCentre | ALL_STAFF |
| /admin/training-office | frontend/src/pages/admin/AdminTrainingOffice | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "COUNSELLOR", "DEPUTY_PRINCIPAL"] |
| /admin/path-desk | frontend/src/pages/admin/AdminPathDesk | ["SUPER_ADMIN", "QA_OFFICER", ...ACADEMIC_LEADS] |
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
| /trainer/acceptance-testing | frontend/src/pages/trainer/TrainerAcceptanceTesting |  |
| /trainer/authoring-studio | frontend/src/pages/trainer/TrainerAuthoringStudio |  |
| /trainer/ai-desk | frontend/src/pages/trainer/TrainerAiDesk |  |
| /admin/casework | frontend/src/pages/admin/StaffCaseworkDesk | ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "COUNSELLOR", "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A52 each queue is still limited by its own API gate |
| /admin/quality-control | frontend/src/pages/admin/QualityControlDashboard | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"], // A55 same as the server DEV gate; recording a run is limited server-side to the first three |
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
| /admin/accessibility-ops | frontend/src/pages/admin/AdminAccessibilityOps | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD"] |
| /admin/a42-console | frontend/src/pages/admin/AdminA42Console |  |
| /admin/a43-console | frontend/src/pages/admin/AdminA43Console |  |
| /admin/a44-console | frontend/src/pages/admin/AdminA44Console |  |
| /admin/a45-console | frontend/src/pages/admin/AdminA45Console |  |
| /admin/a46-console | frontend/src/pages/admin/AdminA46Console |  |
| /student/f | frontend/src/pages/features/FeaturePage |  |
| /student/f/:slug | frontend/src/pages/features/FeaturePage |  |
| /trainer/f | frontend/src/pages/features/FeaturePage |  |
| /trainer/f/:slug | frontend/src/pages/features/FeaturePage |  |
| /admin/f | frontend/src/pages/features/FeaturePage |  |
| /admin/f/:slug | frontend/src/pages/features/FeaturePage |  |
| /student/workspace | frontend/src/pages/workspace/WorkspaceArea |  |
| /student/workspace/:area | frontend/src/pages/workspace/WorkspaceArea |  |
| /student/workspace/:area/:code | frontend/src/pages/workspace/WorkspaceArea |  |
| /trainer/workspace | frontend/src/pages/workspace/WorkspaceArea |  |
| /trainer/workspace/:area | frontend/src/pages/workspace/WorkspaceArea |  |
| /trainer/workspace/:area/:code | frontend/src/pages/workspace/WorkspaceArea |  |
| /trainer/accessibility-desk | frontend/src/pages/trainer/TrainerAccessibilityDesk |  |
| /trainer/onboarding-desk | frontend/src/pages/trainer/TrainerOnboardingDesk |  |
| /trainer/gamification-desk | frontend/src/pages/trainer/TrainerGamificationDesk |  |
| /trainer/ai-trust-desk | frontend/src/pages/trainer/TrainerAiTrustDesk |  |
| /trainer/search-desk | frontend/src/pages/trainer/TrainerSearchDesk |  |
| /trainer/honest-assessment | frontend/src/pages/trainer/TrainerHonestAssessmentDesk |  |
| /trainer/live-control | frontend/src/pages/trainer/TrainerLiveControlDesk |  |
| /trainer/assignments-desk | frontend/src/pages/trainer/TrainerAssignmentsDesk |  |
| /trainer/mobile-tools | frontend/src/pages/trainer/TrainerMobileTools |  |
| /trainer/business-lab | frontend/src/pages/trainer/TrainerLabDesk |  |
| /trainer/files-library | frontend/src/pages/trainer/TrainerFilesDesk |  |
| /trainer/qa-peer-review | frontend/src/pages/trainer/TrainerQaPeerDesk |  |
| /trainer/appeals-help | frontend/src/pages/trainer/TrainerAppealsHelp |  |
| /trainer/grading-tools | frontend/src/pages/trainer/TrainerGradingTools |  |
| /trainer/attendance-tools | frontend/src/pages/trainer/TrainerAttendanceTools |  |
| /trainer/certificate-tools | frontend/src/pages/trainer/TrainerCertificateTools |  |
| /trainer/skills-practice | frontend/src/pages/trainer/TrainerSkillsPractice |  |
| /trainer/exam-day-tools | frontend/src/pages/trainer/TrainerExamDayTools |  |
| /trainer/competency-curriculum | frontend/src/pages/trainer/TrainerCompetencyCurriculum |  |
| /trainer/live-class-tools | frontend/src/pages/trainer/TrainerLiveClassTools |  |
| /trainer/simulation-labs | frontend/src/pages/trainer/TrainerSimulationLabs |  |
| /trainer/exam-bank-desk | frontend/src/pages/trainer/TrainerExamBankDesk |  |
| /trainer/library-workbench | frontend/src/pages/trainer/TrainerLibraryWorkbench |  |
| /trainer/practical-assessment | frontend/src/pages/trainer/TrainerPracticalDesk |  |
| /trainer/feedback-desk | frontend/src/pages/trainer/TrainerFeedbackDesk |  |
| /trainer/my-reports | frontend/src/pages/trainer/TrainerMyReportsDesk |  |
| /trainer/calendar-desk | frontend/src/pages/trainer/TrainerCalendarDesk |  |
| /trainer/analytics-desk | frontend/src/pages/trainer/TrainerAnalyticsDesk |  |
| /trainer/learner-insight-desk | frontend/src/pages/trainer/TrainerInsightDesk |  |
| /trainer/grade-boundaries-desk | frontend/src/pages/trainer/TrainerGradeBoundariesDesk |  |
| /trainer/reports-activity-desk | frontend/src/pages/trainer/TrainerReportsActivityDesk |  |
| /trainer/media-library-desk | frontend/src/pages/trainer/TrainerMediaLibraryDesk |  |
| /trainer/referrals-desk | frontend/src/pages/trainer/TrainerReferralsDesk |  |
| /trainer/exam-day-office-desk | frontend/src/pages/trainer/TrainerExamDayOfficeDesk |  |
| /trainer/course-extras-desk | frontend/src/pages/trainer/TrainerCourseExtrasDesk |  |
| /trainer/my-reading-desk | frontend/src/pages/trainer/TrainerMyReadingDesk |  |
| /trainer/knowledge-sources-desk | frontend/src/pages/trainer/TrainerKnowledgeSourcesDesk |  |
| /trainer/assignment-release-desk | frontend/src/pages/trainer/TrainerAssignmentReleaseDesk |  |
| /trainer/quiz-question-tools-desk | frontend/src/pages/trainer/TrainerQuizQuestionToolsDesk |  |
| /trainer/file-operations-desk | frontend/src/pages/trainer/TrainerFileOperationsDesk |  |
| /trainer/question-quality-desk | frontend/src/pages/trainer/TrainerQuestionQualityDesk |  |
| /trainer/attendance-cases-desk | frontend/src/pages/trainer/TrainerAttendanceCasesDesk |  |
| /trainer/competency-records-desk | frontend/src/pages/trainer/TrainerCompetencyRecordsDesk |  |
| /trainer/role-dashboards-desk | frontend/src/pages/trainer/TrainerRoleDashboardsDesk |  |
| /trainer/early-warning-scores-desk | frontend/src/pages/trainer/TrainerEarlyWarningScoresDesk |  |
| /trainer/my-research-desk | frontend/src/pages/trainer/TrainerMyResearchDesk |  |
| /trainer/course-workbench | frontend/src/pages/trainer/TrainerCourseWorkbench |  |
| /trainer/portfolio-review-desk | frontend/src/pages/trainer/TrainerPortfolioReviewDesk |  |
| /trainer/messages-alerts-desk | frontend/src/pages/trainer/TrainerMessagesAlertsDesk |  |
| /trainer/ai-oversight-desk | frontend/src/pages/trainer/TrainerAiOversightDesk |  |
| /trainer/learner-support-desk | frontend/src/pages/trainer/TrainerLearnerSupportDesk |  |
| /trainer/teaching-practice-desk | frontend/src/pages/trainer/TrainerTeachingPracticeDesk |  |
| /trainer/badge-award-desk | frontend/src/pages/trainer/TrainerBadgeAwardDesk66Page |  |
| /trainer/path-viewer-desk | frontend/src/pages/trainer/TrainerPathViewerDesk66Page |  |
| /trainer/peer-threads-desk | frontend/src/pages/trainer/TrainerPeerThreadsDesk66Page |  |
| /trainer/integrity-cases-desk | frontend/src/pages/trainer/TrainerIntegrityCasesDesk66Page |  |
| /trainer/oral-review-desk | frontend/src/pages/trainer/TrainerOralReviewDesk66Page |  |
| /trainer/teaching-checks-desk | frontend/src/pages/trainer/TrainerTeachingChecksDesk66Page |  |
| /trainer/embeds-desk | frontend/src/pages/trainer/TrainerEmbedsDesk66Page |  |
| /trainer/help-answers-desk | frontend/src/pages/trainer/TrainerHelpAnswersDesk66Page |  |
| /trainer/assessment-snapshots-desk | frontend/src/pages/trainer/TrainerSnapshotsDesk66Page |  |
| /trainer/sign-out-desk | frontend/src/pages/trainer/TrainerSignOutDesk66Page |  |
| /admin/workspace | frontend/src/pages/workspace/WorkspaceArea |  |
| /admin/workspace/:area | frontend/src/pages/workspace/WorkspaceArea |  |
| /admin/workspace/:area/:code | frontend/src/pages/workspace/WorkspaceArea |  |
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
| /admin/testing-desk | frontend/src/pages/admin/AdminTestingDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"], // A62 |
| /admin/authoring-studio | frontend/src/pages/admin/AdminAuthoringStudio | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A62 |
| /admin/administration-desk | frontend/src/pages/admin/AdminAdministrationDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR"], // A62 |
| /admin/discussion-desk | frontend/src/pages/admin/AdminDiscussionDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A62 |
| /admin/developer-desk | frontend/src/pages/admin/AdminDeveloperDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"], // A62 |
| /admin/release-desk | frontend/src/pages/admin/AdminReleaseDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], // A62 |
| /admin/ai-desk | frontend/src/pages/admin/AdminAiDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "AUDITOR"], // A62 |
| /admin/reliability-desk | frontend/src/pages/admin/AdminReliabilityDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL"], // A63 |
| /admin/accessibility-desk | frontend/src/pages/admin/AdminAccessibilityDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "AUDITOR", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "COUNSELLOR"], // A63 |
| /admin/onboarding-desk | frontend/src/pages/admin/AdminOnboardingDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "HR_OFFICER"], // A63 |
| /admin/integrity-desk | frontend/src/pages/admin/AdminIntegrityDesk | ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "AUDITOR", "REGULATORY_INSPECTOR"], // A63 |
| /admin/support-desk | frontend/src/pages/admin/AdminSupportDesk | ["SUPER_ADMIN", "REGISTRAR", "COUNSELLOR", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], // A63 |
| /admin/gamification-desk | frontend/src/pages/admin/AdminGamificationDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "DEPARTMENT_HEAD"], // A63 |
| /admin/ai-trust-desk | frontend/src/pages/admin/AdminAiTrustDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A63 |
| /admin/search-desk | frontend/src/pages/admin/AdminSearchDesk | ["SUPER_ADMIN", "ICT_ADMIN", "LIBRARIAN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A63 |
| /admin/live-control | frontend/src/pages/admin/AdminLiveControlDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR"], // A63 |
| /admin/assignments-desk | frontend/src/pages/admin/AdminAssignmentsDesk | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR"], // A64 |
| /admin/mobile-ops | frontend/src/pages/admin/AdminMobileOpsDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A64 |
| /admin/business-lab | frontend/src/pages/admin/AdminLabDesk | ["SUPER_ADMIN", "ICT_ADMIN"], // A64 |
| /admin/files-library | frontend/src/pages/admin/AdminFilesDesk | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "LIBRARIAN"], // A64 |
| /admin/qa-peer-review | frontend/src/pages/admin/AdminQaPeerDesk | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "EXAMINATION_OFFICER", "EXTERNAL_EXAMINER", "AUDITOR"], // A64 |
| /admin/enrolment-desk | frontend/src/pages/admin/AdminEnrolmentDesk | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "ICT_ADMIN"], // A64 |
| /admin/appeals-office | frontend/src/pages/admin/AdminAppealsOffice | ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR"], // A64 |
| /admin/grading-office | frontend/src/pages/admin/AdminGradingOffice | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR"], // A64 |
| /admin/attendance-office | frontend/src/pages/admin/AdminAttendanceOffice | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A64 |
| /admin/certificate-office | frontend/src/pages/admin/AdminCertificateOffice | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "QA_OFFICER", "AUDITOR", "PROGRAMME_COORDINATOR"], // A64 |
| /admin/skills-practice | frontend/src/pages/admin/AdminSkillsPractice | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER"], // A64 |
| /admin/exam-security-desk | frontend/src/pages/admin/AdminExamSecurityDesk | ["SUPER_ADMIN", "EXAMINATION_OFFICER", "PRINCIPAL", "REGISTRAR", "QA_OFFICER", "AUDITOR"], // A64 |
| /admin/competency-curriculum | frontend/src/pages/admin/AdminCompetencyCurriculum | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "EXAMINATION_OFFICER", "AUDITOR"], // A64 |
| /admin/live-class-tools | frontend/src/pages/admin/AdminLiveClassTools | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "ICT_ADMIN"], // A64 |
| /admin/simulation-labs | frontend/src/pages/admin/AdminSimulationLabs | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "AUDITOR"], // A64 |
| /admin/exam-bank-desk | frontend/src/pages/admin/AdminExamBankDesk | ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A65 |
| /admin/library-workbench | frontend/src/pages/admin/AdminLibraryWorkbench | ["SUPER_ADMIN", "LIBRARIAN", "ICT_ADMIN", "QA_OFFICER", "REGISTRAR"], // A65 |
| /admin/practical-office | frontend/src/pages/admin/AdminPracticalOffice | ["SUPER_ADMIN", "EXAMINATION_OFFICER", "QA_OFFICER", "PROGRAMME_COORDINATOR", "AUDITOR", "REGISTRAR", "PRINCIPAL"], // A65 |
| /admin/feedback-quality-desk | frontend/src/pages/admin/AdminFeedbackQualityDesk | ["SUPER_ADMIN", "QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "COUNSELLOR", "REGISTRAR", "LIBRARIAN", "AUDITOR"], // A65 |
| /admin/usability-desk | frontend/src/pages/admin/AdminUsabilityDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "AUDITOR", "PROGRAMME_COORDINATOR"], // A65 |
| /admin/calendar-desk | frontend/src/pages/admin/AdminCalendarDesk | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "AUDITOR"], // A65 |
| /admin/analytics-trust | frontend/src/pages/admin/AdminAnalyticsTrustDesk | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR", "REGISTRAR", "DEPARTMENT_HEAD", "ICT_ADMIN", "AUDITOR"], // A65 |
| /admin/result-approval-watch-desk | frontend/src/pages/admin/AdminResultApprovalWatchDesk | ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER"], // A65 |
| /admin/people-lookup-desk | frontend/src/pages/admin/AdminPeopleLookupDesk | ["SUPER_ADMIN", "ICT_ADMIN"], // A65 |
| /admin/examiner-export-desk | frontend/src/pages/admin/AdminExaminerExportDesk | ["EXTERNAL_EXAMINER"], // A65 |
| /admin/examiner-trail-desk | frontend/src/pages/admin/AdminExaminerTrailDesk | ["SUPER_ADMIN", "QA_OFFICER", "REGISTRAR", "EXAMINATION_OFFICER", "PRINCIPAL"], // A65 |
| /admin/grade-boundaries-desk | frontend/src/pages/admin/AdminGradeBoundariesDesk | ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A65 |
| /admin/scheduled-reports-desk | frontend/src/pages/admin/AdminScheduledReportsDesk | ALL_STAFF, // A65 |
| /admin/regulator-returns-desk | frontend/src/pages/admin/AdminRegulatorReturnsDesk | ["SUPER_ADMIN", "REGISTRAR", "QA_OFFICER", "PRINCIPAL", "ICT_ADMIN", "DEPUTY_PRINCIPAL"], // A65 |
| /admin/media-library-desk | frontend/src/pages/admin/AdminMediaLibraryDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A65 |
| /admin/books-of-account-desk | frontend/src/pages/admin/AdminBooksOfAccountDesk | ["SUPER_ADMIN", "FINANCE_OFFICER", "ACCOUNTANT", "PRINCIPAL"], // A65 |
| /admin/kuccps-codes-desk | frontend/src/pages/admin/AdminKuccpsCodesDesk | ["SUPER_ADMIN", "REGISTRAR", "ADMISSIONS_OFFICER"], // A65 |
| /admin/support-actions-desk | frontend/src/pages/admin/AdminSupportActionsDesk | ["SUPER_ADMIN", "REGISTRAR", "COUNSELLOR", "ICT_ADMIN", "QA_OFFICER"], // A65 |
| /admin/exam-day-office-desk | frontend/src/pages/admin/AdminExamDayOfficeDesk | ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER"], // A65 |
| /admin/library-staff-desk | frontend/src/pages/admin/AdminLibraryStaffDesk | ["SUPER_ADMIN", "LIBRARIAN", "ICT_ADMIN"], // A65 |
| /admin/knowledge-sources-desk | frontend/src/pages/admin/AdminKnowledgeSourcesDesk | ["SUPER_ADMIN", "QA_OFFICER"], // A65 |
| /admin/credentials-desk | frontend/src/pages/admin/AdminCredentialsDesk | ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER", "ICT_ADMIN"], // A65 |
| /admin/institutional-oversight-desk | frontend/src/pages/admin/AdminInstitutionalOversightDesk | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER", "AUDITOR", "EXAMINATION_OFFICER"], // A65 |
| /admin/registrar-actions-desk | frontend/src/pages/admin/AdminRegistrarActionsDesk | ["SUPER_ADMIN", "REGISTRAR", "AUDITOR"], // A65 |
| /admin/policy-compliance-desk | frontend/src/pages/admin/AdminPolicyComplianceDesk | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], // A65 |
| /admin/extension-tools-desk | frontend/src/pages/admin/AdminExtensionToolsDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A65 |
| /admin/file-operations-desk | frontend/src/pages/admin/AdminFileOperationsDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER"], // A65 |
| /admin/data-ownership-desk | frontend/src/pages/admin/AdminDataOwnershipDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER"], // A65 |
| /admin/security-scans-privacy-desk | frontend/src/pages/admin/AdminSecurityScansPrivacyDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], // A65 |
| /admin/question-quality-desk | frontend/src/pages/admin/AdminQuestionQualityDesk | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"], // A65 |
| /admin/attendance-cases-desk | frontend/src/pages/admin/AdminAttendanceCasesDesk | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "REGISTRAR", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A65 |
| /admin/quality-review-cases-desk | frontend/src/pages/admin/AdminQualityReviewCasesDesk | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "REGISTRAR", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], // A65 |
| /admin/path-rules-desk | frontend/src/pages/admin/AdminPathRulesDesk | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"], // A65 |
| /admin/compliance-evidence-desk | frontend/src/pages/admin/AdminComplianceEvidenceDesk | ["SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "ICT_ADMIN"], // A65 |
| /admin/competency-catalogue-desk | frontend/src/pages/admin/AdminCompetencyCatalogueDesk | ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "EXAMINATION_OFFICER"], // A65 |
| /admin/role-dashboards-desk | frontend/src/pages/admin/AdminRoleDashboardsDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "REGISTRAR", "QA_OFFICER", "EXAMINATION_OFFICER", "COUNSELLOR"], // A65 |
| /admin/early-warning-model-desk | frontend/src/pages/admin/AdminEarlyWarningModelDesk | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR", "REGISTRAR", "DEPARTMENT_HEAD"], // A65 |
| /admin/research-office-desk | frontend/src/pages/admin/AdminResearchOfficeDesk | ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"], // A65 |
| /admin/course-lifecycle-desk | frontend/src/pages/admin/AdminCourseLifecycleDesk | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER"], // A65 |
| /admin/content-review-desk | frontend/src/pages/admin/AdminContentReviewDesk | ["SUPER_ADMIN", "QA_OFFICER", "PROGRAMME_COORDINATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD"], // A65 |
| /admin/security-resilience-desk | frontend/src/pages/admin/AdminSecurityResilienceDesk | ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "QA_OFFICER"], // A65 |
| /admin/institutional-reports-desk | frontend/src/pages/admin/AdminInstitutionalReportsDesk | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "FINANCE_OFFICER", "QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD", "ICT_ADMIN"], // A65 |
| /admin/portfolio-review-desk | frontend/src/pages/admin/AdminPortfolioReviewDesk | ["SUPER_ADMIN", "REGISTRAR", "QA_OFFICER", "AUDITOR", "PRINCIPAL", "DEPARTMENT_HEAD"], // A65 |
| /admin/proctoring-desk | frontend/src/pages/admin/AdminProctoringDesk | ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "AUDITOR", "QA_OFFICER"], // A65 |
| /admin/messages-alerts-desk | frontend/src/pages/admin/AdminMessagesAlertsDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "AUDITOR", "QA_OFFICER"], // A65 |
| /admin/backup-schedules-desk | frontend/src/pages/admin/AdminBackupSchedulesDesk | ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "QA_OFFICER"], // A65 |
| /admin/ai-oversight-desk | frontend/src/pages/admin/AdminAiOversightDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "AUDITOR"], // A65 |
| /admin/certificate-office-desk | frontend/src/pages/admin/AdminCertificateOfficeDesk | ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "QA_OFFICER"], // A65 |
| /admin/learner-support-desk | frontend/src/pages/admin/AdminLearnerSupportDesk | ["SUPER_ADMIN", "COUNSELLOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR"], // A65 |
| /admin/trainer-oversight-desk | frontend/src/pages/admin/AdminTrainerOversightDesk | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "EXAMINATION_OFFICER", "REGISTRAR", "COUNSELLOR", "HR_OFFICER", "QA_OFFICER"], // A65 |
| /admin/security-privacy-desk | frontend/src/pages/admin/AdminSecurityPrivacyDesk | ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "AUDITOR", "REGISTRAR", "HR_OFFICER"], // A65 |
| /admin/access-operations-desk | frontend/src/pages/admin/AdminAccessOpsDesk | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "REGISTRAR"], // A65 |
| /admin/badge-studio-desk | frontend/src/pages/admin/AdminBadgeStudioDesk66Page | ["SUPER_ADMIN", "PROGRAMME_COORDINATOR"], // A66 |
| /admin/path-viewer-desk | frontend/src/pages/admin/AdminPathViewerDesk66Page | ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], // A66 |
| /admin/stores-refunds-desk | frontend/src/pages/admin/AdminFinanceStoresDesk66Page | ["SUPER_ADMIN", "FINANCE_OFFICER", "ACCOUNTANT", "ICT_ADMIN"], // A66 |
| /admin/campus-events-desk | frontend/src/pages/admin/AdminEventsPublishDesk66Page | ["SUPER_ADMIN", "REGISTRAR"], // A66 |
| /admin/audit-permissions-desk | frontend/src/pages/admin/AdminAuditPermissionsDesk66Page | ["SUPER_ADMIN", "AUDITOR", "QA_OFFICER", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A66 |
| /admin/oral-review-desk | frontend/src/pages/admin/AdminOralReviewDesk66Page | ["SUPER_ADMIN", "EXAMINATION_OFFICER"], // A66 |
| /admin/support-queue-desk | frontend/src/pages/admin/AdminSupportQueueDesk66Page | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR"], // A66 |
| /admin/privacy-register-desk | frontend/src/pages/admin/AdminPrivacyRegisterDesk66Page | ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "REGULATORY_INSPECTOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A66 |
| /admin/lifecycle-desk | frontend/src/pages/admin/AdminLifecycleDesk66Page | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A66 |
| /admin/report-hub-desk | frontend/src/pages/admin/AdminReportHubDesk66Page | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER", "ICT_ADMIN", "EXAMINATION_OFFICER", "FINANCE_OFFICER"], // A66 |
| /admin/export-jobs-desk | frontend/src/pages/admin/AdminExportJobsDesk66Page | ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER", "PROGRAMME_COORDINATOR"], // A66 |
| /admin/migration-check-desk | frontend/src/pages/admin/AdminMigrationDesk66Page | ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR"], // A66 |
| /admin/assessment-snapshots-desk | frontend/src/pages/admin/AdminSnapshotsDesk66Page | ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // A66 |
| /admin/placement-matches-desk | frontend/src/pages/admin/AdminPlacementMatchesDesk66Page | ["SUPER_ADMIN", "ATTACHMENT_OFFICER", "REGISTRAR", "PROGRAMME_COORDINATOR"], // A66 |
| /admin/official-timetable-desk | frontend/src/pages/admin/B7OfficialTimetableDeskPage | ["AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B7 tvc |
| /admin/finance-access-desk | frontend/src/pages/admin/B7FinanceAccessDeskPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B7 tvc |
| /admin/odel-standards-desk | frontend/src/pages/admin/B7OdelStandardsDeskPage | ["AUDITOR", "BOARD_MEMBER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "REGULATORY_INSPECTOR", "SUPER_ADMIN"], // B7 tvc |
| /admin/assessment-bodies-desk | frontend/src/pages/admin/B7AssessmentBodiesDeskPage | ["AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B7 tvc |
| /student/equality | frontend/src/pages/student/B7StudentEqualityPage |  |
| /trainer/observations | frontend/src/pages/trainer/B7TrainerObservationsPage |  |
| /admin/equality-monitoring | frontend/src/pages/admin/B7EqualityMonitoringPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B7 qa |
| /admin/quality-assurance-desk | frontend/src/pages/admin/B7QualityAssuranceDeskPage | ["AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B7 qa |
| /student/support-plan | frontend/src/pages/student/B7StudentSupportPlanPage |  |
| /admin/wellbeing-reporting-desk | frontend/src/pages/admin/B7WellbeingReportingDeskPage | ["BOARD_MEMBER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B7 cnl |
| /admin/counselling-casework-desk | frontend/src/pages/admin/B7CounsellingCaseworkDeskPage | ["COUNSELLOR", "SUPER_ADMIN"], // B7 cnl |
| /trainer/workplace-assessments | frontend/src/pages/trainer/B7TrainerAssessmentsPage |  |
| /admin/attachment-assurance-desk | frontend/src/pages/admin/B7AttachmentAssuranceDeskPage | ["ATTACHMENT_OFFICER", "AUDITOR", "CAREER_OFFICER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "SUPER_ADMIN"], // B7 att |
| /admin/attachment-agreements-desk | frontend/src/pages/admin/B6AttachmentDeskPage | ["ATTACHMENT_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 att |
| /trainer/desk | frontend/src/pages/trainer/B10TrainerDeskPage |  |
| /employer/desk | frontend/src/pages/employer/B10EmployerDeskPage |  |
| /employer/attachment-agreements | frontend/src/pages/employer/B6EmployerAgreementPage |  |
| /student/attachment-agreement | frontend/src/pages/student/B6StudentAgreementPage |  |
| /admin/quality-compliance-desk | frontend/src/pages/admin/B6QualityComplianceDeskPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN", "TRAINER"], // B6 qms |
| /admin/ict-security-desk | frontend/src/pages/admin/B6IctSecurityDeskPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B6 ict |
| /admin/data-protection-desk | frontend/src/pages/admin/B6DataProtectionDeskPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 dpr |
| /student/contact-preferences | frontend/src/pages/student/B6StudentPreferencesPage |  |
| /student/surveys | frontend/src/pages/student/B6StudentSurveysPage |  |
| /employer/data-sharing | frontend/src/pages/employer/B6EmployerSharingPage |  |
| /employer/messages | frontend/src/pages/employer/B6EmployerMessagesPage |  |
| /employer/alumni-openings | frontend/src/pages/employer/B6EmployerOpportunitiesPage |  |
| /employer/feedback | frontend/src/pages/employer/B6EmployerFeedbackPage |  |
| /employer/completion | frontend/src/pages/employer/B6EmployerCompletionPage |  |
| /employer/trainees | frontend/src/pages/employer/B6EmployerTraineesPage |  |
| /employer/team | frontend/src/pages/employer/B6EmployerTeamPage |  |
| /alumni/surveys | frontend/src/pages/alumni/B6AlumniSurveysPage |  |
| /alumni/contact-preferences | frontend/src/pages/alumni/B6AlumniPreferencesPage |  |
| /alumni/messages | frontend/src/pages/alumni/B6AlumniMessagesPage |  |
| /alumni/corrections | frontend/src/pages/alumni/B6AlumniCorrectionsPage |  |
| /alumni/opportunity-board | frontend/src/pages/alumni/B6AlumniBoardPage |  |
| /alumni/profile | frontend/src/pages/alumni/B6AlumniProfilePage |  |
| /admin/employer-feedback | frontend/src/pages/admin/B6FeedbackStaffPage | ["ATTACHMENT_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng |
| /admin/placement-completion-review | frontend/src/pages/admin/B6CompletionReviewPage | ["ATTACHMENT_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng |
| /admin/alumni-desk | frontend/src/pages/admin/B6AlumniDeskPage | ["CAREER_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng |
| /admin/retention-desk | frontend/src/pages/admin/B6RetentionDeskPage | ["ATTACHMENT_OFFICER", "AUDITOR", "COUNSELLOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng |
| /admin/data-sharing-desk | frontend/src/pages/admin/B6SharingDeskPage | ["ATTACHMENT_OFFICER", "AUDITOR", "CAREER_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng |
| /admin/communications-desk | frontend/src/pages/admin/B6CommsDeskPage | ["ATTACHMENT_OFFICER", "AUDITOR", "CAREER_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng |
| /admin/survey-studio | frontend/src/pages/admin/B6SurveyStudioPage | ["AUDITOR", "CAREER_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B6 eng |
| /admin/attachment-desk | frontend/src/pages/admin/B5AttachmentDeskPage | ["ATTACHMENT_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B5 att |
| /admin/scholarship-committee | frontend/src/pages/admin/B5ScholarshipCommitteePage | ["AUDITOR", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B5 std |
| /student/scholarships | frontend/src/pages/student/B5StudentScholarshipsPage |  |
| /admin/command-injection-review | frontend/src/pages/admin/B5CommandInjectionPage | ["AUDITOR", "ICT_ADMIN", "QA_OFFICER", "SUPER_ADMIN"], // B5 scr |
| /admin/inspection-findings | frontend/src/pages/admin/B5InspectionFindingsPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGULATORY_INSPECTOR", "SUPER_ADMIN"], // B5 rin |
| /admin/control-testing | frontend/src/pages/admin/B5ControlTestingPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B5 aud |
| /admin/root-cause-analysis | frontend/src/pages/admin/B4RootCausePage | ["AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "SUPER_ADMIN"], // B4 qa |
| /admin/programme-resource-requests | frontend/src/pages/admin/B4ResourceRequestsPage | ["ACCOUNTANT", "AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "PROGRAMME_COORDINATOR", "REGISTRAR", "SUPER_ADMIN"], // B4 hod |
| /admin/exec-department-spend | frontend/src/pages/admin/B4ExecDepartmentSpendPage | ["ACCOUNTANT", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B4 executive |
| /admin/processor-contract-checks | frontend/src/pages/admin/B4ContractChecksPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B4 dpr |
| /admin/breach-notification-assessment | frontend/src/pages/admin/B4NotificationAssessmentPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B4 dpr |
| /admin/retention-exceptions | frontend/src/pages/admin/B4RetentionExceptionsPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B4 dpr |
| /admin/chain-integrity | frontend/src/pages/admin/B3ChainIntegrityPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B3 workflow |
| /admin/policy-approvals | frontend/src/pages/admin/B3PolicyApprovalsPage | ["AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 workflow |
| /admin/delegation-limits | frontend/src/pages/admin/B3DelegationLimitsPage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "AUDITOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 workflow |
| /admin/reversal-follow-up | frontend/src/pages/admin/B3ReversalFollowUpPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B3 workflow |
| /admin/threshold-history | frontend/src/pages/admin/B3ThresholdHistoryPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B3 workflow |
| /admin/hr-gate-coverage | frontend/src/pages/admin/B3GateCoveragePage | ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr |
| /admin/hr-minimisation | frontend/src/pages/admin/B3MinimisationPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr |
| /admin/grievance-routing | frontend/src/pages/admin/B3GrievanceRoutingPage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr |
| /admin/hr-retention | frontend/src/pages/admin/B3RetentionPage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr |
| /admin/record-corrections | frontend/src/pages/admin/B3CorrectionQueuePage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr |
| /admin/my-record-correction | frontend/src/pages/admin/B3RecordCorrectionPage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN", "TRAINER"], // B3 hr |
| /admin/hr-reports | frontend/src/pages/admin/B3HrReportsPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr |
| /admin/hr-doc-access | frontend/src/pages/admin/B3DocAccessPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"], // B3 hr |
| /admin/board-access | frontend/src/pages/admin/B3BoardAccessPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 governance |
| /admin/performance-targets | frontend/src/pages/admin/B3PerformanceTargetsPage | ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B3 governance |
| /admin/regulatory-deadlines | frontend/src/pages/admin/B3RegulatoryDeadlinesPage | ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 governance |
| /admin/restricted-reports | frontend/src/pages/admin/B3RestrictedReportsPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 governance |
| /admin/policy-reviews | frontend/src/pages/admin/B3PolicyReviewsPage | ["ADMISSIONS_OFFICER", "AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 governance |
| /student/requests | frontend/src/pages/student/B9RequestsPage |  |
| /student/data-responses | frontend/src/pages/student/B10MyDataResponsesPage |  |
| /student/registration-slip | frontend/src/pages/student/B10RegistrationSlipPage |  |
| /alumni/events-engagement | frontend/src/pages/alumni/B10EventsEngagementPage |  |
| /alumni/requests | frontend/src/pages/alumni/B9RequestsPage |  |
| /trainer/notices | frontend/src/pages/trainer/B9NoticesPage |  |
| /admin/service-requests | frontend/src/pages/admin/B9ServiceQueuePage | ["SUPER_ADMIN", "REGISTRAR", "FINANCE_OFFICER", "CAREER_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL"], // B9 |
| /admin/staff-notices | frontend/src/pages/admin/B9NoticesPage | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "HR_OFFICER", "DEPARTMENT_HEAD", "QA_OFFICER", "COUNSELLOR", "CAREER_OFFICER", "FINANCE_OFFICER", "ADMISSIONS_OFFICER", "PROGRAMME_COORDINATOR", "ATTACHMENT_OFFICER", "ICT_ADMIN", "LIBRARIAN", "EXAMINATION_OFFICER", "ACCOUNTANT", "AUDITOR"], // B9 |
| /admin/development-needs | frontend/src/pages/admin/B9NeedsPage | ["SUPER_ADMIN", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "HR_OFFICER"], // B9 |
| /admin/career-desk | frontend/src/pages/admin/B9CareerDeskPage | ["SUPER_ADMIN", "CAREER_OFFICER", "COUNSELLOR", "DEPUTY_PRINCIPAL", "PRINCIPAL"], // B9 |
| /admin/department-desk | frontend/src/pages/admin/B10DepartmentDeskPage | ["SUPER_ADMIN", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR"], // B10 |
| /admin/programme-desk | frontend/src/pages/admin/B10ProgrammeDeskPage | ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR"], // B10 |
| /admin/registry-control | frontend/src/pages/admin/B10RegistryControlPage | ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR"], // B10 |
| /admin/service-assurance | frontend/src/pages/b12/B12ServiceAssurancePage | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "HR_OFFICER", "ICT_ADMIN", "AUDITOR", "QA_OFFICER", "COUNSELLOR"], // B12 |
| /admin/identity-controls | frontend/src/pages/b12/B12IdentityControlsPage | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "AUDITOR", "QA_OFFICER"], // B12 |
| /admin/assessment-evidence | frontend/src/pages/b12/B12AssessmentEvidencePage | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "EXAMINATION_OFFICER", "ICT_ADMIN", "AUDITOR", "QA_OFFICER", "REGULATORY_INSPECTOR"], // B12 |
| /admin/career-appointments | frontend/src/pages/b12/B12StaffCareerPage | ["SUPER_ADMIN", "CAREER_OFFICER"], // B12 |
| /student/career-appointments | frontend/src/pages/b12/B12StudentCareerPage |  |
| /admin/platform-assurance | frontend/src/pages/admin/B10PlatformAssurancePage | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "AUDITOR", "QA_OFFICER"], // B10 |
| /admin/data-governance-desk | frontend/src/pages/admin/B10DprDeskPage | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "ICT_ADMIN", "AUDITOR"], // B10 |
| /admin/audit-desk | frontend/src/pages/admin/B9AuditDeskPage | ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "HR_OFFICER", "DEPARTMENT_HEAD", "QA_OFFICER", "COUNSELLOR", "CAREER_OFFICER", "FINANCE_OFFICER", "ADMISSIONS_OFFICER", "PROGRAMME_COORDINATOR", "ATTACHMENT_OFFICER", "ICT_ADMIN", "LIBRARIAN", "EXAMINATION_OFFICER", "ACCOUNTANT", "AUDITOR"], // B9 |
| /admin/inspection-desk | frontend/src/pages/admin/B9InspectionDeskPage | ["SUPER_ADMIN", "REGISTRAR", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGULATORY_INSPECTOR"], // B9 |
| /admin/board-library | frontend/src/pages/admin/B3BoardLibraryPage | ["BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 governance |
| /admin/board-reports | frontend/src/pages/admin/B3BoardReportsPage | ["ADMISSIONS_OFFICER", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 governance |
| /admin/exec-staff-performance | frontend/src/pages/admin/B3ExecStaffPerformancePage | ["AUDITOR", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B3 executive |
| /admin/exec-risks | frontend/src/pages/admin/B3ExecRisksPage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN", "TRAINER"], // B3 executive |
| /admin/exec-budget | frontend/src/pages/admin/B3ExecBudgetPage | ["ACCOUNTANT", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B3 executive |
| /admin/exec-delivery | frontend/src/pages/admin/B3ExecDeliveryPage | ["DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 executive |
| /admin/exec-trends | frontend/src/pages/admin/B3ExecTrendsPage | ["DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 executive |
| /admin/exec-overview | frontend/src/pages/admin/B3ExecOverviewPage | ["DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B3 executive |
| /applicant/correspondence | frontend/src/pages/applicant/B3ApplicantCorrespondencePage |  |
| /applicant/eligibility | frontend/src/pages/applicant/B3ApplicantEligibilityPage |  |
| /applicant/requirements | frontend/src/pages/applicant/B3ApplicantRequirementsPage |  |
| /applicant/privacy | frontend/src/pages/applicant/B3ApplicantNoticePage |  |
| /admin/applicant-comms | frontend/src/pages/admin/B3CommsComposerPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant |
| /admin/applicant-audit-trail | frontend/src/pages/admin/B3AuditTrailPage | ["ADMISSIONS_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant |
| /admin/capacity-watch | frontend/src/pages/admin/B3CapacityWatchPage | ["ADMISSIONS_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant |
| /admin/admission-statistics | frontend/src/pages/admin/B3AdmissionStatisticsPage | ["ADMISSIONS_OFFICER", "AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant |
| /admin/applicant-duplicates | frontend/src/pages/admin/B3DuplicatesPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant |
| /admin/eligibility-check | frontend/src/pages/admin/B3EligibilityPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant |
| /admin/doc-checklist | frontend/src/pages/admin/B3DocChecklistConfigPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant |
| /admin/applicant-notice | frontend/src/pages/admin/B3NoticeAdminPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B3 applicant |
| /admin/workflow-performance | frontend/src/pages/admin/WorkflowPerformancePage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow |
| /admin/hr-workforce | frontend/src/pages/admin/HrWorkforcePage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /admin/governance-dashboard | frontend/src/pages/admin/GovernanceDashboardPage | ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance |
| /admin/admissions-overview | frontend/src/pages/admin/AdmissionsOverviewPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant |
| /admin/governance-record-gate | frontend/src/pages/admin/RecordGatePage | ["AUDITOR", "ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance |
| /admin/governance-security | frontend/src/pages/admin/SecurityExceptionsPage | ["AUDITOR", "ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance |
| /admin/governance-capabilities | frontend/src/pages/admin/CapabilityMatrixPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance |
| /admin/governance-library | frontend/src/pages/admin/BoardLibraryPage | ["BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance |
| /admin/governance-packs | frontend/src/pages/admin/BoardPacksPage | ["BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"], // B2 governance |
| /admin/governance-conflicts | frontend/src/pages/admin/ConflictOfInterestPage | ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], // B2 governance |
| /admin/governance-attendance | frontend/src/pages/admin/MeetingAttendancePage | ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 governance |
| /admin/governance-committees | frontend/src/pages/admin/CommitteeRosterPage | ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 governance |
| /admin/governance-objectives | frontend/src/pages/admin/StrategicObjectivesPage | ["AUDITOR", "BOARD_MEMBER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "HR_OFFICER", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 governance |
| /admin/governance-desk | frontend/src/pages/admin/GovernanceHubPage | ["AUDITOR", "BOARD_MEMBER", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 governance |
| /admin/hr-roster | frontend/src/pages/admin/HrDepartmentRosterPage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /admin/hr-grievances | frontend/src/pages/admin/HrGrievanceDeskPage | ["HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /admin/hr-offboarding | frontend/src/pages/admin/HrOffboardingDeskPage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /admin/hr-appraisal-desk | frontend/src/pages/admin/HrAppraisalDeskPage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /admin/hr-attendance-desk | frontend/src/pages/admin/HrAttendanceDeskPage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /admin/hr-leave-desk | frontend/src/pages/admin/HrLeaveDeskPage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /admin/hr-contracts | frontend/src/pages/admin/HrContractsDeskPage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /admin/hr-personnel | frontend/src/pages/admin/HrPersonnelFilePage | ["DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /admin/hr-recruitment | frontend/src/pages/admin/HrRecruitmentPage | ["DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /admin/hr-desk | frontend/src/pages/admin/HrHubPage | ["DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], // B2 hr |
| /trainer/my-grievance | frontend/src/pages/trainer/TrainerStaffGrievancePage |  |
| /admin/my-grievance | frontend/src/pages/admin/StaffGrievancePage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 hr |
| /trainer/my-appraisal | frontend/src/pages/trainer/TrainerStaffAppraisalPage |  |
| /admin/my-appraisal | frontend/src/pages/admin/StaffAppraisalPage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 hr |
| /trainer/my-attendance | frontend/src/pages/trainer/TrainerStaffAttendancePage |  |
| /admin/my-attendance | frontend/src/pages/admin/StaffAttendancePage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 hr |
| /trainer/my-leave | frontend/src/pages/trainer/TrainerStaffLeavePage |  |
| /admin/my-leave | frontend/src/pages/admin/StaffLeavePage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 hr |
| /admin/admissions-retention | frontend/src/pages/admin/AdmissionsRetentionPage | ["DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant |
| /admin/admissions-support | frontend/src/pages/admin/AdmissionsSupportDeskPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant |
| /admin/admissions-corrections | frontend/src/pages/admin/AdmissionsCorrectionsPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant |
| /admin/admissions-appeals | frontend/src/pages/admin/AdmissionsAppealsPage | ["DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant |
| /admin/admissions-capacity | frontend/src/pages/admin/AdmissionsCapacityPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant |
| /admin/admissions-offers | frontend/src/pages/admin/AdmissionsOffersPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant |
| /admin/admissions-info-requests | frontend/src/pages/admin/AdmissionsInfoRequestsPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant |
| /admin/admissions-journey-desk | frontend/src/pages/admin/AdmissionsJourneyHubPage | ["ADMISSIONS_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"], // B2 applicant |
| /applicant/withdraw | frontend/src/pages/applicant/ApplicantWithdrawPage |  |
| /applicant/support | frontend/src/pages/applicant/ApplicantSupportPage |  |
| /applicant/preferences | frontend/src/pages/applicant/ApplicantPreferencesPage |  |
| /applicant/corrections | frontend/src/pages/applicant/ApplicantCorrectionsPage |  |
| /applicant/messages | frontend/src/pages/applicant/ApplicantMessagesPage |  |
| /applicant/appeal | frontend/src/pages/applicant/ApplicantAppealPage |  |
| /applicant/offer | frontend/src/pages/applicant/ApplicantOfferPage |  |
| /applicant/info-requests | frontend/src/pages/applicant/ApplicantInfoRequestsPage |  |
| /applicant/documents | frontend/src/pages/applicant/ApplicantDocumentsPage |  |
| /applicant/home | frontend/src/pages/applicant/ApplicantHomePage |  |
| /admin/workflow-case | frontend/src/pages/admin/WorkflowCasePage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow |
| /admin/workflow-overdue | frontend/src/pages/admin/WorkflowOverduePage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow |
| /admin/workflow-versions | frontend/src/pages/admin/WorkflowVersionsPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow |
| /admin/approval-thresholds | frontend/src/pages/admin/ApprovalThresholdsPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow |
| /admin/workflow-designer | frontend/src/pages/admin/WorkflowDesignerPage | ["AUDITOR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow |
| /admin/workflow-delegations | frontend/src/pages/admin/WorkflowDelegationsPage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "AUDITOR", "BOARD_MEMBER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow |
| /admin/workflow-returned | frontend/src/pages/admin/WorkflowReturnedPage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "ATTACHMENT_OFFICER", "AUDITOR", "BOARD_MEMBER", "CAREER_OFFICER", "COUNSELLOR", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow |
| /admin/workflow-approvals | frontend/src/pages/admin/WorkflowApprovalsPage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "AUDITOR", "BOARD_MEMBER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow |
| /admin/workflow-desk | frontend/src/pages/admin/WorkflowHubPage | ["ACCOUNTANT", "ADMISSIONS_OFFICER", "AUDITOR", "BOARD_MEMBER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "ICT_ADMIN", "LIBRARIAN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"], // B2 workflow |
| /student/discussion-desk | frontend/src/pages/student/StudentDiscussionDesk |  |
| /student/acceptance-testing | frontend/src/pages/student/StudentAcceptanceTesting |  |
| /student/accessibility-desk | frontend/src/pages/student/StudentAccessibilityDesk |  |
| /student/onboarding-desk | frontend/src/pages/student/StudentOnboardingDesk |  |
| /student/integrity-desk | frontend/src/pages/student/StudentIntegrityDesk |  |
| /student/gamification-desk | frontend/src/pages/student/StudentGamificationDesk |  |
| /student/ai-trust-desk | frontend/src/pages/student/StudentAiTrustDesk |  |
| /student/search-desk | frontend/src/pages/student/StudentSearchDesk |  |
| /student/coursework-desk | frontend/src/pages/student/StudentCourseworkDesk |  |
| /student/mobile-desk | frontend/src/pages/student/StudentMobileDesk |  |
| /student/business-lab | frontend/src/pages/student/StudentLabDesk |  |
| /student/files-library | frontend/src/pages/student/StudentFilesDesk |  |
| /student/enrolment-desk | frontend/src/pages/student/StudentEnrolmentDesk |  |
| /student/appeals-help | frontend/src/pages/student/StudentAppealsHelp |  |
| /student/special-consideration | frontend/src/pages/student/StudentConsiderationDesk |  |
| /student/my-attendance | frontend/src/pages/student/StudentMyAttendance |  |
| /student/my-certificates | frontend/src/pages/student/StudentMyCertificates |  |
| /student/skills-practice | frontend/src/pages/student/StudentSkillsPractice |  |
| /student/my-competence | frontend/src/pages/student/StudentMyCompetence |  |
| /student/live-class-help | frontend/src/pages/student/StudentLiveClassHelp |  |
| /student/simulation-labs | frontend/src/pages/student/StudentSimulationLabs |  |
| /student/sit-exam | frontend/src/pages/student/StudentSitExamDesk |  |
| /student/give-feedback | frontend/src/pages/student/StudentGiveFeedback |  |
| /student/my-reports | frontend/src/pages/student/StudentMyReportsDesk |  |
| /student/study-planner | frontend/src/pages/student/StudentStudyPlanner |  |
| /student/my-review-rules-desk | frontend/src/pages/student/StudentMyReviewRulesDesk |  |
| /student/my-learning-record-desk | frontend/src/pages/student/StudentMyLearningRecordDesk |  |
| /student/my-exam-day-desk | frontend/src/pages/student/StudentMyExamDayDesk |  |
| /student/course-extras-desk | frontend/src/pages/student/StudentCourseExtrasDesk |  |
| /student/my-reading-desk | frontend/src/pages/student/StudentMyReadingDesk |  |
| /student/my-documents-desk | frontend/src/pages/student/StudentMyDocumentsDesk |  |
| /student/assignment-hand-in-desk | frontend/src/pages/student/StudentAssignmentTextHandInDesk |  |
| /student/attendance-disputes-desk | frontend/src/pages/student/StudentAttendanceDisputesDesk |  |
| /student/my-path-help-desk | frontend/src/pages/student/StudentMyPathHelpDesk |  |
| /student/my-research-desk | frontend/src/pages/student/StudentMyResearchDesk |  |
| /student/hand-in-groups-desk | frontend/src/pages/student/StudentHandInAndGroupsDesk |  |
| /student/portfolio-care-desk | frontend/src/pages/student/StudentPortfolioCareDesk |  |
| /student/proctored-exam-desk | frontend/src/pages/student/StudentProctoredExamDesk |  |
| /student/help-and-support-desk | frontend/src/pages/student/StudentSupportHelpDesk |  |
| /student/my-learning-desk | frontend/src/pages/student/StudentMyLearningDesk |  |
| /student/my-paths-desk | frontend/src/pages/student/StudentMyPathsDesk66Page |  |
| /student/my-peer-reviews-desk | frontend/src/pages/student/StudentMyPeerReviewsDesk66Page |  |
| /student/campus-events-desk | frontend/src/pages/student/StudentCampusEventsDesk66Page |  |
| /student/study-record-desk | frontend/src/pages/student/StudentStudyRecordDesk66Page |  |
| /student/messages-help-desk | frontend/src/pages/student/StudentStudentExtrasDesk66Page |  |
| /student/rpl-track-desk | frontend/src/pages/student/StudentRplTrackDesk66Page |  |
| /student/ai-privacy-desk | frontend/src/pages/student/StudentPrivacyRegisterDesk66Page |  |
| /student/help-answers-desk | frontend/src/pages/student/StudentHelpAnswersDesk66Page |  |
| /student/sign-out-desk | frontend/src/pages/student/StudentSignOutDesk66Page |  |
| /employer/dashboard | frontend/src/pages/employer/EmployerDashboard |  |
| /employer/postings | frontend/src/pages/employer/EmployerPostings |  |
| /employer/placements | frontend/src/pages/employer/EmployerPlacements |  |
| /alumni/dashboard | frontend/src/pages/alumni/AlumniDashboard |  |
