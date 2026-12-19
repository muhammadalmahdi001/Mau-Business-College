CREATE TABLE "StudyEvent" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'study',
  "title" TEXT NOT NULL,
  "courseId" TEXT,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "scheduledById" TEXT,
  "reminderMinutes" INTEGER,
  "remindedAt" TIMESTAMP(3),
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudyEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StudyEvent_userId_startsAt_idx" ON "StudyEvent"("userId", "startsAt");
CREATE INDEX "StudyEvent_reminderMinutes_remindedAt_idx" ON "StudyEvent"("reminderMinutes", "remindedAt");

CREATE TABLE "CalendarSyncRun" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "direction" TEXT NOT NULL DEFAULT 'import',
  "status" TEXT NOT NULL DEFAULT 'running',
  "itemsSeen" INTEGER NOT NULL DEFAULT 0,
  "itemsFailed" INTEGER NOT NULL DEFAULT 0,
  "attempt" INTEGER NOT NULL DEFAULT 1,
  "errorSummary" TEXT,
  "nextRetryAt" TIMESTAMP(3),
  "startedById" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "CalendarSyncRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CalendarSyncRun_provider_startedAt_idx" ON "CalendarSyncRun"("provider", "startedAt");
CREATE INDEX "CalendarSyncRun_status_nextRetryAt_idx" ON "CalendarSyncRun"("status", "nextRetryAt");

CREATE TABLE "CalendarSyncError" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "itemRef" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "retryable" BOOLEAN NOT NULL DEFAULT true,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CalendarSyncError_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CalendarSyncError_runId_idx" ON "CalendarSyncError"("runId");

CREATE TABLE "DashboardLayout" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "role" TEXT,
  "name" TEXT NOT NULL,
  "layout" JSONB NOT NULL,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DashboardLayout_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DashboardLayout_userId_idx" ON "DashboardLayout"("userId");
CREATE INDEX "DashboardLayout_role_isDefault_idx" ON "DashboardLayout"("role", "isDefault");

CREATE TABLE "InfraReadinessRun" (
  "id" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "findings" JSONB NOT NULL,
  "generated" TEXT,
  "ranBy" TEXT NOT NULL,
  "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InfraReadinessRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InfraReadinessRun_feature_ranAt_idx" ON "InfraReadinessRun"("feature", "ranAt");

CREATE TABLE "PerfGateDecision" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "baselineP95" INTEGER,
  "p95" INTEGER NOT NULL,
  "verdict" TEXT NOT NULL,
  "reasons" JSONB NOT NULL,
  "decidedById" TEXT NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PerfGateDecision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PerfGateDecision_name_decidedAt_idx" ON "PerfGateDecision"("name", "decidedAt");

CREATE TABLE "DrPerfValidation" (
  "id" TEXT NOT NULL,
  "exerciseId" TEXT NOT NULL,
  "service" TEXT NOT NULL,
  "targetRtoMinutes" INTEGER NOT NULL,
  "minutesTaken" INTEGER NOT NULL,
  "verdict" TEXT NOT NULL,
  "headroomPct" INTEGER NOT NULL,
  "validatedById" TEXT NOT NULL,
  "validatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DrPerfValidation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DrPerfValidation_service_validatedAt_idx" ON "DrPerfValidation"("service", "validatedAt");

CREATE TABLE "UserFeedback" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "route" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "rating" INTEGER,
  "message" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'new',
  "triagedById" TEXT,
  "triagedAt" TIMESTAMP(3),
  "triageNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserFeedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "UserFeedback_status_createdAt_idx" ON "UserFeedback"("status", "createdAt");

CREATE TABLE "UsabilitySession" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "participantRole" TEXT NOT NULL,
  "facilitatorId" TEXT NOT NULL,
  "scheduledAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'planned',
  "summary" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UsabilitySession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "UsabilitySession_status_scheduledAt_idx" ON "UsabilitySession"("status", "scheduledAt");

CREATE TABLE "UsabilityTask" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "task" TEXT NOT NULL,
  "completed" BOOLEAN NOT NULL DEFAULT false,
  "seconds" INTEGER,
  "errors" INTEGER NOT NULL DEFAULT 0,
  "note" TEXT,
  CONSTRAINT "UsabilityTask_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "UsabilityTask_sessionId_idx" ON "UsabilityTask"("sessionId");

CREATE TABLE "ReportVersion" (
  "id" TEXT NOT NULL,
  "reportKey" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "params" JSONB NOT NULL,
  "contentHash" TEXT NOT NULL,
  "rowCount" INTEGER NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReportVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReportVersion_reportKey_version_key" ON "ReportVersion"("reportKey", "version");

CREATE TABLE "ReportAccessLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "reportKey" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReportAccessLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReportAccessLog_reportKey_createdAt_idx" ON "ReportAccessLog"("reportKey", "createdAt");
CREATE INDEX "ReportAccessLog_userId_createdAt_idx" ON "ReportAccessLog"("userId", "createdAt");

CREATE TABLE "ReportRun" (
  "id" TEXT NOT NULL,
  "reportKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'running',
  "attempt" INTEGER NOT NULL DEFAULT 1,
  "error" TEXT,
  "nextRetryAt" TIMESTAMP(3),
  "requestedById" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "ReportRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReportRun_reportKey_startedAt_idx" ON "ReportRun"("reportKey", "startedAt");
CREATE INDEX "ReportRun_status_nextRetryAt_idx" ON "ReportRun"("status", "nextRetryAt");

CREATE TABLE "ReportDistributionRule" (
  "id" TEXT NOT NULL,
  "reportKey" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "canView" BOOLEAN NOT NULL DEFAULT true,
  "canExport" BOOLEAN NOT NULL DEFAULT false,
  "canEmail" BOOLEAN NOT NULL DEFAULT false,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReportDistributionRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReportDistributionRule_reportKey_role_key" ON "ReportDistributionRule"("reportKey", "role");

CREATE TABLE "ReportCalcDoc" (
  "id" TEXT NOT NULL,
  "reportKey" TEXT NOT NULL,
  "formula" TEXT NOT NULL,
  "sources" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReportCalcDoc_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReportCalcDoc_reportKey_key" ON "ReportCalcDoc"("reportKey");

CREATE TABLE "ReportPeriod" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "startsOn" TIMESTAMP(3) NOT NULL,
  "endsOn" TIMESTAMP(3) NOT NULL,
  "isCurrent" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReportPeriod_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReportPeriod_code_key" ON "ReportPeriod"("code");

CREATE TABLE "AppealCase" (
  "id" TEXT NOT NULL,
  "appealId" TEXT NOT NULL,
  "reviewerUserId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'case',
  "status" TEXT NOT NULL DEFAULT 'open',
  "conflictCheck" JSONB NOT NULL,
  "assignedById" TEXT NOT NULL,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueAt" TIMESTAMP(3),
  CONSTRAINT "AppealCase_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AppealCase_appealId_idx" ON "AppealCase"("appealId");
CREATE INDEX "AppealCase_reviewerUserId_status_idx" ON "AppealCase"("reviewerUserId", "status");

CREATE TABLE "AppealEvidence" (
  "id" TEXT NOT NULL,
  "appealId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "mimeType" TEXT,
  "uploadedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppealEvidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AppealEvidence_appealId_idx" ON "AppealEvidence"("appealId");

CREATE TABLE "AppealWorkflowVersion" (
  "id" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "stages" JSONB NOT NULL,
  "note" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppealWorkflowVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AppealWorkflowVersion_version_key" ON "AppealWorkflowVersion"("version");

CREATE TABLE "AppealConfidentiality" (
  "id" TEXT NOT NULL,
  "appealId" TEXT NOT NULL,
  "level" TEXT NOT NULL DEFAULT 'confidential',
  "reason" TEXT NOT NULL,
  "markedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppealConfidentiality_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AppealConfidentiality_appealId_key" ON "AppealConfidentiality"("appealId");

ALTER TABLE "MediaJob" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 5;
CREATE INDEX "MediaJob_status_priority_idx" ON "MediaJob"("status", "priority");
CREATE TABLE "ProductTipSeen" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tipKey" TEXT NOT NULL,
  "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dismissed" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "ProductTipSeen_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductTipSeen_userId_tipKey_key" ON "ProductTipSeen"("userId", "tipKey");

