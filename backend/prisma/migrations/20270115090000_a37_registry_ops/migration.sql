CREATE TABLE "ImportSessionMeta" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "policy" TEXT NOT NULL DEFAULT 'skip_bad',
  "sensitive" BOOLEAN NOT NULL DEFAULT false,
  "approvalStatus" TEXT NOT NULL DEFAULT 'none',
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "stagedCsv" TEXT,
  "stagedMapping" JSONB,
  "headers" JSONB,
  "createdIds" JSONB NOT NULL,
  "failedRows" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'staged',
  "committedAt" TIMESTAMP(3),
  "rolledBackAt" TIMESTAMP(3),
  "rolledBackById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ImportSessionMeta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ImportSessionMeta_sessionId_key" ON "ImportSessionMeta"("sessionId");
CREATE INDEX "ImportSessionMeta_entity_status_idx" ON "ImportSessionMeta"("entity", "status");
CREATE INDEX "ImportSessionMeta_approvalStatus_idx" ON "ImportSessionMeta"("approvalStatus");

CREATE TABLE "ImportChange" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "field" TEXT NOT NULL,
  "before" TEXT NOT NULL,
  "after" TEXT NOT NULL,
  "revertedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ImportChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ImportChange_sessionId_idx" ON "ImportChange"("sessionId");
CREATE INDEX "ImportChange_userId_idx" ON "ImportChange"("userId");

CREATE TABLE "CohortGroup" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "intake" TEXT NOT NULL,
  "studyMode" TEXT NOT NULL DEFAULT 'FULL_TIME',
  "capacity" INTEGER,
  "startsOn" TIMESTAMP(3),
  "importSessionId" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CohortGroup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CohortGroup_code_key" ON "CohortGroup"("code");
CREATE INDEX "CohortGroup_programmeId_intake_idx" ON "CohortGroup"("programmeId", "intake");

CREATE TABLE "MigrationReport" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "verdict" TEXT NOT NULL,
  "findings" JSONB NOT NULL,
  "reconciliation" JSONB NOT NULL,
  "sourceLabel" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MigrationReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MigrationReport_kind_createdAt_idx" ON "MigrationReport"("kind", "createdAt");

CREATE TABLE "AccountInvitation" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "invitedById" TEXT NOT NULL,
  "note" TEXT,
  "courseId" TEXT,
  "acceptedAt" TIMESTAMP(3),
  "acceptedUserId" TEXT,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccountInvitation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AccountInvitation_tokenHash_key" ON "AccountInvitation"("tokenHash");
CREATE INDEX "AccountInvitation_email_idx" ON "AccountInvitation"("email");
CREATE INDEX "AccountInvitation_invitedById_idx" ON "AccountInvitation"("invitedById");

CREATE TABLE "ObserverGrant" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "courseId" TEXT,
  "studentId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdById" TEXT NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ObserverGrant_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ObserverGrant_userId_revokedAt_idx" ON "ObserverGrant"("userId", "revokedAt");

CREATE TABLE "OnboardingTask" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "doneById" TEXT,
  "doneAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OnboardingTask_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OnboardingTask_userId_kind_key_key" ON "OnboardingTask"("userId", "kind", "key");
CREATE INDEX "OnboardingTask_userId_kind_idx" ON "OnboardingTask"("userId", "kind");

CREATE TABLE "AbuseChallenge" (
  "id" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "nonce" TEXT NOT NULL,
  "difficulty" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "solvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AbuseChallenge_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AbuseChallenge_subject_createdAt_idx" ON "AbuseChallenge"("subject", "createdAt");

CREATE TABLE "LogoutTarget" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "secretEnv" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "lastStatus" TEXT,
  "lastAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LogoutTarget_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LogoutTarget_name_key" ON "LogoutTarget"("name");

CREATE TABLE "LogoutDelivery" (
  "id" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "payload" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LogoutDelivery_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LogoutDelivery_status_nextAttemptAt_idx" ON "LogoutDelivery"("status", "nextAttemptAt");

CREATE TABLE "IdentityProvider" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "issuer" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "clientSecretEnv" TEXT NOT NULL,
  "authUrl" TEXT NOT NULL,
  "tokenUrl" TEXT NOT NULL,
  "scopes" JSONB NOT NULL,
  "allowedDomains" JSONB NOT NULL,
  "roleMap" JSONB NOT NULL,
  "defaultRole" TEXT NOT NULL,
  "autoProvision" BOOLEAN NOT NULL DEFAULT false,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IdentityProvider_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IdentityProvider_name_key" ON "IdentityProvider"("name");

CREATE TABLE "ExternalIdentity" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastLoginAt" TIMESTAMP(3),
  CONSTRAINT "ExternalIdentity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExternalIdentity_providerId_subject_key" ON "ExternalIdentity"("providerId", "subject");
CREATE INDEX "ExternalIdentity_userId_idx" ON "ExternalIdentity"("userId");

CREATE TABLE "SsoState" (
  "id" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "nonce" TEXT NOT NULL,
  "verifier" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SsoState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SsoState_state_key" ON "SsoState"("state");

CREATE TABLE "CspReport" (
  "id" TEXT NOT NULL,
  "directive" TEXT NOT NULL,
  "blocked" TEXT NOT NULL,
  "documentUri" TEXT NOT NULL,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CspReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CspReport_createdAt_idx" ON "CspReport"("createdAt");
CREATE INDEX "CspReport_directive_idx" ON "CspReport"("directive");

CREATE TABLE "ApiAbuseEvent" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApiAbuseEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ApiAbuseEvent_key_createdAt_idx" ON "ApiAbuseEvent"("key", "createdAt");
CREATE INDEX "ApiAbuseEvent_kind_createdAt_idx" ON "ApiAbuseEvent"("kind", "createdAt");

CREATE TABLE "SecurityAlert" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "dedupeKey" TEXT NOT NULL,
  "detail" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "ackedById" TEXT,
  "ackedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SecurityAlert_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SecurityAlert_dedupeKey_key" ON "SecurityAlert"("dedupeKey");
CREATE INDEX "SecurityAlert_status_severity_idx" ON "SecurityAlert"("status", "severity");

CREATE TABLE "SealedField" (
  "id" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "ciphertext" TEXT NOT NULL,
  "blindIndex" TEXT NOT NULL,
  "keyVersion" INTEGER NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SealedField_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SealedField_entityType_entityId_kind_key" ON "SealedField"("entityType", "entityId", "kind");
CREATE INDEX "SealedField_blindIndex_idx" ON "SealedField"("blindIndex");

CREATE TABLE "EncryptionKeyVersion" (
  "id" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "envName" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "retiredAt" TIMESTAMP(3),
  CONSTRAINT "EncryptionKeyVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EncryptionKeyVersion_version_key" ON "EncryptionKeyVersion"("version");
CREATE UNIQUE INDEX "EncryptionKeyVersion_envName_key" ON "EncryptionKeyVersion"("envName");

CREATE TABLE "ServiceAccount" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "scopes" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastUsedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ServiceAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ServiceAccount_name_key" ON "ServiceAccount"("name");
CREATE UNIQUE INDEX "ServiceAccount_tokenHash_key" ON "ServiceAccount"("tokenHash");

CREATE TABLE "RetentionRule" (
  "id" TEXT NOT NULL,
  "recordClass" TEXT NOT NULL,
  "retainDays" INTEGER NOT NULL,
  "action" TEXT NOT NULL,
  "basis" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "lastRunAt" TIMESTAMP(3),
  "lastRunCount" INTEGER NOT NULL DEFAULT 0,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RetentionRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RetentionRule_recordClass_key" ON "RetentionRule"("recordClass");

CREATE TABLE "LegalHold" (
  "id" TEXT NOT NULL,
  "recordClass" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "placedById" TEXT NOT NULL,
  "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "releasedAt" TIMESTAMP(3),
  "releasedById" TEXT,
  CONSTRAINT "LegalHold_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LegalHold_recordClass_releasedAt_idx" ON "LegalHold"("recordClass", "releasedAt");

CREATE TABLE "FieldInventoryEntry" (
  "id" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "field" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "legalBasis" TEXT NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT false,
  "reviewedAt" TIMESTAMP(3),
  "reviewedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldInventoryEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FieldInventoryEntry_model_field_key" ON "FieldInventoryEntry"("model", "field");

CREATE TABLE "AccessReviewCampaign" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "openedById" TEXT NOT NULL,
  "signedOffById" TEXT,
  "signedOffAt" TIMESTAMP(3),
  "summary" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessReviewCampaign_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AccessReviewCampaign_kind_status_idx" ON "AccessReviewCampaign"("kind", "status");

CREATE TABLE "AccessReviewItem" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "subjectLabel" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "areas" JSONB NOT NULL,
  "flags" JSONB NOT NULL,
  "decision" TEXT,
  "reviewerId" TEXT,
  "note" TEXT,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "AccessReviewItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AccessReviewItem_campaignId_subjectId_key" ON "AccessReviewItem"("campaignId", "subjectId");
CREATE INDEX "AccessReviewItem_campaignId_idx" ON "AccessReviewItem"("campaignId");

CREATE TABLE "AcceptanceRun" (
  "id" TEXT NOT NULL,
  "results" JSONB NOT NULL,
  "manual" JSONB NOT NULL,
  "verdict" TEXT NOT NULL,
  "runById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AcceptanceRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AcceptanceRun_createdAt_idx" ON "AcceptanceRun"("createdAt");

CREATE TABLE "SupportRoutingRule" (
  "id" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "keywords" JSONB NOT NULL,
  "teamRole" TEXT NOT NULL,
  "assigneeUserId" TEXT,
  "priorityBoost" BOOLEAN NOT NULL DEFAULT false,
  "order" INTEGER NOT NULL DEFAULT 100,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportRoutingRule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SupportRoutingRule_active_order_idx" ON "SupportRoutingRule"("active", "order");

CREATE TABLE "TicketAttachment" (
  "id" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "messageId" TEXT,
  "assetId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "uploadedById" TEXT NOT NULL,
  "retainUntil" TIMESTAMP(3),
  "deletedAt" TIMESTAMP(3),
  "deleteReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TicketAttachment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TicketAttachment_ticketId_idx" ON "TicketAttachment"("ticketId");
CREATE INDEX "TicketAttachment_retainUntil_deletedAt_idx" ON "TicketAttachment"("retainUntil", "deletedAt");

CREATE TABLE "SupportFeedback" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "refId" TEXT,
  "score" INTEGER NOT NULL,
  "comment" TEXT,
  "followUpAt" TIMESTAMP(3),
  "followUpById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportFeedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SupportFeedback_channel_createdAt_idx" ON "SupportFeedback"("channel", "createdAt");
CREATE INDEX "SupportFeedback_userId_idx" ON "SupportFeedback"("userId");

CREATE TABLE "FaqEntry" (
  "id" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "answer" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'general',
  "pinned" BOOLEAN NOT NULL DEFAULT false,
  "published" BOOLEAN NOT NULL DEFAULT false,
  "helpful" INTEGER NOT NULL DEFAULT 0,
  "notHelpful" INTEGER NOT NULL DEFAULT 0,
  "sortOrder" INTEGER NOT NULL DEFAULT 100,
  "createdById" TEXT NOT NULL,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FaqEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FaqEntry_published_category_idx" ON "FaqEntry"("published", "category");

CREATE TABLE "TroubleshootFlow" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'technical',
  "startId" TEXT NOT NULL,
  "nodes" JSONB NOT NULL,
  "published" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TroubleshootFlow_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TroubleshootFlow_slug_key" ON "TroubleshootFlow"("slug");

CREATE TABLE "TroubleshootRun" (
  "id" TEXT NOT NULL,
  "flowId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "path" JSONB NOT NULL,
  "outcome" TEXT NOT NULL DEFAULT 'in_progress',
  "ticketId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TroubleshootRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TroubleshootRun_flowId_outcome_idx" ON "TroubleshootRun"("flowId", "outcome");

CREATE TABLE "SupportChatSession" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "misses" INTEGER NOT NULL DEFAULT 0,
  "ticketId" TEXT,
  "escalationReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  CONSTRAINT "SupportChatSession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SupportChatSession_userId_status_idx" ON "SupportChatSession"("userId", "status");

CREATE TABLE "SupportChatMessage" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "sourceRef" TEXT,
  "confidence" DOUBLE PRECISION,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportChatMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SupportChatMessage_sessionId_createdAt_idx" ON "SupportChatMessage"("sessionId", "createdAt");

CREATE TABLE "TicketDuplicateLink" (
  "id" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "duplicateOfId" TEXT NOT NULL,
  "score" DOUBLE PRECISION NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'suggested',
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TicketDuplicateLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TicketDuplicateLink_ticketId_duplicateOfId_key" ON "TicketDuplicateLink"("ticketId", "duplicateOfId");
CREATE INDEX "TicketDuplicateLink_status_idx" ON "TicketDuplicateLink"("status");

CREATE TABLE "TicketPrivacy" (
  "id" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "confidential" BOOLEAN NOT NULL DEFAULT true,
  "allowedUserIds" JSONB NOT NULL,
  "reason" TEXT NOT NULL,
  "setById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TicketPrivacy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TicketPrivacy_ticketId_key" ON "TicketPrivacy"("ticketId");

CREATE TABLE "AppointmentRequest" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "topic" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "options" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "assignedToId" TEXT,
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "location" TEXT,
  "staffNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppointmentRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AppointmentRequest_studentUserId_status_idx" ON "AppointmentRequest"("studentUserId", "status");
CREATE INDEX "AppointmentRequest_assignedToId_status_idx" ON "AppointmentRequest"("assignedToId", "status");

CREATE TABLE "LabLaunch" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "studentId" TEXT,
  "labCode" TEXT NOT NULL DEFAULT 'vbl',
  "unitId" TEXT,
  "lessonId" TEXT,
  "activityRef" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "returnPath" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'issued',
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "openedAt" TIMESTAMP(3),
  "lastActivityAt" TIMESTAMP(3),
  "resumeRef" TEXT,
  "returnedAt" TIMESTAMP(3),
  "returnStatus" TEXT,
  "failureCode" TEXT,
  CONSTRAINT "LabLaunch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LabLaunch_state_key" ON "LabLaunch"("state");
CREATE INDEX "LabLaunch_userId_status_idx" ON "LabLaunch"("userId", "status");
CREATE INDEX "LabLaunch_unitId_issuedAt_idx" ON "LabLaunch"("unitId", "issuedAt");

CREATE TABLE "LabAccessLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "labCode" TEXT,
  "unitId" TEXT,
  "studentId" TEXT,
  "ref" TEXT,
  "ip" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabAccessLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LabAccessLog_userId_createdAt_idx" ON "LabAccessLog"("userId", "createdAt");
CREATE INDEX "LabAccessLog_studentId_createdAt_idx" ON "LabAccessLog"("studentId", "createdAt");
CREATE INDEX "LabAccessLog_action_createdAt_idx" ON "LabAccessLog"("action", "createdAt");

CREATE TABLE "LabFailureReport" (
  "id" TEXT NOT NULL,
  "reporterId" TEXT NOT NULL,
  "launchId" TEXT,
  "unitId" TEXT,
  "labCode" TEXT,
  "category" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "status" TEXT NOT NULL DEFAULT 'open',
  "assignedToId" TEXT,
  "resolution" TEXT,
  "auto" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "LabFailureReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LabFailureReport_status_priority_idx" ON "LabFailureReport"("status", "priority");
CREATE INDEX "LabFailureReport_reporterId_idx" ON "LabFailureReport"("reporterId");

CREATE TABLE "LabDeadline" (
  "id" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "lessonId" TEXT,
  "assessmentId" TEXT,
  "title" TEXT NOT NULL,
  "opensAt" TIMESTAMP(3),
  "dueAt" TIMESTAMP(3) NOT NULL,
  "lateUntil" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabDeadline_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LabDeadline_lessonId_key" ON "LabDeadline"("lessonId");
CREATE INDEX "LabDeadline_unitId_dueAt_idx" ON "LabDeadline"("unitId", "dueAt");

CREATE TABLE "LabDeadlineExtension" (
  "id" TEXT NOT NULL,
  "deadlineId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "newDueAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "grantedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabDeadlineExtension_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LabDeadlineExtension_deadlineId_studentId_idx" ON "LabDeadlineExtension"("deadlineId", "studentId");

CREATE TABLE "LabReminderSent" (
  "id" TEXT NOT NULL,
  "deadlineId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "hoursBefore" INTEGER NOT NULL,
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabReminderSent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LabReminderSent_deadlineId_studentId_hoursBefore_key" ON "LabReminderSent"("deadlineId", "studentId", "hoursBefore");

CREATE TABLE "LabEvidenceExport" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "exportedById" TEXT NOT NULL,
  "format" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL,
  "activities" INTEGER NOT NULL,
  "results" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabEvidenceExport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LabEvidenceExport_studentId_unitId_idx" ON "LabEvidenceExport"("studentId", "unitId");

CREATE TABLE "VirtualLab" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "family" TEXT NOT NULL,
  "baseUrlEnv" TEXT NOT NULL,
  "ssoSecretEnv" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "lastHealthAt" TIMESTAMP(3),
  "lastHealthOk" BOOLEAN,
  "lastHealthDetail" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VirtualLab_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VirtualLab_code_key" ON "VirtualLab"("code");

CREATE TABLE "LabIntegrationAlert" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "dedupeKey" TEXT NOT NULL,
  "detail" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "ackedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabIntegrationAlert_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LabIntegrationAlert_dedupeKey_key" ON "LabIntegrationAlert"("dedupeKey");
CREATE INDEX "LabIntegrationAlert_status_severity_idx" ON "LabIntegrationAlert"("status", "severity");

CREATE TABLE "RequirementCitation" (
  "id" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "document" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "quote" TEXT,
  "url" TEXT,
  "addedById" TEXT NOT NULL,
  "verifiedById" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RequirementCitation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RequirementCitation_requirementId_idx" ON "RequirementCitation"("requirementId");

CREATE TABLE "RequirementRevision" (
  "id" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "changes" JSONB NOT NULL,
  "changeNote" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RequirementRevision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RequirementRevision_requirementId_version_key" ON "RequirementRevision"("requirementId", "version");

CREATE TABLE "RequirementApplicability" (
  "id" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'under_review',
  "reason" TEXT,
  "appliesTo" JSONB NOT NULL,
  "decidedById" TEXT NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewDue" TIMESTAMP(3),
  CONSTRAINT "RequirementApplicability_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RequirementApplicability_requirementId_key" ON "RequirementApplicability"("requirementId");

CREATE TABLE "RequirementFeatureMapping" (
  "id" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "featureCode" TEXT NOT NULL,
  "note" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RequirementFeatureMapping_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RequirementFeatureMapping_requirementId_featureCode_key" ON "RequirementFeatureMapping"("requirementId", "featureCode");
CREATE INDEX "RequirementFeatureMapping_featureCode_idx" ON "RequirementFeatureMapping"("featureCode");

CREATE TABLE "RequirementOwner" (
  "id" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'owner',
  "assignedById" TEXT NOT NULL,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  CONSTRAINT "RequirementOwner_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RequirementOwner_requirementId_endedAt_idx" ON "RequirementOwner"("requirementId", "endedAt");
CREATE INDEX "RequirementOwner_userId_endedAt_idx" ON "RequirementOwner"("userId", "endedAt");

CREATE TABLE "RequirementReview" (
  "id" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "notes" TEXT NOT NULL,
  "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "nextDue" TIMESTAMP(3) NOT NULL,
  "evidenceCount" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "RequirementReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RequirementReview_requirementId_reviewedAt_idx" ON "RequirementReview"("requirementId", "reviewedAt");

CREATE TABLE "RequirementSignOff" (
  "id" TEXT NOT NULL,
  "reviewId" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "signedById" TEXT NOT NULL,
  "signerRole" TEXT NOT NULL,
  "statement" TEXT NOT NULL,
  "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "RequirementSignOff_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RequirementSignOff_reviewId_key" ON "RequirementSignOff"("reviewId");

CREATE TABLE "RequirementReminder" (
  "id" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "daysBefore" INTEGER NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RequirementReminder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RequirementReminder_requirementId_daysBefore_dueAt_key" ON "RequirementReminder"("requirementId", "daysBefore", "dueAt");

CREATE TABLE "RequirementRetentionLink" (
  "id" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "recordClass" TEXT NOT NULL,
  "minDays" INTEGER,
  "maxDays" INTEGER,
  "note" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RequirementRetentionLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RequirementRetentionLink_requirementId_recordClass_key" ON "RequirementRetentionLink"("requirementId", "recordClass");

CREATE TABLE "ComplianceEvidenceSnapshot" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "requirementId" TEXT,
  "summary" JSONB NOT NULL,
  "findings" JSONB NOT NULL,
  "status" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL,
  "generatedById" TEXT NOT NULL,
  "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "attestedById" TEXT,
  "attestedAt" TIMESTAMP(3),
  CONSTRAINT "ComplianceEvidenceSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ComplianceEvidenceSnapshot_kind_generatedAt_idx" ON "ComplianceEvidenceSnapshot"("kind", "generatedAt");

CREATE TABLE "ComplianceTestRecord" (
  "id" TEXT NOT NULL,
  "family" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "area" TEXT NOT NULL,
  "standard" TEXT,
  "performedBy" TEXT NOT NULL,
  "performedAt" TIMESTAMP(3) NOT NULL,
  "findings" JSONB NOT NULL,
  "passed" BOOLEAN NOT NULL,
  "reportRef" TEXT NOT NULL,
  "retestDue" TIMESTAMP(3) NOT NULL,
  "requirementIds" JSONB NOT NULL,
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ComplianceTestRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ComplianceTestRecord_family_performedAt_idx" ON "ComplianceTestRecord"("family", "performedAt");

