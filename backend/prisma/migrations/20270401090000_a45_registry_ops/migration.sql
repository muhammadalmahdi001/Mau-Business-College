CREATE TABLE "A45AiPolicy" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL DEFAULT 'global',
  "scopeId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiPolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiPolicy_scope_scopeId_key_key" ON "A45AiPolicy"("scope", "scopeId", "key");

CREATE TABLE "A45AiCallLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "courseId" TEXT,
  "assessmentId" TEXT,
  "provider" TEXT NOT NULL,
  "modelId" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "cached" BOOLEAN NOT NULL DEFAULT false,
  "outcome" TEXT NOT NULL DEFAULT 'ok',
  "reason" TEXT,
  "promptTokens" INTEGER NOT NULL DEFAULT 0,
  "responseTokens" INTEGER NOT NULL DEFAULT 0,
  "costEstimate" DOUBLE PRECISION,
  "latencyMs" INTEGER NOT NULL DEFAULT 0,
  "redactions" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiCallLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiCallLog_userId_createdAt_idx" ON "A45AiCallLog"("userId", "createdAt");
CREATE INDEX "A45AiCallLog_courseId_createdAt_idx" ON "A45AiCallLog"("courseId", "createdAt");
CREATE INDEX "A45AiCallLog_feature_createdAt_idx" ON "A45AiCallLog"("feature", "createdAt");
CREATE INDEX "A45AiCallLog_createdAt_idx" ON "A45AiCallLog"("createdAt");

CREATE TABLE "A45AiCourseBudget" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "monthlyTokens" INTEGER NOT NULL DEFAULT 0,
  "monthlyCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "alertPct" INTEGER NOT NULL DEFAULT 80,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiCourseBudget_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiCourseBudget_courseId_key" ON "A45AiCourseBudget"("courseId");

CREATE TABLE "A45AiBudgetAlert" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "scopeId" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "level" TEXT NOT NULL,
  "pct" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "message" TEXT NOT NULL,
  "acknowledgedById" TEXT,
  "acknowledgedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiBudgetAlert_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiBudgetAlert_scope_scopeId_month_level_key" ON "A45AiBudgetAlert"("scope", "scopeId", "month", "level");
CREATE INDEX "A45AiBudgetAlert_month_idx" ON "A45AiBudgetAlert"("month");

CREATE TABLE "A45AiCache" (
  "id" TEXT NOT NULL,
  "cacheKey" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "modelId" TEXT NOT NULL,
  "response" TEXT NOT NULL,
  "hits" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiCache_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiCache_cacheKey_key" ON "A45AiCache"("cacheKey");
CREATE INDEX "A45AiCache_expiresAt_idx" ON "A45AiCache"("expiresAt");

CREATE TABLE "A45AiAbuseState" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "strikes" INTEGER NOT NULL DEFAULT 0,
  "blockedUntil" TIMESTAMP(3),
  "lastReason" TEXT,
  "lastStrikeAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiAbuseState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiAbuseState_userId_key" ON "A45AiAbuseState"("userId");

CREATE TABLE "A45AiAssessmentPolicy" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'none',
  "allowedFeatures" JSONB NOT NULL,
  "windowStart" TIMESTAMP(3),
  "windowEnd" TIMESTAMP(3),
  "note" TEXT,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiAssessmentPolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiAssessmentPolicy_assessmentId_key" ON "A45AiAssessmentPolicy"("assessmentId");

CREATE TABLE "A45AiCourseSwitch" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "allowedFeatures" JSONB NOT NULL,
  "note" TEXT,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiCourseSwitch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiCourseSwitch_courseId_key" ON "A45AiCourseSwitch"("courseId");

CREATE TABLE "A45AiGeneratedContent" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "callLogId" TEXT,
  "contentType" TEXT NOT NULL DEFAULT 'text',
  "contentRef" TEXT,
  "label" TEXT NOT NULL,
  "modelId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiGeneratedContent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiGeneratedContent_userId_createdAt_idx" ON "A45AiGeneratedContent"("userId", "createdAt");
CREATE INDEX "A45AiGeneratedContent_contentType_contentRef_idx" ON "A45AiGeneratedContent"("contentType", "contentRef");

CREATE TABLE "A45AiDecision" (
  "id" TEXT NOT NULL,
  "callLogId" TEXT,
  "userId" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "courseId" TEXT,
  "stage" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "rule" TEXT NOT NULL,
  "detail" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiDecision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiDecision_userId_createdAt_idx" ON "A45AiDecision"("userId", "createdAt");
CREATE INDEX "A45AiDecision_stage_createdAt_idx" ON "A45AiDecision"("stage", "createdAt");
CREATE INDEX "A45AiDecision_callLogId_idx" ON "A45AiDecision"("callLogId");

CREATE TABLE "A45AiModelVersion" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "modelId" TEXT NOT NULL,
  "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "calls" INTEGER NOT NULL DEFAULT 0,
  "previousModelId" TEXT,
  "notes" TEXT,
  CONSTRAINT "A45AiModelVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiModelVersion_provider_modelId_key" ON "A45AiModelVersion"("provider", "modelId");

CREATE TABLE "A45AiEvalCase" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "prompt" TEXT NOT NULL,
  "systemPrompt" TEXT,
  "expect" JSONB NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiEvalCase_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiEvalCase_name_key" ON "A45AiEvalCase"("name");

CREATE TABLE "A45AiEvalRun" (
  "id" TEXT NOT NULL,
  "startedById" TEXT,
  "modelId" TEXT NOT NULL,
  "total" INTEGER NOT NULL DEFAULT 0,
  "passed" INTEGER NOT NULL DEFAULT 0,
  "failed" INTEGER NOT NULL DEFAULT 0,
  "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "results" JSONB NOT NULL,
  "durationMs" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiEvalRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiEvalRun_createdAt_idx" ON "A45AiEvalRun"("createdAt");

CREATE TABLE "A45AiBenchmark" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "modelId" TEXT NOT NULL,
  "baselineId" TEXT,
  "caseCount" INTEGER NOT NULL DEFAULT 0,
  "avgScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "avgLatencyMs" INTEGER NOT NULL DEFAULT 0,
  "p95LatencyMs" INTEGER NOT NULL DEFAULT 0,
  "verdict" TEXT NOT NULL,
  "detail" JSONB NOT NULL,
  "startedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiBenchmark_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiBenchmark_modelId_createdAt_idx" ON "A45AiBenchmark"("modelId", "createdAt");

CREATE TABLE "A45AiGroundingEval" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "feature" TEXT NOT NULL,
  "callLogId" TEXT,
  "question" TEXT,
  "answer" TEXT NOT NULL,
  "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "supportedSentences" INTEGER NOT NULL DEFAULT 0,
  "totalSentences" INTEGER NOT NULL DEFAULT 0,
  "citations" JSONB NOT NULL,
  "verdict" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiGroundingEval_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiGroundingEval_feature_createdAt_idx" ON "A45AiGroundingEval"("feature", "createdAt");

CREATE TABLE "A45AiProviderHealth" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "level" TEXT NOT NULL,
  "calls" INTEGER NOT NULL DEFAULT 0,
  "failures" INTEGER NOT NULL DEFAULT 0,
  "errorRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "p95Ms" INTEGER NOT NULL DEFAULT 0,
  "circuit" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiProviderHealth_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiProviderHealth_provider_createdAt_idx" ON "A45AiProviderHealth"("provider", "createdAt");

CREATE TABLE "A45AiLatencyBreach" (
  "id" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "modelId" TEXT NOT NULL,
  "p95Ms" INTEGER NOT NULL DEFAULT 0,
  "thresholdMs" INTEGER NOT NULL DEFAULT 0,
  "windowMins" INTEGER NOT NULL DEFAULT 0,
  "samples" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiLatencyBreach_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiLatencyBreach_feature_createdAt_idx" ON "A45AiLatencyBreach"("feature", "createdAt");

CREATE TABLE "A45AiResourceRule" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "allowed" BOOLEAN NOT NULL DEFAULT true,
  "note" TEXT,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiResourceRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiResourceRule_kind_role_key" ON "A45AiResourceRule"("kind", "role");

CREATE TABLE "A45AiToolGrant" (
  "id" TEXT NOT NULL,
  "tool" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "requiresApproval" BOOLEAN NOT NULL DEFAULT false,
  "argRules" JSONB NOT NULL,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiToolGrant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiToolGrant_tool_role_key" ON "A45AiToolGrant"("tool", "role");

CREATE TABLE "A45AiToolCall" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "tool" TEXT NOT NULL,
  "args" JSONB NOT NULL,
  "decision" TEXT NOT NULL,
  "reason" TEXT,
  "approvalStatus" TEXT NOT NULL DEFAULT 'none',
  "approvedById" TEXT,
  "callLogId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiToolCall_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiToolCall_userId_createdAt_idx" ON "A45AiToolCall"("userId", "createdAt");
CREATE INDEX "A45AiToolCall_tool_decision_idx" ON "A45AiToolCall"("tool", "decision");

CREATE TABLE "A45AiDataAccess" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "subjectUserId" TEXT,
  "feature" TEXT NOT NULL,
  "resourceKind" TEXT NOT NULL,
  "resourceId" TEXT,
  "purpose" TEXT NOT NULL,
  "courseId" TEXT,
  "callLogId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiDataAccess_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiDataAccess_userId_createdAt_idx" ON "A45AiDataAccess"("userId", "createdAt");
CREATE INDEX "A45AiDataAccess_subjectUserId_createdAt_idx" ON "A45AiDataAccess"("subjectUserId", "createdAt");
CREATE INDEX "A45AiDataAccess_resourceKind_resourceId_idx" ON "A45AiDataAccess"("resourceKind", "resourceId");

CREATE TABLE "A45AiKillSwitch" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "target" TEXT NOT NULL,
  "engaged" BOOLEAN NOT NULL DEFAULT false,
  "reason" TEXT,
  "engagedById" TEXT,
  "engagedAt" TIMESTAMP(3),
  "releasedById" TEXT,
  "releasedAt" TIMESTAMP(3),
  "autoTripped" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiKillSwitch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiKillSwitch_scope_target_key" ON "A45AiKillSwitch"("scope", "target");

CREATE TABLE "A45AiExport" (
  "id" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "filters" JSONB NOT NULL,
  "rowCount" INTEGER NOT NULL DEFAULT 0,
  "format" TEXT NOT NULL DEFAULT 'csv',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiExport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiExport_requestedById_createdAt_idx" ON "A45AiExport"("requestedById", "createdAt");

CREATE TABLE "A45AiTrustInjectionEvent" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "context" TEXT NOT NULL,
  "sourceTitle" TEXT,
  "hits" JSONB NOT NULL,
  "score" INTEGER NOT NULL DEFAULT 0,
  "action" TEXT NOT NULL DEFAULT 'neutralized',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiTrustInjectionEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiTrustInjectionEvent_context_createdAt_idx" ON "A45AiTrustInjectionEvent"("context", "createdAt");

CREATE TABLE "A45AiTrustAnswerConfidence" (
  "id" TEXT NOT NULL,
  "messageId" TEXT,
  "userId" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "level" TEXT NOT NULL,
  "wording" TEXT NOT NULL,
  "supportedRatio" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "sourceCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiTrustAnswerConfidence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiTrustAnswerConfidence_messageId_key" ON "A45AiTrustAnswerConfidence"("messageId");
CREATE INDEX "A45AiTrustAnswerConfidence_userId_createdAt_idx" ON "A45AiTrustAnswerConfidence"("userId", "createdAt");

CREATE TABLE "A45AiTrustHallucinationReport" (
  "id" TEXT NOT NULL,
  "reporterId" TEXT NOT NULL,
  "messageId" TEXT,
  "conversationId" TEXT,
  "category" TEXT NOT NULL,
  "claim" TEXT NOT NULL,
  "detail" TEXT,
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "status" TEXT NOT NULL DEFAULT 'open',
  "reviewerId" TEXT,
  "resolution" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "A45AiTrustHallucinationReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiTrustHallucinationReport_status_priority_idx" ON "A45AiTrustHallucinationReport"("status", "priority");
CREATE INDEX "A45AiTrustHallucinationReport_reporterId_idx" ON "A45AiTrustHallucinationReport"("reporterId");
CREATE INDEX "A45AiTrustHallucinationReport_messageId_idx" ON "A45AiTrustHallucinationReport"("messageId");

CREATE TABLE "A45AiTrustHistorySetting" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "historyEnabled" BOOLEAN NOT NULL DEFAULT true,
  "retainDays" INTEGER,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiTrustHistorySetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiTrustHistorySetting_userId_key" ON "A45AiTrustHistorySetting"("userId");

CREATE TABLE "A45AiTrustDeletionLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "conversations" INTEGER NOT NULL DEFAULT 0,
  "messages" INTEGER NOT NULL DEFAULT 0,
  "held" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiTrustDeletionLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45AiTrustDeletionLog_userId_createdAt_idx" ON "A45AiTrustDeletionLog"("userId", "createdAt");

CREATE TABLE "A45AiTrustRetentionPolicy" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL DEFAULT 'all',
  "role" TEXT,
  "days" INTEGER NOT NULL,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiTrustRetentionPolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiTrustRetentionPolicy_scope_role_key" ON "A45AiTrustRetentionPolicy"("scope", "role");

CREATE TABLE "A45AiTrustConsentRequirement" (
  "id" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "summary" TEXT,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiTrustConsentRequirement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiTrustConsentRequirement_feature_key" ON "A45AiTrustConsentRequirement"("feature");

CREATE TABLE "A45AiTrustConsent" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "granted" BOOLEAN NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiTrustConsent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiTrustConsent_userId_feature_key" ON "A45AiTrustConsent"("userId", "feature");
CREATE INDEX "A45AiTrustConsent_feature_granted_idx" ON "A45AiTrustConsent"("feature", "granted");

CREATE TABLE "A45AiTrustAccessPref" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "plainLanguage" BOOLEAN NOT NULL DEFAULT false,
  "screenReader" BOOLEAN NOT NULL DEFAULT false,
  "verbosity" TEXT NOT NULL DEFAULT 'normal',
  "readAloud" BOOLEAN NOT NULL DEFAULT false,
  "largeText" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45AiTrustAccessPref_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45AiTrustAccessPref_userId_key" ON "A45AiTrustAccessPref"("userId");

CREATE TABLE "A45IntPolicyView" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "policyId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntPolicyView_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntPolicyView_policyId_version_idx" ON "A45IntPolicyView"("policyId", "version");
CREATE INDEX "A45IntPolicyView_userId_idx" ON "A45IntPolicyView"("userId");

CREATE TABLE "A45IntAcknowledgement" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "policyId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "statement" TEXT NOT NULL,
  "ackedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntAcknowledgement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntAcknowledgement_userId_policyId_version_key" ON "A45IntAcknowledgement"("userId", "policyId", "version");
CREATE INDEX "A45IntAcknowledgement_policyId_version_idx" ON "A45IntAcknowledgement"("policyId", "version");

CREATE TABLE "A45IntResourceDeclaration" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "openBook" BOOLEAN NOT NULL DEFAULT false,
  "resources" JSONB NOT NULL,
  "collaboration" TEXT NOT NULL DEFAULT 'none',
  "notes" TEXT,
  "setById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntResourceDeclaration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntResourceDeclaration_assessmentId_key" ON "A45IntResourceDeclaration"("assessmentId");

CREATE TABLE "A45IntAiDeclaration" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "level" TEXT NOT NULL DEFAULT 'none',
  "allowedUses" JSONB NOT NULL,
  "disclosureRequired" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT,
  "setById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntAiDeclaration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntAiDeclaration_assessmentId_key" ON "A45IntAiDeclaration"("assessmentId");

CREATE TABLE "A45IntStudentDeclaration" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "statement" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntStudentDeclaration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntStudentDeclaration_assessmentId_userId_kind_key" ON "A45IntStudentDeclaration"("assessmentId", "userId", "kind");
CREATE INDEX "A45IntStudentDeclaration_assessmentId_kind_idx" ON "A45IntStudentDeclaration"("assessmentId", "kind");

CREATE TABLE "A45IntCitationCheck" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "missingReferences" JSONB NOT NULL,
  "unusedReferences" JSONB NOT NULL,
  "uncitedQuotes" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntCitationCheck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntCitationCheck_submissionId_idx" ON "A45IntCitationCheck"("submissionId");

CREATE TABLE "A45IntEvidence" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "sourceRef" TEXT,
  "contentHash" TEXT NOT NULL,
  "prevHash" TEXT,
  "authorisationRef" TEXT NOT NULL,
  "collectedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntEvidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntEvidence_caseId_createdAt_idx" ON "A45IntEvidence"("caseId", "createdAt");

CREATE TABLE "A45IntResponse" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3),
  "authorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntResponse_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntResponse_caseId_createdAt_idx" ON "A45IntResponse"("caseId", "createdAt");

CREATE TABLE "A45IntHumanReview" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "evidenceReviewed" BOOLEAN NOT NULL DEFAULT false,
  "responseReviewed" BOOLEAN NOT NULL DEFAULT false,
  "finding" TEXT NOT NULL,
  "recommendation" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntHumanReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntHumanReview_caseId_idx" ON "A45IntHumanReview"("caseId");

CREATE TABLE "A45IntCaseAccess" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "grantedById" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "A45IntCaseAccess_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntCaseAccess_caseId_idx" ON "A45IntCaseAccess"("caseId");
CREATE INDEX "A45IntCaseAccess_userId_idx" ON "A45IntCaseAccess"("userId");

CREATE TABLE "A45IntAccessLog" (
  "id" TEXT NOT NULL,
  "caseId" TEXT,
  "userId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "allowed" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntAccessLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntAccessLog_caseId_createdAt_idx" ON "A45IntAccessLog"("caseId", "createdAt");

CREATE TABLE "A45IntRepeatFlag" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "tier" TEXT NOT NULL,
  "count" INTEGER NOT NULL,
  "reportedToId" TEXT,
  "acknowledgedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntRepeatFlag_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntRepeatFlag_caseId_key" ON "A45IntRepeatFlag"("caseId");
CREATE INDEX "A45IntRepeatFlag_studentId_idx" ON "A45IntRepeatFlag"("studentId");

CREATE TABLE "A45IntRemediation" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'assigned',
  "evidence" TEXT,
  "assignedById" TEXT NOT NULL,
  "completedAt" TIMESTAMP(3),
  "verifiedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntRemediation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntRemediation_caseId_idx" ON "A45IntRemediation"("caseId");
CREATE INDEX "A45IntRemediation_studentId_status_idx" ON "A45IntRemediation"("studentId", "status");

CREATE TABLE "A45IntAuthenticityMeasure" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "measures" JSONB NOT NULL,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntAuthenticityMeasure_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntAuthenticityMeasure_assessmentId_key" ON "A45IntAuthenticityMeasure"("assessmentId");

CREATE TABLE "A45IntExposurePolicy" (
  "id" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "maxExposures" INTEGER NOT NULL DEFAULT 200,
  "windowDays" INTEGER NOT NULL DEFAULT 365,
  "retiredAt" TIMESTAMP(3),
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntExposurePolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntExposurePolicy_questionId_key" ON "A45IntExposurePolicy"("questionId");

CREATE TABLE "A45IntExposureLog" (
  "id" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "assessmentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntExposureLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntExposureLog_questionId_createdAt_idx" ON "A45IntExposureLog"("questionId", "createdAt");
CREATE INDEX "A45IntExposureLog_userId_idx" ON "A45IntExposureLog"("userId");

CREATE TABLE "A45IntFalsePositive" (
  "id" TEXT NOT NULL,
  "caseId" TEXT,
  "similarityCheckId" TEXT,
  "reportedById" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "reviewerId" TEXT,
  "resolution" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "A45IntFalsePositive_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntFalsePositive_status_idx" ON "A45IntFalsePositive"("status");
CREATE INDEX "A45IntFalsePositive_caseId_idx" ON "A45IntFalsePositive"("caseId");

CREATE TABLE "A45IntReportSnapshot" (
  "id" TEXT NOT NULL,
  "periodFrom" TIMESTAMP(3) NOT NULL,
  "periodTo" TIMESTAMP(3) NOT NULL,
  "data" JSONB NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntReportSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntReportSnapshot_createdAt_idx" ON "A45IntReportSnapshot"("createdAt");

CREATE TABLE "A45IntgSsoConfig" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "issuer" TEXT NOT NULL,
  "authUrl" TEXT NOT NULL,
  "tokenUrl" TEXT NOT NULL,
  "userinfoUrl" TEXT,
  "clientId" TEXT NOT NULL,
  "secretEnc" TEXT,
  "emailDomains" JSONB NOT NULL,
  "roleMap" JSONB NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgSsoConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgSsoConfig_key_key" ON "A45IntgSsoConfig"("key");

CREATE TABLE "A45IntgSsoLink" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "issuer" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "email" TEXT,
  "lastLoginAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgSsoLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgSsoLink_issuer_subject_key" ON "A45IntgSsoLink"("issuer", "subject");
CREATE INDEX "A45IntgSsoLink_userId_idx" ON "A45IntgSsoLink"("userId");

CREATE TABLE "A45IntgSsoState" (
  "id" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "nonce" TEXT NOT NULL,
  "configKey" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgSsoState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgSsoState_state_key" ON "A45IntgSsoState"("state");

CREATE TABLE "A45IntgTermSyncRun" (
  "id" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "received" INTEGER NOT NULL DEFAULT 0,
  "created" INTEGER NOT NULL DEFAULT 0,
  "updated" INTEGER NOT NULL DEFAULT 0,
  "unchanged" INTEGER NOT NULL DEFAULT 0,
  "rejected" INTEGER NOT NULL DEFAULT 0,
  "errors" JSONB NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgTermSyncRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntgTermSyncRun_source_createdAt_idx" ON "A45IntgTermSyncRun"("source", "createdAt");

CREATE TABLE "A45IntgTimetableSlot" (
  "id" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "courseId" TEXT,
  "courseCode" TEXT,
  "title" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'lecture',
  "venue" TEXT,
  "trainerUserId" TEXT,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "conflicts" JSONB NOT NULL,
  "runId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgTimetableSlot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgTimetableSlot_source_externalId_key" ON "A45IntgTimetableSlot"("source", "externalId");
CREATE INDEX "A45IntgTimetableSlot_startsAt_idx" ON "A45IntgTimetableSlot"("startsAt");
CREATE INDEX "A45IntgTimetableSlot_courseId_idx" ON "A45IntgTimetableSlot"("courseId");

CREATE TABLE "A45IntgTimetableRun" (
  "id" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "received" INTEGER NOT NULL DEFAULT 0,
  "applied" INTEGER NOT NULL DEFAULT 0,
  "rejected" INTEGER NOT NULL DEFAULT 0,
  "conflicts" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgTimetableRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "A45IntgCompletionOutbox" (
  "id" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgCompletionOutbox_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgCompletionOutbox_enrollmentId_key" ON "A45IntgCompletionOutbox"("enrollmentId");
CREATE INDEX "A45IntgCompletionOutbox_status_nextAttemptAt_idx" ON "A45IntgCompletionOutbox"("status", "nextAttemptAt");

CREATE TABLE "A45IntgEmailLog" (
  "id" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "userId" TEXT,
  "toDomain" TEXT NOT NULL,
  "templateKey" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgEmailLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntgEmailLog_userId_createdAt_idx" ON "A45IntgEmailLog"("userId", "createdAt");

CREATE TABLE "A45IntgEmailSuppression" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgEmailSuppression_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgEmailSuppression_email_key" ON "A45IntgEmailSuppression"("email");

CREATE TABLE "A45IntgSmsLog" (
  "id" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "userId" TEXT,
  "msisdnTail" TEXT NOT NULL,
  "segments" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL,
  "reason" TEXT,
  "providerRef" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgSmsLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntgSmsLog_userId_createdAt_idx" ON "A45IntgSmsLog"("userId", "createdAt");

CREATE TABLE "A45IntgSmsOptOut" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgSmsOptOut_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgSmsOptOut_userId_key" ON "A45IntgSmsOptOut"("userId");

CREATE TABLE "A45IntgPushLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "subscriptionId" TEXT,
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgPushLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntgPushLog_userId_createdAt_idx" ON "A45IntgPushLog"("userId", "createdAt");

CREATE TABLE "A45IntgPaymentEvent" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "invoiceId" TEXT,
  "amount" DOUBLE PRECISION NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'KES',
  "status" TEXT NOT NULL,
  "signatureOk" BOOLEAN NOT NULL DEFAULT false,
  "outcome" TEXT NOT NULL,
  "note" TEXT,
  "rawHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgPaymentEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgPaymentEvent_provider_eventId_key" ON "A45IntgPaymentEvent"("provider", "eventId");
CREATE INDEX "A45IntgPaymentEvent_reference_idx" ON "A45IntgPaymentEvent"("reference");

CREATE TABLE "A45IntgCalendarLink" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "feedId" TEXT NOT NULL,
  "scope" TEXT NOT NULL DEFAULT 'all',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "A45IntgCalendarLink_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntgCalendarLink_userId_idx" ON "A45IntgCalendarLink"("userId");

CREATE TABLE "A45IntgStoredDocument" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "ownerType" TEXT NOT NULL,
  "ownerRef" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "bytes" INTEGER NOT NULL,
  "sha256" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "A45IntgStoredDocument_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgStoredDocument_objectKey_key" ON "A45IntgStoredDocument"("objectKey");
CREATE INDEX "A45IntgStoredDocument_ownerType_ownerRef_idx" ON "A45IntgStoredDocument"("ownerType", "ownerRef");

CREATE TABLE "A45IntgVideoAsset" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "videoId" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "embedUrl" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "privacy" TEXT NOT NULL DEFAULT 'public',
  "status" TEXT NOT NULL DEFAULT 'active',
  "lastCheckAt" TIMESTAMP(3),
  "lastCheckOk" BOOLEAN,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgVideoAsset_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgVideoAsset_lessonId_provider_videoId_key" ON "A45IntgVideoAsset"("lessonId", "provider", "videoId");
CREATE INDEX "A45IntgVideoAsset_courseId_idx" ON "A45IntgVideoAsset"("courseId");

CREATE TABLE "A45IntgHelpdeskTicket" (
  "id" TEXT NOT NULL,
  "localRef" TEXT NOT NULL,
  "requesterId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "bodyRedacted" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "externalId" TEXT,
  "externalUrl" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgHelpdeskTicket_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgHelpdeskTicket_localRef_key" ON "A45IntgHelpdeskTicket"("localRef");
CREATE INDEX "A45IntgHelpdeskTicket_requesterId_idx" ON "A45IntgHelpdeskTicket"("requesterId");
CREATE INDEX "A45IntgHelpdeskTicket_status_idx" ON "A45IntgHelpdeskTicket"("status");

CREATE TABLE "A45IntgSheetJob" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "rows" INTEGER NOT NULL DEFAULT 0,
  "accepted" INTEGER NOT NULL DEFAULT 0,
  "rejected" INTEGER NOT NULL DEFAULT 0,
  "dryRun" BOOLEAN NOT NULL DEFAULT false,
  "errors" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgSheetJob_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntgSheetJob_actorId_createdAt_idx" ON "A45IntgSheetJob"("actorId", "createdAt");

CREATE TABLE "A45IntgAlertRule" (
  "id" TEXT NOT NULL,
  "integrationKey" TEXT NOT NULL,
  "threshold" INTEGER NOT NULL DEFAULT 3,
  "cooldownMin" INTEGER NOT NULL DEFAULT 60,
  "notifyRoles" JSONB NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgAlertRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgAlertRule_integrationKey_key" ON "A45IntgAlertRule"("integrationKey");

CREATE TABLE "A45IntgFailureState" (
  "id" TEXT NOT NULL,
  "integrationKey" TEXT NOT NULL,
  "consecutive" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "lastFailureAt" TIMESTAMP(3),
  "lastAlertAt" TIMESTAMP(3),
  "openSince" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "A45IntgFailureState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A45IntgFailureState_integrationKey_key" ON "A45IntgFailureState"("integrationKey");

CREATE TABLE "A45IntgAlertLog" (
  "id" TEXT NOT NULL,
  "integrationKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "recipients" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgAlertLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntgAlertLog_integrationKey_createdAt_idx" ON "A45IntgAlertLog"("integrationKey", "createdAt");

CREATE TABLE "A45IntgTestEnv" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "sandboxId" TEXT,
  "mode" TEXT NOT NULL DEFAULT 'fake',
  "overrides" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgTestEnv_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntgTestEnv_ownerId_idx" ON "A45IntgTestEnv"("ownerId");

CREATE TABLE "A45IntgTestRun" (
  "id" TEXT NOT NULL,
  "envId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "ok" BOOLEAN NOT NULL,
  "detail" TEXT NOT NULL,
  "durationMs" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45IntgTestRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45IntgTestRun_envId_createdAt_idx" ON "A45IntgTestRun"("envId", "createdAt");

CREATE TABLE "A45TstRun" (
  "id" TEXT NOT NULL,
  "packCode" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'manual',
  "tests" INTEGER NOT NULL DEFAULT 0,
  "passed" INTEGER NOT NULL DEFAULT 0,
  "failed" INTEGER NOT NULL DEFAULT 0,
  "skipped" INTEGER NOT NULL DEFAULT 0,
  "durationMs" INTEGER NOT NULL DEFAULT 0,
  "failures" JSONB NOT NULL,
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45TstRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45TstRun_packCode_createdAt_idx" ON "A45TstRun"("packCode", "createdAt");

CREATE TABLE "A45TstFinding" (
  "id" TEXT NOT NULL,
  "packCode" TEXT NOT NULL,
  "rule" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "detail" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "resolvedById" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A45TstFinding_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A45TstFinding_packCode_status_idx" ON "A45TstFinding"("packCode", "status");

