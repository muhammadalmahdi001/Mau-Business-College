import { registryB12Router } from "./routes/registry-b12.js";
import { accessGuard, outputGuard } from "./lib/b12-guards.js";
import { refresh, refreshCookies } from "./lib/b12-identity.js";
import { expirySweep, escalateAlerts } from "./lib/b12-service.js";
import { runJob as runB12Job } from "./lib/job-runner.js";
import { registryB10EmployerRouter } from "./routes/registry-b10-employer.js";
import { registryB10TrainerRouter } from "./routes/registry-b10-trainer.js";
import { registryB10EngageRouter } from "./routes/registry-b10-engage.js";
import { registryB10PlatformRouter } from "./routes/registry-b10-platform.js";
import { registryB10DprRouter } from "./routes/registry-b10-dpr.js";
import { registryB10RegRouter } from "./routes/registry-b10-reg.js";
import { registryB10ScopeRouter } from "./routes/registry-b10-scope.js";
import { registryB9DeskRouter } from "./routes/registry-b9-desk.js";
import { registryB9AuditRouter } from "./routes/registry-b9-audit.js";
import { startExamAutoSubmit, stopExamAutoSubmit } from "./lib/exam-auto-submit-service.js"; // A33 EXM016
import {
  startReviewDeadlineSweep,
  stopReviewDeadlineSweep,
} from "./lib/review-deadline-service.js"; // A34 QA021
import "dotenv/config";
// Batch 67 — validate the environment BEFORE any module reads a secret (KSEC-002 / KOPS-003).
import "./lib/boot-check.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { observability } from "./middleware/observability.js";
import { sanitizeInput } from "./middleware/sanitize-input.js";
import {
  installAsyncErrorForwarding,
  installProcessHandlers,
  apiNotFound,
  errorHandler,
} from "./middleware/error-handler.js";
import { parseOrigins, originChecker } from "./lib/cors-origins.js";
import { opsRouter } from "./routes/ops.js";
import { selfServiceRouter } from "./routes/self-service.js"; // Batch 68
import { insightsRouter } from "./routes/insights.js"; // Batch 68
import { settingsRouter } from "./routes/settings.js"; // Batch 69
import { searchRouter } from "./routes/search.js"; // Batch 69
import { noticesRouter } from "./routes/notices.js"; // Batch 71
import { selfService2Router } from "./routes/self-service-2.js"; // Batch 72
import { auditStudentAccess } from "./lib/access-log.js"; // Batch 74
import { startReminderScheduler, stopReminderScheduler } from "./lib/reminder-jobs.js"; // Batch 69
import { authRouter } from "./routes/auth.js";
import { applicationsRouter } from "./routes/applications.js";
import { programmesRouter } from "./routes/programmes.js";
import { complianceRouter } from "./routes/compliance.js";
import { aiRouter } from "./routes/ai.js";
import { financeRouter } from "./routes/finance.js";
import { ledgerRouter } from "./routes/ledger.js";
import { budgetRouter } from "./routes/budget.js";
import { inventoryRouter } from "./routes/inventory.js";
import { securityRouter } from "./routes/security.js";
import { reportsRouter } from "./routes/reports.js";
import { courseReportsRouter } from "./routes/course-reports.js"; // A17
import { qualityReviewsRouter } from "./routes/quality-reviews.js"; // A18
import { examinerRouter } from "./routes/examiner.js"; // A18
import { enrolmentRequestsRouter } from "./routes/enrolment-requests.js"; // A18
import { complianceMappingRouter } from "./routes/compliance-mapping.js"; // A18
import { adminOverviewRouter } from "./routes/admin-overview.js"; // A19
import { accessReviewRouter } from "./routes/access-review.js"; // A19
import { developerDocsRouter } from "./routes/developer-docs.js"; // A20
import { supportRouter } from "./routes/support.js";
import { supportKbRouter } from "./routes/support-kb.js"; // A30 SUP022
import { qualityEvidenceRouter } from "./routes/quality-evidence.js"; // A31 FDB020
import { workplaceAssignmentsRouter } from "./routes/workplace-assignments.js"; // A31 CBA005
import { institutionConfigRouter } from "./routes/institution-config.js"; // A31 EXTN016/018
import { dashboardWidgetsRouter } from "./routes/dashboard-widgets.js"; // A31 DASH
import { securityEventsRouter } from "./routes/security-events.js"; // A31 IAM
import { accessScopeRouter } from "./routes/access-scope.js"; // A31 ACL
import { competencyMapRouter } from "./routes/competency-map.js"; // A31 CMP
import { supportWorkflowRouter } from "./routes/support-workflow.js"; // A31 SUP
import { liveOpsRouter } from "./routes/live-ops.js"; // A31 LIVE
import { auditPacksRouter } from "./routes/audit-packs.js"; // A31 REG
import { analyticsCompareRouter } from "./routes/analytics-compare.js"; // A31 ANA
import { enrolmentOpsRouter } from "./routes/enrolment-ops.js"; // A32 ENR
import { examOpsRouter } from "./routes/exam-ops.js"; // A32 EXM
import { accessOpsRouter } from "./routes/access-ops.js"; // A32 ACL
import { gradeOpsRouter } from "./routes/grade-ops.js"; // A32 GRD
import { attendanceOpsRouter } from "./routes/attendance-ops.js"; // A32 ATT
import { registryAttendanceRouter } from "./routes/registry-attendance.js"; // A33 ATT
import { registryCertificatesRouter } from "./routes/registry-certificates.js"; // A33 CER
import { registryExamsRouter } from "./routes/registry-exams.js"; // A33 EXM/ENR/GRD
import { registryAssignmentsRouter } from "./routes/registry-assignments.js"; // A33 ASN
import { registryCbaRouter } from "./routes/registry-cba.js"; // A33 CBA
import { registryQbnRouter } from "./routes/registry-qbn.js"; // A33 QBN
import { registryQuizRouter } from "./routes/registry-quiz.js"; // A34 QUIZ
import { registryQaRouter } from "./routes/registry-qa.js"; // A34 QA
import { registryFdbRouter } from "./routes/registry-fdb.js"; // A35 FDB
import { registryComRouter } from "./routes/registry-com.js"; // A35 COM
import { registryExtRouter } from "./routes/registry-ext.js"; // A35 EXT
import { registryDexRouter } from "./routes/registry-dex.js"; // A35 DEX
import { registryFilRouter } from "./routes/registry-fil.js"; // A36 FIL
import { registryLibRouter } from "./routes/registry-lib.js"; // A36 LIB
import { registryIamRouter } from "./routes/registry-iam.js"; // A36 IAM
import { registrySec36Router } from "./routes/registry-sec36.js"; // A36 SEC
import { registryData37Router } from "./routes/registry-data37.js"; // A37 DATA
import { registryIam37Router } from "./routes/registry-iam37.js"; // A37 IAM
import { registrySec37Router } from "./routes/registry-sec37.js"; // A37 SEC
import { registrySup37Router } from "./routes/registry-sup37.js"; // A37 SUP
import { registryLms38Router } from "./routes/registry-lms38.js"; // A38 LMS
import { registryBkp39Router } from "./routes/registry-bkp39.js"; // A39 BKP
import { registryAdm39Router } from "./routes/registry-adm39.js"; // A39 ADM
import { registryCal40Router } from "./routes/registry-cal40.js"; // A40
import { registryDash40Router } from "./routes/registry-dash40.js"; // A40
import { registryPerf40Router } from "./routes/registry-perf40.js"; // A40
import { registryUx40Router } from "./routes/registry-ux40.js"; // A40
import { registryRpt40Router } from "./routes/registry-rpt40.js"; // A40
import { registryApl40Router } from "./routes/registry-apl40.js"; // A40
import { startA40Sweep } from "./lib/a40-sweep.js"; // A40
import { registrySrch41Router } from "./routes/registry-srch41.js"; // A41 Srch
import { registryWel41Router } from "./routes/registry-wel41.js"; // A41 Wel
import { registryB7TvcRouter } from "./routes/registry-b7-tvc.js"; // B7 tvc
import { registryB7QaRouter } from "./routes/registry-b7-qa.js"; // B7 qa
import { registryB7CnlRouter } from "./routes/registry-b7-cnl.js"; // B7 cnl
import { registryB7AttRouter } from "./routes/registry-b7-att.js"; // B7 att
import { registryB6AttRouter } from "./routes/registry-b6-att.js"; // B6 att
import { registryB6QmsRouter } from "./routes/registry-b6-qms.js"; // B6 qms
import { registryB6IctRouter } from "./routes/registry-b6-ict.js"; // B6 ict
import { registryB6DprRouter } from "./routes/registry-b6-dpr.js"; // B6 dpr
import { registryB6EmpRouter } from "./routes/registry-b6-emp.js"; // B6 eng
import { registryB6AluRouter } from "./routes/registry-b6-alu.js"; // B6 eng
import { registryB6RetRouter } from "./routes/registry-b6-ret.js"; // B6 eng
import { registryB6MsgRouter } from "./routes/registry-b6-msg.js"; // B6 eng
import { registryB6SrvRouter } from "./routes/registry-b6-srv.js"; // B6 eng
import { registryB6PrefRouter } from "./routes/registry-b6-pref.js"; // B6 eng
import { registryB5AttRouter } from "./routes/registry-b5-att.js"; // B5 att
import { registryB5StdRouter } from "./routes/registry-b5-std.js"; // B5 std
import { registryB5ScrRouter } from "./routes/registry-b5-scr.js"; // B5 scr
import { registryB5RinRouter } from "./routes/registry-b5-rin.js"; // B5 rin
import { registryB5AudRouter } from "./routes/registry-b5-aud.js"; // B5 aud
import { registryB4QaRouter } from "./routes/registry-b4-qa.js"; // B4 qa
import { registryB4HodRouter } from "./routes/registry-b4-hod.js"; // B4 hod
import { registryB4ExecutiveRouter } from "./routes/registry-b4-executive.js"; // B4 executive
import { registryB4DprRouter } from "./routes/registry-b4-dpr.js"; // B4 dpr
import { registryB3WorkflowRouter } from "./routes/registry-b3-workflow.js"; // B3 workflow
import { registryB3HrRouter } from "./routes/registry-b3-hr.js"; // B3 hr
import { registryB3GovernanceRouter } from "./routes/registry-b3-governance.js"; // B3 governance
import { registryB3ExecutiveRouter } from "./routes/registry-b3-executive.js"; // B3 executive
import { registryB3ApplicantRouter } from "./routes/registry-b3-applicant.js"; // B3 applicant
import { registryB2GovernanceRouter } from "./routes/registry-b2-governance.js"; // B2 governance
import { registryB2HrRouter } from "./routes/registry-b2-hr.js"; // B2 hr
import { registryB2ApplicantRouter } from "./routes/registry-b2-applicant.js"; // B2 applicant
import { registryPort41Router } from "./routes/registry-port41.js"; // A41 Port
import { registryGam41Router } from "./routes/registry-gam41.js"; // A41 Gam
import { registryRel41Router } from "./routes/registry-rel41.js"; // A41 Rel
import { registryAna41Router } from "./routes/registry-ana41.js"; // A41 Ana
import { startA41Sweep } from "./lib/a41-sweep.js"; // A41
import { registryAcc42Router } from "./routes/registry-acc42.js"; // A42 Acc
import { registryPath42Router } from "./routes/registry-path42.js"; // A42 Path
import { registryCnt43Router } from "./routes/registry-cnt43.js"; // A43 CNT
import { registryLive43Router } from "./routes/registry-live43.js"; // A43 LIVE
import { registryMob43Router } from "./routes/registry-mob43.js"; // A43 MOB
import { registryCol44Router } from "./routes/registry-col44.js"; // A44 COL
import { registryAi45Router } from "./routes/registry-ai45.js"; // A45 AI
import { registryAiTrust45Router } from "./routes/registry-aitrust45.js"; // A45 AI trust
import { registryInt45Router } from "./routes/registry-int45.js"; // A45 INT
import { registryIntg45Router, intg45PublicRouter } from "./routes/registry-intg45.js"; // A45 INTG
import { registryTst45Router } from "./routes/registry-tst45.js"; // A45 TST
import { registryAi46Router } from "./routes/registry-ai46.js"; // A46 AI
import { registryInt46Router } from "./routes/registry-int46.js"; // A46 INT
import { registryIntg46Router, intg46PublicRouter } from "./routes/registry-intg46.js"; // A46 INTG
import { registryTst46Router } from "./routes/registry-tst46.js"; // A46 TST
import { startA45Sweeps } from "./lib/a45-sweeps.js"; // A45 sweeps
import { registryDev44Router } from "./routes/registry-dev44.js"; // A44 DEV
import { registryExtn44Router } from "./routes/registry-extn44.js"; // A44 EXTN
import { registryMob44Router } from "./routes/registry-mob44.js"; // A44 MOB
import { startA44Sweep } from "./lib/a44-sweep.js"; // A44
import { middleware as apiUsageMiddleware } from "./lib/api-usage-monitoring-service.js"; // A44 DEV029
import { expressHook as errorMonitorHook } from "./lib/error-monitoring-service.js"; // A44 DEV016
import { registrySkl42Router } from "./routes/registry-skl42.js"; // A42 Skl
import { registryAna42Router } from "./routes/registry-ana42.js"; // A42 Ana
import { startA42Sweep } from "./lib/a42-sweep.js"; // A42
import { registryPerf39Router } from "./routes/registry-perf39.js"; // A39 PERF
import { registryOnb39Router } from "./routes/registry-onb39.js"; // A39 ONB
import { startHelpReviewSweep } from "./lib/help-review-sweep.js"; // A39 ONB020/021
import { degradeMiddleware } from "./lib/graceful-degradation-service.js"; // A39 PERF027
import { startPerfSweep } from "./lib/perf-programme-sweep.js"; // A39 PERF
import { start as startCircuitLog } from "./lib/circuit-breaker-service.js"; // A39 PERF029
import {
  install as installSlowQuery,
  loadThreshold as loadSlowQueryThreshold,
} from "./lib/slow-query-service.js"; // A39 PERF024
import { load as loadCachePolicies } from "./lib/cache-strategy-service.js"; // A39 PERF005
import { registryPrv38Router } from "./routes/registry-prv38.js"; // A38 PRV
import { registryGov38Router } from "./routes/registry-gov38.js"; // A38 GOV
import { registryCmp38Router } from "./routes/registry-cmp38.js"; // A38 CMP
import { registryFil38Router } from "./routes/registry-fil38.js"; // A38 FIL/LIB/QBN
import { startMediaJobWorker } from "./lib/media-job-queue-service.js"; // A38 FIL029-031
import { startChatRetentionSweep } from "./lib/ai-chat-retention-service.js"; // A38 PRV023
import { apiVersionMiddleware } from "./lib/api-version-service.js"; // A38 LMS013
import { apmMiddleware, startApmFlush } from "./lib/apm-service.js"; // A38 LMS022
import { maintenanceMiddleware } from "./lib/maintenance-mode-service.js"; // A38 LMS039
import { startBackupIntegrationSweep } from "./lib/backup-integration-service.js"; // A38 LMS024
import { startBackupProgrammeSweep } from "./lib/backup-programme-sweep.js"; // A39 BKP
import { recordStartup } from "./lib/deployment-history-service.js"; // A38 LMS040
import { registrySim37Router } from "./routes/registry-sim37.js"; // A37 SIM
import { registryReg37Router } from "./routes/registry-reg37.js"; // A37 REG
import {
  startReviewReminders,
  stopReviewReminders,
} from "./lib/requirement-review-schedule-service.js"; // A37 REG012
import { startLabReminders, stopLabReminders } from "./lib/lab-deadline-service.js"; // A37 SIM013
import { startLabAlerts, stopLabAlerts } from "./lib/lab-integration-alert-service.js"; // A37 SIM028
import { startAttachmentSweep, stopAttachmentSweep } from "./lib/attachment-retention-service.js"; // A37 SUP034
import { httpsMiddleware } from "./lib/https-enforcement-service.js"; // A37 SEC001
import { csrfMiddleware } from "./lib/csrf-protection-service.js"; // A37 SEC006
import { cookieMiddleware } from "./lib/secure-cookie-service.js"; // A37 SEC008
import { cspMiddleware } from "./lib/csp-policy-service.js"; // A37 SEC009
import { rateLimitMiddleware } from "./lib/rate-limit-service.js"; // A37 SEC015
import { abuseMiddleware } from "./lib/api-abuse-service.js"; // A37 SEC017
import { dosMiddleware, applyServerLimits } from "./lib/dos-resilience-service.js"; // A37 SEC058
import { startMonitoring, stopMonitoring } from "./lib/security-monitoring-service.js"; // A37 SEC057
import { startRetentionSweep, stopRetentionSweep } from "./lib/lawful-deletion-service.js"; // A37 SEC044
import { assertSafe as assertTestDataSafe } from "./lib/test-data-protection-service.js"; // A37 SEC051
import { load as loadSecConfig, CONFIG_NAMES as SEC_CONFIG_NAMES } from "./lib/sec-config-core.js"; // A37 SEC
import { startLogoutFanout, stopLogoutFanout } from "./lib/logout-fanout-service.js"; // A37 IAM029
import { startKeySweep, stopKeySweep } from "./lib/key-rotation-service.js";
import { startBackupCheck, stopBackupCheck } from "./lib/backup-protection-service.js";
import { startTempAccountSweep, stopTempAccountSweep } from "./lib/temp-account-service.js";
import { loadPolicy } from "./lib/password-policy-config-service.js";
import {
  startAvailabilitySweep,
  stopAvailabilitySweep,
} from "./lib/resource-availability-service.js"; // A36 LIB024
import {
  startLibraryExpirySweep,
  stopLibraryExpirySweep,
} from "./lib/resource-access-expiry-service.js"; // A36 LIB026
import { startFileSweeps, stopFileSweeps } from "./lib/file-intake-service.js"; // A36 FIL
import { registrySecRouter } from "./routes/registry-sec.js"; // A35 SEC
import { startAuditSealSweep, stopAuditSealSweep } from "./lib/audit-log-seal-service.js"; // A35 SEC026
import {
  startIncidentSlaSweep,
  stopIncidentSlaSweep,
} from "./lib/incident-response-workflow-service.js"; // A35 SEC029
import {
  startVulnerabilitySweep,
  stopVulnerabilitySweep,
} from "./lib/vulnerability-management-service.js"; // A35 SEC030
import { startExportSweep, stopExportSweep } from "./lib/export-download-service.js"; // A35 DATA033
import {
  startExaminerExpirySweep,
  stopExaminerExpirySweep,
} from "./lib/examiner-expiry-service.js"; // A35 EXT016
import { registerDeliveryHooks } from "./lib/delivery-core.js"; // A35 COM023–031
import { installPushTransport } from "./lib/push-notification-service.js"; // A35 COM004
import { startRetrySweep, stopRetrySweep } from "./lib/notification-retry-service.js"; // A35 COM024
import {
  startEscalationSweep,
  stopEscalationSweep,
} from "./lib/notification-escalation-service.js"; // A35 COM032
import { startScheduledSweep, stopScheduledSweep } from "./lib/scheduled-notification-service.js"; // A35 COM010
import {
  startLiveReminderSweep,
  stopLiveReminderSweep,
} from "./lib/live-class-reminder-service.js"; // A35 COM014
import {
  startFeedbackReleaseSweep,
  stopFeedbackReleaseSweep,
} from "./lib/feedback-availability-alert-service.js"; // A35 COM015
import { startSurveySweep, stopSurveySweep } from "./lib/survey-schedule-service.js"; // A35 FDB011
import {
  startSurveyReminderSweep,
  stopSurveyReminderSweep,
} from "./lib/survey-reminder-service.js"; // A35 FDB012
import { startActionSweep, stopActionSweep } from "./lib/feedback-action-tracking-service.js"; // A35 FDB018
import {
  startOutdatedContentSweep,
  stopOutdatedContentSweep,
} from "./lib/outdated-content-alert-service.js"; // A35 FDB022
import { registryTrnRouter } from "./routes/registry-trn.js"; // A34 TRN
import { registryStuRouter } from "./routes/registry-stu.js"; // A34 STU
import { registryCalRouter, calendarFeedRouter } from "./routes/registry-cal.js"; // A34 CAL
import {
  startAssessmentReminderSweep,
  stopAssessmentReminderSweep,
} from "./lib/assessment-event-reminder-service.js"; // A34 CAL010
import { startReminderSweep, stopReminderSweep } from "./lib/learning-reminder-service.js"; // A34 STU015
import { startHandoverSweep, stopHandoverSweep } from "./lib/trainer-handover-service.js"; // A34 TRN046
import { registryExamOpsRouter } from "./routes/registry-exam-ops.js"; // A33 EXM partial rows
import { certificateOpsRouter } from "./routes/certificate-ops.js"; // A32 CER
import { credentialsRouter } from "./routes/credentials.js";
import { examsRouter } from "./routes/exams.js";
import { resultsApprovalRouter } from "./routes/results-approval.js";
import { libraryRouter } from "./routes/library.js";
import { employersRouter } from "./routes/employers.js";
import { notificationsRouter } from "./routes/notifications.js";
import { documentsRouter } from "./routes/documents.js";
import { governanceRouter } from "./routes/governance.js";
import { integrityRouter } from "./routes/integrity.js";
import { graduationRouter } from "./routes/graduation.js";
import { kuccpsRouter } from "./routes/kuccps.js";
import { regulatoryReportsRouter } from "./routes/regulatory-reports.js";
import { complaintsRouter } from "./routes/complaints.js";
import { usersRouter } from "./routes/users.js";
import { auditRouter } from "./routes/audit.js";
import { wellbeingRouter } from "./routes/wellbeing.js";
import { communityRouter } from "./routes/community.js";
import { careerRouter } from "./routes/career.js";
import { simulationRouter } from "./routes/simulation.js";
import { curriculumRouter } from "./routes/curriculum.js";
// Batch 48 — this router existed since (at least) Batch 45 but was never
// imported or mounted anywhere, so EX004/EX007 (learning-outcome mapping +
// blueprint-based exam generation) 404'd on every call. It also could not
// have been wired in as-is: it called `requireAuth()` (invoking the
// middleware immediately, at router-definition time, instead of passing
// the function) and imported `../lib/prisma` / `../middleware/auth`
// without the `.js` extension NodeNext module resolution requires — either
// would have crashed the process at import time or failed `tsc -p
// tsconfig.json` outright, taking the whole backend down with it. Both are
// fixed in routes/learning-outcomes.ts itself; this is just the mount.
import learningOutcomesRouter from "./routes/learning-outcomes.js";
import { competencyRouter } from "./routes/competency.js";
import { curriculumReportsRouter } from "./routes/curriculum-reports.js";
import { rplRouter } from "./routes/rpl.js";
import { appealsRouter } from "./routes/appeals.js";
import { portfolioReviewRouter } from "./routes/portfolio-review.js";
import { commandCentreRouter } from "./routes/command-centre.js";
import { meRouter } from "./routes/me.js";
import { attendanceRouter, timetableRouter } from "./routes/attendance.js";
import {
  departmentsRouter,
  tasksRouter,
  staffRouter,
  calendarRouter,
  timetableAdminRouter,
  communicationRouter,
  permissionAuditRouter,
} from "./routes/organization.js";
import { feeStructureRouter, scholarshipsRouter } from "./routes/finance-support.js";
import { rubricsRouter } from "./routes/rubrics.js";
import { badgesRouter } from "./routes/badges.js";
import { forumsRouter } from "./routes/forums.js";
import { cpdRouter, interventionsRouter } from "./routes/trainer-development.js";
import { researchRouter } from "./routes/research.js";
import { studentsRouter } from "./routes/students.js";
import { trainersRouter } from "./routes/trainers.js";
import { trainerSelfRouter } from "./routes/trainer-self.js";
import { officeHoursRouter } from "./routes/office-hours.js"; // A24
import { atRiskRouter } from "./routes/at-risk.js"; // A25
import { contentAdminRouter } from "./routes/content-admin.js"; // A26
import { coursesRouter } from "./routes/courses.js";
import { courseLifecycleRouter } from "./routes/course-lifecycle.js";
import { procurementRouter } from "./routes/procurement.js";
import { contentRouter } from "./routes/content.js";
import { mediaRouter } from "./routes/media.js";
import { enforceRoleScope } from "./middleware/role-scope.js";
import { revalidateSession } from "./middleware/session-guard.js"; // A1 — SG-003
import { quizzesRouter } from "./routes/quizzes.js";
import { quizzesV2Router } from "./routes/quizzes-v2.js"; // Batch 76
import { quizAttemptsRouter } from "./routes/quiz-attempts.js"; // Batch 76
import { assignmentsV2Router } from "./routes/assignments-v2.js"; // Batch 77
import { lmsExtrasRouter } from "./routes/lms-extras.js"; // Batch 77
import { startLessonPublisher, stopLessonPublisher } from "./lib/lesson-publisher.js"; // Batch 77
import { registryRouter } from "./routes/registry.js";
import { feedbackRouter } from "./routes/feedback.js";
import { peerReviewRouter } from "./routes/peer-review.js";
// Batch 43 imports
import tutorSessionsRouter from "./routes/tutor-sessions.js";
import accessibilityRouter from "./routes/accessibility.js";
import creditTransferRouter from "./routes/credit-transfer.js";
import programmeAccreditationRouter from "./routes/programme-accreditation.js";
import examSecurityRouter from "./routes/exam-security.js";
import similarityCheckingRouter from "./routes/similarity-checking.js";
import examAccommodationsRouter from "./routes/exam-accommodations.js"; // Batch 56 — EX018 + EX034
import liveClassesRouter from "./routes/live-classes.js";
// Batch 44 imports
import semestersRouter from "./routes/semesters.js";
import dataImportRouter from "./routes/data-import.js";
import { rolePermissionsRouter } from "./routes/role-permissions.js";
import { knowledgeBaseRouter } from "./routes/knowledge-base.js";
import { dataExportRouter } from "./routes/data-export.js";
import { integrationsRouter } from "./routes/integrations.js";
import { syncContractRouter } from "./routes/sync-contract.js"; // A29
import { integrationVblRouter } from "./routes/integration-vbl.js";
import { workflowsRouter } from "./routes/workflows.js";
import { decisionsRouter } from "./routes/decisions.js";
import { institutionalAnalyticsRouter } from "./routes/institutional-analytics.js";
import { moodleWebhooksRouter } from "./moodle/webhooks.js";
import { learningPathsRouter } from "./routes/learning-paths.js";
import { scormRouter } from "./routes/scorm.js";
import { xapiRouter } from "./routes/xapi.js";
import { learningAnalyticsRouter } from "./routes/learning-analytics.js";
// Batch 64
import { vivaRouter } from "./routes/viva.js";
import { courseDeliveryRouter } from "./routes/course-delivery.js";
// Batch 66
import { prisma } from "./lib/prisma.js";
import { startIntegrationScheduler, stopIntegrationScheduler } from "./integration/scheduler.js";

// Batch 67 — KFX-049: forward rejected async handlers to the error middleware instead of crashing Node.
installAsyncErrorForwarding();
installProcessHandlers();

const app = express();

// Batch 66 — behind nginx/a load balancer every request otherwise appears to come from the proxy's
// IP, which would collapse the (now Postgres-shared) rate limiter into a single bucket for ALL
// callers. Set TRUST_PROXY to the number of proxy hops in front of the API (docker-compose: 1).
// Left unset, Express does not trust X-Forwarded-For, so a client cannot spoof its IP.
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set("trust proxy", Number.isNaN(hops) ? process.env.TRUST_PROXY : hops);
}

// Batch 67 — KOBS-011/001/003 correlation id + structured access log + metrics (replaces morgan("dev")).
app.use(observability);
app.use(apmMiddleware); // A38 LMS022: per-route latency and error counters
app.use(apiVersionMiddleware); // A38 LMS013: /api/v1 alias + version headers
app.use(httpsMiddleware); // A37 SEC001: redirect to HTTPS + HSTS (off until enabled; on by default in production)
app.use(helmet());
app.use(cspMiddleware); // A37 SEC009: strict, configurable CSP with report-uri
// KSEC-013 — FRONTEND_ORIGIN may list several origins; exact match only.
app.use(
  cors({
    origin: originChecker(parseOrigins(process.env.FRONTEND_ORIGIN)) as never,
    exposedHeaders: ["X-Request-Id", "Retry-After", "X-RateLimit-Limit", "X-RateLimit-Remaining"],
  }),
);
app.use(cookieMiddleware); // A37 SEC008
app.use(csrfMiddleware); // A37 SEC006 (off until enabled)
app.use(dosMiddleware); // A37 SEC058: body caps + load shedding
app.use(maintenanceMiddleware); // A38 LMS039: 503 + Retry-After during a maintenance window
app.use(degradeMiddleware); // A39 PERF027: shed optional work under load
app.use(abuseMiddleware); // A37 SEC017 (off until enabled)
app.use(rateLimitMiddleware); // A37 SEC015 (off until enabled)
// Batch 64 — FN006 card gateway webhook. Its signature verification needs
// the *raw* request bytes (Stripe signs "<timestamp>.<raw body>"), so this
// one path gets express.raw() registered ahead of the app-wide
// express.json() below — the standard, real pattern for verifying a
// webhook signature, not a workaround. Every other route is unaffected.
app.use("/api/finance/card/webhook", express.raw({ type: "application/json" }));
// Batch 65 — VBL webhook: same reasoning as the card webhook above (signature covers the raw bytes).
app.use(
  "/api/integration/v1/webhooks/vbl",
  express.raw({ type: "application/json", limit: "2mb" }),
);
// A42 SKL013 — code-runner callback: the HMAC signature covers the raw bytes, so this one path is parsed raw.
app.use(
  "/api/registry-skl42/runner/callback",
  express.raw({ type: "application/json", limit: "1mb" }),
);
// A30 SUP001 — shared support-service bridge signs the raw bytes too.
app.use(
  "/api/support-kb/bridge/inbound",
  express.raw({ type: "application/json", limit: "100kb" }),
);
// A45 INTG018 — payment provider webhook signs the raw bytes.
app.use(
  "/api/intg45-public/payments/webhook",
  express.raw({ type: "application/json", limit: "200kb" }),
);
// A46: callbacks from outside systems are signed over the exact bytes, so they are read raw.
for (const p of ["ext-assess/results", "labs/callback", "proctor/callback"])
  app.use(
    `/api/registry-intg46-public/${p}`,
    express.raw({ type: "application/json", limit: "1mb" }),
  );
app.use(
  "/api/registry-intg46-public/lti/auth",
  express.urlencoded({ extended: false, limit: "20kb" }),
);
app.use(express.json({ limit: "2mb" }));
app.use(apiUsageMiddleware() as never); // A44 DEV029
app.use(sanitizeInput); // Batch 67 — KSEC-018

app.get("/api/health", (_req, res) => res.json({ status: "ok" })); // liveness: the process is up
// Batch 66 — readiness: the process can actually reach Postgres. Point load balancers / docker
// healthchecks here; a 503 means "do not route traffic to this instance".
app.get("/api/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ready" });
  } catch (err) {
    console.error("Readiness check failed", err);
    res.status(503).json({ status: "database_unreachable" });
  }
});

app.use("/api", auditStudentAccess); // Batch 74 — KDATA-006
app.use("/api", revalidateSession); // A1 — SG-003 / IAM-012 account revalidation
app.use("/api", enforceRoleScope);
app.use("/api", outputGuard); // B12 — ICT-032 redaction, RPT-012 export bounds
app.use("/api", accessGuard); // B12 — IAM-007 context, IAM-016 RESOURCE.ACTION, IAM-022 step-up
app.use("/api/auth", refreshCookies); // B12 — IAM-024/035
app.post("/api/auth/refresh", (req, res, next) => void refresh(req, res).catch(next));
app.use("/api/registry-b12", registryB12Router);
app.use("/api/auth", authRouter);
app.use("/api/applications", applicationsRouter);
app.use("/api/programmes", programmesRouter);
app.use("/api/compliance", complianceRouter);
app.use("/api/ai", aiRouter);
app.use("/api/finance", financeRouter);
app.use("/api/ledger", ledgerRouter);
app.use("/api/budgets", budgetRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/security", securityRouter);
app.use("/api/course-reports", courseReportsRouter); // A17 — must come before the generic /api/reports
app.use("/api/quality-reviews", qualityReviewsRouter); // A18
app.use("/api/examiner", examinerRouter); // A18
app.use("/api/enrolment-requests", enrolmentRequestsRouter); // A18
app.use("/api/compliance-mapping", complianceMappingRouter); // A18
app.use("/api/admin-overview", adminOverviewRouter); // A19
app.use("/api/access-review", accessReviewRouter); // A19
app.use("/api/developer-docs", developerDocsRouter); // A20
app.use("/api/reports", reportsRouter);
app.use("/api/support", supportRouter);
app.use("/api/support-kb", supportKbRouter); // A30 SUP022
app.use("/api/quality-evidence", qualityEvidenceRouter); // A31 FDB020
app.use("/api/workplace-assignments", workplaceAssignmentsRouter); // A31 CBA005
app.use("/api/institution-config", institutionConfigRouter); // A31 EXTN016/018
app.use("/api/dashboard-widgets", dashboardWidgetsRouter); // A31 DASH
app.use("/api/security-events", securityEventsRouter); // A31 IAM
app.use("/api/access-scope", accessScopeRouter); // A31 ACL
app.use("/api/competency-map", competencyMapRouter); // A31 CMP
app.use("/api/support-workflow", supportWorkflowRouter); // A31 SUP
app.use("/api/live-ops", liveOpsRouter); // A31 LIVE
app.use("/api/audit-packs", auditPacksRouter); // A31 REG
app.use("/api/analytics-compare", analyticsCompareRouter); // A31 ANA
app.use("/api/enrolment-ops", enrolmentOpsRouter); // A32 ENR
app.use("/api/exam-ops", examOpsRouter); // A32 EXM
app.use("/api/access-ops", accessOpsRouter); // A32 ACL
app.use("/api/grade-ops", gradeOpsRouter); // A32 GRD
app.use("/api/attendance-ops", attendanceOpsRouter); // A32 ATT
app.use("/api/registry-attendance", registryAttendanceRouter); // A33 ATT
app.use("/api/registry-certificates", registryCertificatesRouter); // A33 CER
app.use("/api/registry-exams", registryExamsRouter); // A33 EXM/ENR/GRD
app.use("/api/registry-exam-ops", registryExamOpsRouter); // A33 EXM partial rows
app.use("/api/registry-assignments", registryAssignmentsRouter); // A33 ASN
app.use("/api/registry-cba", registryCbaRouter); // A33 CBA
app.use("/api/registry-qbn", registryQbnRouter); // A33 QBN
app.use("/api/registry-quiz", registryQuizRouter); // A34 QUIZ
app.use("/api/registry-qa", registryQaRouter); // A34 QA
app.use("/api/registry-fdb", registryFdbRouter); // A35 FDB
app.use("/api/registry-com", registryComRouter); // A35 COM
app.use("/api/registry-ext", registryExtRouter); // A35 EXT
app.use("/api/registry-dex", registryDexRouter); // A35 DEX
app.use("/api/registry-fil", registryFilRouter); // A36 FIL
app.use("/api/registry-lib", registryLibRouter); // A36 LIB
app.use("/api/registry-iam", registryIamRouter); // A36 IAM
app.use("/api/registry-sec36", registrySec36Router); // A36 SEC
app.use("/api/registry-data37", registryData37Router); // A37 DATA
app.use("/api/registry-iam37", registryIam37Router); // A37 IAM
app.use("/api/registry-sec37", registrySec37Router); // A37 SEC
app.use("/api/registry-sup37", registrySup37Router); // A37 SUP
app.use("/api/registry-lms38", registryLms38Router); // A38 LMS
app.use("/api/registry-bkp39", registryBkp39Router); // A39 BKP
app.use("/api/registry-adm39", registryAdm39Router); // A39 ADM
app.use("/api/registry-cal40", registryCal40Router); // A40 CAL
app.use("/api/registry-dash40", registryDash40Router); // A40 DASH
app.use("/api/registry-perf40", registryPerf40Router); // A40 PERF
app.use("/api/registry-ux40", registryUx40Router); // A40 UX
app.use("/api/registry-rpt40", registryRpt40Router); // A40 RPT
app.use("/api/registry-apl40", registryApl40Router); // A40 APL
app.use("/api/registry-perf39", registryPerf39Router); // A39 PERF
app.use("/api/registry-onb39", registryOnb39Router); // A39 ONB
app.use("/api/registry-prv38", registryPrv38Router); // A38 PRV
app.use("/api/registry-gov38", registryGov38Router); // A38 GOV
app.use("/api/registry-cmp38", registryCmp38Router); // A38 CMP
app.use("/api/registry-fil38", registryFil38Router); // A38 FIL/LIB/QBN
app.use("/api/registry-sim37", registrySim37Router); // A37 SIM
app.use("/api/registry-reg37", registryReg37Router); // A37 REG
app.use("/api/registry-sec", registrySecRouter); // A35 SEC
app.use("/api/registry-trn", registryTrnRouter); // A34 TRN
app.use("/api/student-hub", registryStuRouter); // A34 STU
app.use("/api/registry-cal", registryCalRouter); // A34 CAL
app.use("/api/registry-srch41", registrySrch41Router); // A41 Srch
app.use("/api/registry-wel41", registryWel41Router); // A41 Wel
app.use("/api/registry-b7-tvc", registryB7TvcRouter); // B7 tvc
app.use("/api/registry-b7-qa", registryB7QaRouter); // B7 qa
app.use("/api/registry-b7-cnl", registryB7CnlRouter); // B7 cnl
app.use("/api/registry-b7-att", registryB7AttRouter); // B7 att
app.use("/api/registry-b6-att", registryB6AttRouter); // B6 att
app.use("/api/registry-b6-qms", registryB6QmsRouter); // B6 qms
app.use("/api/registry-b6-ict", registryB6IctRouter); // B6 ict
app.use("/api/registry-b6-dpr", registryB6DprRouter); // B6 dpr
app.use("/api/registry-b6-emp", registryB6EmpRouter); // B6 eng
app.use("/api/registry-b6-alu", registryB6AluRouter); // B6 eng
app.use("/api/registry-b6-ret", registryB6RetRouter); // B6 eng
app.use("/api/registry-b6-msg", registryB6MsgRouter); // B6 eng
app.use("/api/registry-b6-srv", registryB6SrvRouter); // B6 eng
app.use("/api/registry-b6-pref", registryB6PrefRouter); // B6 eng
app.use("/api/registry-b5-att", registryB5AttRouter); // B5 att
app.use("/api/registry-b5-std", registryB5StdRouter); // B5 std
app.use("/api/registry-b5-scr", registryB5ScrRouter); // B5 scr
app.use("/api/registry-b5-rin", registryB5RinRouter); // B5 rin
app.use("/api/registry-b5-aud", registryB5AudRouter); // B5 aud
app.use("/api/registry-b4-qa", registryB4QaRouter); // B4 qa
app.use("/api/registry-b4-hod", registryB4HodRouter); // B4 hod
app.use("/api/registry-b4-executive", registryB4ExecutiveRouter); // B4 executive
app.use("/api/registry-b4-dpr", registryB4DprRouter); // B4 dpr
app.use("/api/registry-b3-workflow", registryB3WorkflowRouter); // B3 workflow
app.use("/api/registry-b3-hr", registryB3HrRouter); // B3 hr
app.use("/api/registry-b3-governance", registryB3GovernanceRouter); // B3 governance
app.use("/api/registry-b3-executive", registryB3ExecutiveRouter); // B3 executive
app.use("/api/registry-b3-applicant", registryB3ApplicantRouter); // B3 applicant
app.use("/api/registry-b2-governance", registryB2GovernanceRouter); // B2 governance
app.use("/api/registry-b2-hr", registryB2HrRouter); // B2 hr
app.use("/api/registry-b2-applicant", registryB2ApplicantRouter); // B2 applicant
app.use("/api/registry-port41", registryPort41Router); // A41 Port
app.use("/api/registry-gam41", registryGam41Router); // A41 Gam
app.use("/api/registry-rel41", registryRel41Router); // A41 Rel
app.use("/api/registry-ana41", registryAna41Router); // A41 Ana
app.use("/api/registry-acc42", registryAcc42Router); // A42 Acc
app.use("/api/registry-path42", registryPath42Router); // A42 Path
app.use("/api/registry-cnt43", registryCnt43Router); // A43 CNT
app.use("/api/registry-live43", registryLive43Router); // A43 LIVE
app.use("/api/registry-mob43", registryMob43Router); // A43 MOB
app.use("/api/registry-col44", registryCol44Router); // A44 COL
app.use("/api/registry-ai45", registryAi45Router); // A45 AI
app.use("/api/registry-aitrust45", registryAiTrust45Router); // A45 AI trust
app.use("/api/registry-int45", registryInt45Router); // A45 INT
app.use("/api/registry-intg45", registryIntg45Router); // A45 INTG
app.use("/api/intg45-public", intg45PublicRouter); // A45 INTG providers and sign-in
app.use("/api/registry-tst45", registryTst45Router); // A45 TST
app.use("/api/registry-ai46", registryAi46Router); // A46 AI
app.use("/api/registry-int46", registryInt46Router); // A46 INT
app.use("/api/registry-intg46", registryIntg46Router); // A46 INTG
app.use("/api/registry-intg46-public", intg46PublicRouter); // A46 INTG callbacks, LTI keys and sign-in step
app.use("/api/registry-tst46", registryTst46Router); // A46 TST
app.use("/api/registry-dev44", registryDev44Router); // A44 DEV
app.use("/api/registry-extn44", registryExtn44Router); // A44 EXTN
app.use("/api/registry-mob44", registryMob44Router); // A44 MOB
app.use("/api/registry-skl42", registrySkl42Router); // A42 Skl
app.use("/api/registry-ana42", registryAna42Router); // A42 Ana
app.use("/api/registry-b9-desk", registryB9DeskRouter); // B9
app.use("/api/registry-b10-scope", registryB10ScopeRouter); // B10
app.use("/api/registry-b10-reg", registryB10RegRouter); // B10
app.use("/api/registry-b10-dpr", registryB10DprRouter); // B10
app.use("/api/registry-b10-platform", registryB10PlatformRouter); // B10
app.use("/api/registry-b10-engage", registryB10EngageRouter); // B10
app.use("/api/registry-b10-trainer", registryB10TrainerRouter); // B10
app.use("/api/registry-b10-employer", registryB10EmployerRouter); // B10
app.use("/api/registry-b9-audit", registryB9AuditRouter); // B9
app.use("/api/calendar-feed", calendarFeedRouter); // A34 CAL015 (public, token-addressed)
app.use("/api/certificate-ops", certificateOpsRouter); // A32 CER
app.use("/api/credentials", credentialsRouter);
app.use("/api/exams", examsRouter);
app.use("/api/results-approval", resultsApprovalRouter);
app.use("/api/library", libraryRouter);
app.use("/api/employers", employersRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/documents", documentsRouter);
app.use("/api/governance", governanceRouter);
app.use("/api/integrity", integrityRouter);
app.use("/api/graduation", graduationRouter);
app.use("/api/kuccps", kuccpsRouter);
app.use("/api/regulatory-reports", regulatoryReportsRouter);
app.use("/api/complaints", complaintsRouter);
app.use("/api/users", usersRouter);
app.use("/api/audit", auditRouter);
app.use("/api/wellbeing", wellbeingRouter);
app.use("/api/community", communityRouter);
app.use("/api/career", careerRouter);
app.use("/api/simulation", simulationRouter);
app.use("/api/curriculum", curriculumRouter);
// Batch 48 — mounted on the same prefix as curriculumRouter: its own paths
// (":unitId/learning-outcomes", "/learning-outcomes/:id", "/questions/:id/map-outcome",
// "/programmes/:id/blueprints", "/blueprints/:id") don't collide with any
// curriculumRouter path, so both routers work side by side here. No
// frontend page calls any of these endpoints yet (confirmed by search) —
// this fix makes the API reachable and correct, it does not add a UI.
app.use("/api/curriculum", learningOutcomesRouter);
app.use("/api/competency", competencyRouter);
app.use("/api/curriculum-reports", curriculumReportsRouter);
app.use("/api/rpl", rplRouter);
app.use("/api/appeals", appealsRouter);
app.use("/api/portfolio-review", portfolioReviewRouter);
app.use("/api/command-centre", commandCentreRouter);
app.use("/api/me", meRouter);
app.use("/api/attendance", attendanceRouter);
app.use("/api/timetable", timetableRouter);
app.use("/api/departments", departmentsRouter);
app.use("/api/tasks", tasksRouter);
app.use("/api/staff", staffRouter);
app.use("/api/academic-calendar", calendarRouter);
app.use("/api/timetable-admin", timetableAdminRouter);
app.use("/api/communication", communicationRouter);
app.use("/api/permission-audit", permissionAuditRouter);
app.use("/api/fee-structure", feeStructureRouter);
app.use("/api/scholarships", scholarshipsRouter);
app.use("/api/rubrics", rubricsRouter);
app.use("/api/badges", badgesRouter);
app.use("/api/forums", forumsRouter);
app.use("/api/cpd", cpdRouter);
app.use("/api/interventions", interventionsRouter);
app.use("/api/research", researchRouter);
app.use("/api/students", studentsRouter);
app.use("/api/trainers", trainersRouter);
app.use("/api/trainer-self", trainerSelfRouter);
app.use("/api/office-hours", officeHoursRouter); // A24 — consultation bookings
app.use("/api/at-risk", atRiskRouter); // A25 — missing-work / inactivity alerts for staff
app.use("/api/content-admin", contentAdminRouter); // A26 — ADM008/ADM010 content + assessment catalogue
// A5: lifecycle routes mount first so their literal paths (e.g. /admin/templates) are never read as GET /:id.
app.use("/api/courses", courseLifecycleRouter);
app.use("/api/courses", coursesRouter);
app.use("/api/procurement", procurementRouter);
app.use("/api/content", contentRouter);
app.use("/api/media", mediaRouter);
app.use("/api/quizzes", quizzesRouter);
app.use("/api/quizzes", quizzesV2Router); // Batch 76 — quiz engine v2 (marking, regrade, release, extensions, bank tools)
app.use("/api/quiz-attempts", quizAttemptsRouter); // Batch 76 — student autosave, history, review, error reports
app.use("/api/assignments", assignmentsV2Router); // Batch 77 — assignments v2 (create/submit/late/groups/grade/moderate/release)
app.use("/api/lms", lmsExtrasRouter); // Batch 77 — content tools, gradebook, progress, communication extras
app.use("/api/registry", registryRouter);
app.use("/api/feedback", feedbackRouter);
app.use("/api/peer-review", peerReviewRouter);

// Batch 43 routes
app.use("/api/tutor-sessions", tutorSessionsRouter);
app.use("/api/accessibility", accessibilityRouter);
app.use("/api/credit-transfer", creditTransferRouter);
app.use("/api/programme-accreditation", programmeAccreditationRouter);
app.use("/api/exam-security", examSecurityRouter);
app.use("/api/similarity-checking", similarityCheckingRouter);
app.use("/api/exams", examAccommodationsRouter); // Batch 56 — EX018 + EX034, same prefix as examsRouter
app.use("/api/live-classes", liveClassesRouter);

// Batch 44 routes
app.use("/api/semesters", semestersRouter);
app.use("/api/data-import", dataImportRouter);

// Batch 45
app.use("/api/role-permissions", rolePermissionsRouter);
app.use("/api/knowledge-base", knowledgeBaseRouter);
app.use("/api/data-export", dataExportRouter);
app.use("/api/integrations", integrationsRouter);
app.use("/api/sync", syncContractRouter); // A29 shared sync contract
// Batch 65 — Virtual Business Lab integration (VBI namespace). See
// docs/VBL_MAIN_PORTAL_INTEGRATION_API.md.
app.use("/api/integration/v1", integrationVblRouter);
app.use("/api/workflows", workflowsRouter);
app.use("/api/decisions", decisionsRouter);
app.use("/api/analytics", institutionalAnalyticsRouter);
// Moodle webhook intake — authenticated by its own shared-secret header
// (see moodle/webhooks.ts), not JWT: Moodle has no application JWT to send.
app.use("/api/moodle/webhooks", moodleWebhooksRouter);

// Batch 58 — LMS-coded completeness pass
app.use("/api/learning-paths", learningPathsRouter);
app.use("/api/scorm", scormRouter);
app.use("/api/xapi", xapiRouter);
app.use("/api/learning-analytics", learningAnalyticsRouter);

// Batch 64 — AI033 (AI viva) and AI014 (course delivery/pacing plan)
app.use("/api/viva", vivaRouter);
app.use("/api/course-delivery", courseDeliveryRouter);

// Batch 67 — operations, observability & data-governance (admin-only)
app.use("/api/ops", opsRouter);
app.use("/api/self", selfServiceRouter); // Batch 68
app.use("/api/insights", insightsRouter); // Batch 68
app.use("/api/settings", settingsRouter); // Batch 69
app.use("/api/search", searchRouter); // Batch 69
app.use("/api/notices", noticesRouter); // Batch 71
app.use("/api/self", selfService2Router); // Batch 72

// Batch 67 — KARC-005 / KFX-031: unknown /api routes → JSON 404; every error → one JSON contract.
app.use("/api", apiNotFound);
app.use(errorMonitorHook() as never); // A44 DEV016
app.use(errorHandler);

const port = process.env.PORT ? Number(process.env.PORT) : 4000;
const server = app.listen(port, () => {
  console.log(`MAU Business College API listening on :${port}`);
  // Batch 66 — the VBL outbox/gradebook sweep runs on its own now (integration/scheduler.ts).
  if (startIntegrationScheduler()) console.log("Integration scheduler started");
  if (startReminderScheduler()) console.log("Reminder/retention scheduler started"); // Batch 69
  if (startLessonPublisher()) console.log("Lesson/assignment publisher started"); // Batch 77
  if (startExamAutoSubmit()) console.log("Exam auto-submit sweep started"); // A33 EXM016
  if (startA45Sweeps()) console.log("A45 AI and integration sweeps started");
  if (startReviewDeadlineSweep()) console.log("QA review deadline sweep started"); // A34 QA021
  registerDeliveryHooks();
  void installPushTransport().then((on) => on && console.log("Web Push transport installed")); // A35 COM
  if (startRetrySweep()) console.log("Notification retry sweep started"); // A35 COM024
  if (startEscalationSweep()) console.log("Notification escalation sweep started"); // A35 COM032
  if (startScheduledSweep()) console.log("Scheduled notification sweep started"); // A35 COM010
  if (startLiveReminderSweep()) console.log("Live-class reminder sweep started"); // A35 COM014
  if (startFeedbackReleaseSweep()) console.log("Feedback release sweep started"); // A35 COM015
  if (startSurveySweep()) console.log("Survey open/close sweep started"); // A35 FDB011
  if (startSurveyReminderSweep()) console.log("Survey reminder sweep started"); // A35 FDB012
  if (startActionSweep()) console.log("Feedback action sweep started"); // A35 FDB018
  if (startOutdatedContentSweep()) console.log("Outdated-content sweep started"); // A35 FDB022
  if (startExaminerExpirySweep()) console.log("Examiner-expiry sweep started"); // A35 EXT016
  if (startExportSweep()) console.log("Export purge sweep started"); // A35 DATA033
  if (startAvailabilitySweep()) console.log("Library availability sweep started"); // A36 LIB024
  startA44Sweep();
  startA42Sweep();
  startKeySweep();
  startBackupCheck();
  startTempAccountSweep();
  startLogoutFanout();
  startMonitoring();
  startRetentionSweep();
  startAttachmentSweep();
  startApmFlush();
  startBackupIntegrationSweep();
  startBackupProgrammeSweep();
  startPerfSweep();
  startHelpReviewSweep();
  startA40Sweep();
  startA41Sweep();
  startCircuitLog();
  installSlowQuery();
  void loadSlowQueryThreshold().catch(() => undefined);
  void loadCachePolicies().catch(() => undefined);
  startChatRetentionSweep();
  startMediaJobWorker();
  void recordStartup().catch(() => undefined);
  startLabReminders();
  startLabAlerts();
  startReviewReminders();
  void loadSecConfig(SEC_CONFIG_NAMES)
    .then(() => {
      applyServerLimits(server);
      return assertTestDataSafe();
    })
    .catch(() => undefined);
  void loadPolicy().catch(() => undefined); // A36 IAM036/037
  if (startLibraryExpirySweep()) console.log("Library access-expiry sweep started"); // A36 LIB026
  if (startFileSweeps()) console.log("File retention, purge and integrity sweeps started"); // A36 FIL024/027/032
  if (startAuditSealSweep()) console.log("Audit-log seal sweep started"); // A35 SEC026
  if (startIncidentSlaSweep()) console.log("Incident SLA sweep started"); // A35 SEC029
  if (startVulnerabilitySweep()) console.log("Vulnerability sweep started"); // A35 SEC030
  if (startHandoverSweep()) console.log("Trainer handover sweep started"); // A34 TRN046
  if (startReminderSweep()) console.log("Learning reminder sweep started"); // A34 STU015
  if (startAssessmentReminderSweep()) console.log("Assessment reminder sweep started"); // A34 CAL010
});

// Batch 66 — graceful shutdown: stop taking new requests, stop the scheduler, release DB connections.
async function shutdown(signal: string) {
  console.log(`${signal} received — shutting down`);
  stopIntegrationScheduler();
  stopReminderScheduler();
  stopLessonPublisher(); // Batch 77
  stopExamAutoSubmit(); // A33
  stopReviewDeadlineSweep(); // A34
  stopRetrySweep();
  stopEscalationSweep();
  stopScheduledSweep();
  stopLiveReminderSweep();
  stopFeedbackReleaseSweep(); // A35 COM
  stopSurveySweep();
  stopSurveyReminderSweep();
  stopActionSweep();
  stopOutdatedContentSweep();
  stopExaminerExpirySweep();
  stopExportSweep();
  stopAuditSealSweep();
  stopIncidentSlaSweep();
  stopVulnerabilitySweep(); // A35
  stopFileSweeps(); // A36
  stopAvailabilitySweep();
  stopLibraryExpirySweep();
  stopTempAccountSweep();
  stopLogoutFanout();
  stopMonitoring();
  stopRetentionSweep();
  stopAttachmentSweep();
  stopLabReminders();
  stopLabAlerts();
  stopReviewReminders();
  stopKeySweep();
  stopBackupCheck(); // A36 LIB/IAM/SEC
  stopHandoverSweep(); // A34
  stopReminderSweep(); // A34
  stopAssessmentReminderSweep(); // A34
  server.close(async () => {
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 15_000).unref(); // do not hang forever on a stuck connection
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
