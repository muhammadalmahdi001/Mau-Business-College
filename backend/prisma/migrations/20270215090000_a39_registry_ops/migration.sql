CREATE TABLE "BackupJobDefinition" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "everyMinutes" INTEGER NOT NULL,
  "target" TEXT NOT NULL,
  "retainDays" INTEGER NOT NULL DEFAULT 30,
  "encrypted" BOOLEAN NOT NULL DEFAULT true,
  "ownerId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "lastRunAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupJobDefinition_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BackupJobDefinition_name_key" ON "BackupJobDefinition"("name");
CREATE INDEX "BackupJobDefinition_kind_enabled_idx" ON "BackupJobDefinition"("kind", "enabled");

CREATE TABLE "ConfigSnapshot" (
  "id" TEXT NOT NULL,
  "checksum" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "payload" JSONB NOT NULL,
  "changes" JSONB NOT NULL,
  "takenById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConfigSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ConfigSnapshot_createdAt_idx" ON "ConfigSnapshot"("createdAt");

CREATE TABLE "BackupAccessLog" (
  "id" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupAccessLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BackupAccessLog_actorId_createdAt_idx" ON "BackupAccessLog"("actorId", "createdAt");

CREATE TABLE "RestoreDrillSchedule" (
  "id" TEXT NOT NULL,
  "area" TEXT NOT NULL,
  "everyDays" INTEGER NOT NULL,
  "nextDueAt" TIMESTAMP(3) NOT NULL,
  "lastDoneAt" TIMESTAMP(3),
  "ownerId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "lastNotifiedAt" TIMESTAMP(3),
  CONSTRAINT "RestoreDrillSchedule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RestoreDrillSchedule_area_key" ON "RestoreDrillSchedule"("area");

CREATE TABLE "PitrConfig" (
  "id" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "windowHours" INTEGER NOT NULL DEFAULT 168,
  "lastArchivedAt" TIMESTAMP(3),
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PitrConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DrProcedure" (
  "id" TEXT NOT NULL,
  "scenario" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "steps" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "createdById" TEXT NOT NULL,
  "approvedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DrProcedure_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DrProcedure_scenario_version_key" ON "DrProcedure"("scenario", "version");

CREATE TABLE "ServiceRecoveryTarget" (
  "id" TEXT NOT NULL,
  "service" TEXT NOT NULL,
  "tier" INTEGER NOT NULL,
  "rtoMinutes" INTEGER NOT NULL,
  "rpoMinutes" INTEGER NOT NULL,
  "backupKind" TEXT NOT NULL DEFAULT 'db',
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ServiceRecoveryTarget_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ServiceRecoveryTarget_service_key" ON "ServiceRecoveryTarget"("service");

CREATE TABLE "DrExercise" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'exercise',
  "scenario" TEXT NOT NULL,
  "service" TEXT,
  "planVersion" INTEGER NOT NULL,
  "ticks" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  "minutesTaken" INTEGER,
  "startedById" TEXT NOT NULL,
  "closedById" TEXT,
  "reconciliation" JSONB,
  "before" JSONB,
  CONSTRAINT "DrExercise_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DrExercise_status_startedAt_idx" ON "DrExercise"("status", "startedAt");

CREATE TABLE "BackupAlertRoute" (
  "id" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "level" INTEGER NOT NULL DEFAULT 0,
  "escalateAfterMinutes" INTEGER NOT NULL DEFAULT 30,
  "updatedById" TEXT NOT NULL,
  CONSTRAINT "BackupAlertRoute_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BackupAlertRoute_severity_role_key" ON "BackupAlertRoute"("severity", "role");

CREATE TABLE "BackupAlertEvent" (
  "id" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "detail" TEXT NOT NULL,
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "notifiedRoles" JSONB NOT NULL,
  "lastCheckedAt" TIMESTAMP(3),
  CONSTRAINT "BackupAlertEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BackupAlertEvent_resolvedAt_idx" ON "BackupAlertEvent"("resolvedAt");

CREATE TABLE "CriticalDependency" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "vendor" TEXT,
  "processorId" TEXT,
  "impact" TEXT NOT NULL,
  "fallback" TEXT NOT NULL,
  "tier" INTEGER NOT NULL DEFAULT 2,
  "ownerId" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CriticalDependency_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CriticalDependency_name_key" ON "CriticalDependency"("name");

CREATE TABLE "ContinuityDocument" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "createdById" TEXT NOT NULL,
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContinuityDocument_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContinuityDocument_title_version_key" ON "ContinuityDocument"("title", "version");


-- A39 BKP001-007: backup runs know their kind, job, encryption, verification and expiry
ALTER TABLE "BackupRun" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'db';
ALTER TABLE "BackupRun" ADD COLUMN "jobId" TEXT;
ALTER TABLE "BackupRun" ADD COLUMN "encrypted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BackupRun" ADD COLUMN "keyVersion" INTEGER;
ALTER TABLE "BackupRun" ADD COLUMN "verifiedAt" TIMESTAMP(3);
ALTER TABLE "BackupRun" ADD COLUMN "verifiedOk" BOOLEAN;
ALTER TABLE "BackupRun" ADD COLUMN "expired" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "BackupRun_kind_status_idx" ON "BackupRun"("kind", "status");
CREATE TABLE "CourseCategory" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "parentId" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseCategory_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CourseCategory_code_key" ON "CourseCategory"("code");
CREATE INDEX "CourseCategory_parentId_idx" ON "CourseCategory"("parentId");

CREATE TABLE "CourseCategoryLink" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "categoryId" TEXT NOT NULL,
  "assignedById" TEXT NOT NULL,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseCategoryLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CourseCategoryLink_courseId_key" ON "CourseCategoryLink"("courseId");
CREATE INDEX "CourseCategoryLink_categoryId_idx" ON "CourseCategoryLink"("categoryId");

CREATE TABLE "AiBudget" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "monthlyRequests" INTEGER NOT NULL,
  "monthlyChars" INTEGER NOT NULL DEFAULT 0,
  "alertPct" INTEGER NOT NULL DEFAULT 80,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "lastAlertMonth" TEXT,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiBudget_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AiBudget_scope_key" ON "AiBudget"("scope");

CREATE TABLE "PrivacyPolicyVersion" (
  "id" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "contactEmail" TEXT NOT NULL,
  "effectiveFrom" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "requiresReaccept" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "publishedById" TEXT,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrivacyPolicyVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrivacyPolicyVersion_version_key" ON "PrivacyPolicyVersion"("version");

CREATE TABLE "FailedJobNote" (
  "id" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "jobRef" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "note" TEXT,
  "byId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FailedJobNote_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FailedJobNote_source_jobRef_idx" ON "FailedJobNote"("source", "jobRef");

CREATE TABLE "ScheduledTaskControl" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "note" TEXT,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ScheduledTaskControl_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ScheduledTaskControl_name_key" ON "ScheduledTaskControl"("name");

CREATE TABLE "ConfigChangeRequest" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "proposedValue" JSONB NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "requestedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "appliedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConfigChangeRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ConfigChangeRequest_status_createdAt_idx" ON "ConfigChangeRequest"("status", "createdAt");

CREATE TABLE "AreaDelegation" (
  "id" TEXT NOT NULL,
  "delegatorId" TEXT NOT NULL,
  "delegateId" TEXT NOT NULL,
  "area" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AreaDelegation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AreaDelegation_delegateId_area_idx" ON "AreaDelegation"("delegateId", "area");

CREATE TABLE "CourseArchival" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedById" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "restoredAt" TIMESTAMP(3),
  "restoredById" TEXT,
  CONSTRAINT "CourseArchival_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CourseArchival_courseId_key" ON "CourseArchival"("courseId");

CREATE TABLE "AccessibilityComplianceItem" (
  "id" TEXT NOT NULL,
  "courseId" TEXT,
  "area" TEXT NOT NULL,
  "standard" TEXT NOT NULL DEFAULT 'WCAG 2.1 AA',
  "issue" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "ownerId" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "resolutionNote" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessibilityComplianceItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AccessibilityComplianceItem_status_severity_idx" ON "AccessibilityComplianceItem"("status", "severity");

CREATE TABLE "PerfAlertRule" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "route" TEXT,
  "threshold" DOUBLE PRECISION NOT NULL,
  "windowMinutes" INTEGER NOT NULL DEFAULT 15,
  "severity" TEXT NOT NULL DEFAULT 'warning',
  "cooldownMinutes" INTEGER NOT NULL DEFAULT 60,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "notifyRole" TEXT NOT NULL DEFAULT 'ICT_ADMIN',
  "lastFiredAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PerfAlertRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PerfAlertRule_name_key" ON "PerfAlertRule"("name");

CREATE TABLE "PerfAlertEvent" (
  "id" TEXT NOT NULL,
  "ruleId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "measured" DOUBLE PRECISION NOT NULL,
  "detail" TEXT NOT NULL,
  "firedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PerfAlertEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PerfAlertEvent_ruleId_firedAt_idx" ON "PerfAlertEvent"("ruleId", "firedAt");

CREATE TABLE "SloTarget" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "route" TEXT,
  "target" DOUBLE PRECISION NOT NULL,
  "windowDays" INTEGER NOT NULL DEFAULT 30,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SloTarget_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SloTarget_name_key" ON "SloTarget"("name");

CREATE TABLE "AvailabilityProbe" (
  "id" TEXT NOT NULL,
  "target" TEXT NOT NULL,
  "ok" BOOLEAN NOT NULL,
  "statusCode" INTEGER,
  "latencyMs" INTEGER NOT NULL,
  "error" TEXT,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AvailabilityProbe_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AvailabilityProbe_target_checkedAt_idx" ON "AvailabilityProbe"("target", "checkedAt");

CREATE TABLE "CapacitySnapshot" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "usedBytes" DOUBLE PRECISION NOT NULL,
  "totalBytes" DOUBLE PRECISION NOT NULL,
  "metrics" JSONB NOT NULL,
  "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CapacitySnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CapacitySnapshot_kind_takenAt_idx" ON "CapacitySnapshot"("kind", "takenAt");

CREATE TABLE "SlowQueryLog" (
  "id" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "ms" INTEGER NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SlowQueryLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SlowQueryLog_at_idx" ON "SlowQueryLog"("at");
CREATE INDEX "SlowQueryLog_model_at_idx" ON "SlowQueryLog"("model", "at");

CREATE TABLE "CircuitEvent" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "fromState" TEXT NOT NULL,
  "toState" TEXT NOT NULL,
  "detail" TEXT,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CircuitEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CircuitEvent_name_at_idx" ON "CircuitEvent"("name", "at");

CREATE TABLE "RoleRateLimit" (
  "id" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "multiplierPct" INTEGER NOT NULL DEFAULT 100,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RoleRateLimit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RoleRateLimit_role_key" ON "RoleRateLimit"("role");

CREATE TABLE "CachePolicy" (
  "id" TEXT NOT NULL,
  "tag" TEXT NOT NULL,
  "ttlSeconds" INTEGER NOT NULL,
  "note" TEXT,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CachePolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CachePolicy_tag_key" ON "CachePolicy"("tag");

CREATE TABLE "CacheInvalidationLog" (
  "id" TEXT NOT NULL,
  "tag" TEXT NOT NULL,
  "keysCleared" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "byId" TEXT,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CacheInvalidationLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CacheInvalidationLog_at_idx" ON "CacheInvalidationLog"("at");

CREATE TABLE "PerfReport" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "csv" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PerfReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PerfReport_kind_createdAt_idx" ON "PerfReport"("kind", "createdAt");

CREATE TABLE "PerfTestRun" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "scenario" TEXT NOT NULL,
  "durationSec" INTEGER NOT NULL,
  "concurrency" INTEGER NOT NULL,
  "requests" INTEGER NOT NULL,
  "errors" INTEGER NOT NULL,
  "p50" INTEGER NOT NULL,
  "p95" INTEGER NOT NULL,
  "p99" INTEGER NOT NULL,
  "passed" BOOLEAN NOT NULL,
  "reasons" JSONB NOT NULL,
  "ranBy" TEXT NOT NULL,
  "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PerfTestRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PerfTestRun_name_ranAt_idx" ON "PerfTestRun"("name", "ranAt");

CREATE TABLE "UploadSession" (
  "id" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "totalBytes" INTEGER NOT NULL,
  "chunkBytes" INTEGER NOT NULL,
  "received" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "sha256" TEXT,
  "ownerId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "assetId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "UploadSession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "UploadSession_ownerId_status_idx" ON "UploadSession"("ownerId", "status");


-- A39: backup sizes exceed 2 GB; widen from INTEGER
ALTER TABLE "BackupRun" ALTER COLUMN "sizeBytes" TYPE DOUBLE PRECISION;
CREATE TABLE "HelpArticle" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "audience" JSONB NOT NULL,
  "steps" JSONB NOT NULL,
  "mediaUrl" TEXT,
  "mediaAssetId" TEXT,
  "durationSec" INTEGER,
  "transcript" TEXT,
  "format" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "version" INTEGER NOT NULL DEFAULT 1,
  "ownerId" TEXT NOT NULL,
  "reviewEveryDays" INTEGER NOT NULL DEFAULT 180,
  "nextReviewAt" TIMESTAMP(3),
  "lastReviewedAt" TIMESTAMP(3),
  "escalationCategory" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HelpArticle_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HelpArticle_slug_key" ON "HelpArticle"("slug");
CREATE INDEX "HelpArticle_kind_status_idx" ON "HelpArticle"("kind", "status");

CREATE TABLE "HelpArticleVersion" (
  "id" TEXT NOT NULL,
  "articleId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "steps" JSONB NOT NULL,
  "note" TEXT,
  "changedById" TEXT NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HelpArticleVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HelpArticleVersion_articleId_version_key" ON "HelpArticleVersion"("articleId", "version");

CREATE TABLE "HelpProgress" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "articleId" TEXT NOT NULL,
  "stepsDone" JSONB NOT NULL,
  "completedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HelpProgress_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HelpProgress_userId_articleId_key" ON "HelpProgress"("userId", "articleId");
CREATE INDEX "HelpProgress_articleId_idx" ON "HelpProgress"("articleId");

CREATE TABLE "OnboardingTemplate" (
  "id" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "items" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OnboardingTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OnboardingTemplate_audience_version_key" ON "OnboardingTemplate"("audience", "version");

CREATE TABLE "OnboardingChecklist" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "templateVersion" INTEGER NOT NULL,
  "done" JSONB NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "lastNudgedAt" TIMESTAMP(3),
  CONSTRAINT "OnboardingChecklist_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OnboardingChecklist_userId_audience_key" ON "OnboardingChecklist"("userId", "audience");
CREATE INDEX "OnboardingChecklist_audience_completedAt_idx" ON "OnboardingChecklist"("audience", "completedAt");

CREATE TABLE "FirstLoginState" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dismissedAt" TIMESTAMP(3),
  CONSTRAINT "FirstLoginState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FirstLoginState_userId_key" ON "FirstLoginState"("userId");

CREATE TABLE "HelpEscalation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "articleSlug" TEXT,
  "route" TEXT NOT NULL,
  "category" TEXT,
  "ticketId" TEXT,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HelpEscalation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "HelpEscalation_at_idx" ON "HelpEscalation"("at");

CREATE TABLE "HelpFeedback" (
  "id" TEXT NOT NULL,
  "articleId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "helpful" BOOLEAN NOT NULL,
  "comment" TEXT,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HelpFeedback_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HelpFeedback_articleId_userId_key" ON "HelpFeedback"("articleId", "userId");

