CREATE TABLE "Survey" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "targetType" TEXT,
  "targetId" TEXT,
  "courseId" TEXT,
  "anonymous" BOOLEAN NOT NULL DEFAULT false,
  "isTemplate" BOOLEAN NOT NULL DEFAULT false,
  "templateOfId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "opensAt" TIMESTAMP(3),
  "closesAt" TIMESTAMP(3),
  "audience" JSONB,
  "minResponses" INTEGER NOT NULL DEFAULT 5,
  "confidentiality" TEXT NOT NULL DEFAULT 'aggregate_only',
  "language" TEXT NOT NULL DEFAULT 'en',
  "reminderEveryDays" INTEGER NOT NULL DEFAULT 0,
  "lastReminderAt" TIMESTAMP(3),
  "closedNotifiedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Survey_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Survey_kind_targetType_targetId_idx" ON "Survey"("kind", "targetType", "targetId");
CREATE INDEX "Survey_status_opensAt_idx" ON "Survey"("status", "opensAt");
CREATE INDEX "Survey_courseId_idx" ON "Survey"("courseId");

CREATE TABLE "SurveyQuestion" (
  "id" TEXT NOT NULL,
  "surveyId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "type" TEXT NOT NULL,
  "prompt" TEXT NOT NULL,
  "options" JSONB,
  "required" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "SurveyQuestion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SurveyQuestion_surveyId_position_idx" ON "SurveyQuestion"("surveyId", "position");

CREATE TABLE "SurveyResponse" (
  "id" TEXT NOT NULL,
  "surveyId" TEXT NOT NULL,
  "respondentKey" TEXT NOT NULL,
  "userId" TEXT,
  "targetKey" TEXT,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SurveyResponse_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SurveyResponse_surveyId_respondentKey_key" ON "SurveyResponse"("surveyId", "respondentKey");
CREATE INDEX "SurveyResponse_surveyId_submittedAt_idx" ON "SurveyResponse"("surveyId", "submittedAt");

CREATE TABLE "SurveyAnswer" (
  "id" TEXT NOT NULL,
  "responseId" TEXT NOT NULL,
  "surveyId" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "valueNum" DOUBLE PRECISION,
  "valueText" TEXT,
  "valueJson" JSONB,
  "hidden" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "SurveyAnswer_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SurveyAnswer_surveyId_questionId_idx" ON "SurveyAnswer"("surveyId", "questionId");
CREATE INDEX "SurveyAnswer_responseId_idx" ON "SurveyAnswer"("responseId");

CREATE TABLE "FeedbackModeration" (
  "id" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reason" TEXT,
  "moderatorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeedbackModeration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FeedbackModeration_sourceType_sourceId_key" ON "FeedbackModeration"("sourceType", "sourceId");

CREATE TABLE "FeedbackActionLink" (
  "id" TEXT NOT NULL,
  "actionId" TEXT NOT NULL,
  "surveyId" TEXT,
  "questionId" TEXT,
  "finding" TEXT NOT NULL,
  "ownerUserId" TEXT,
  "overdueNotifiedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeedbackActionLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FeedbackActionLink_actionId_key" ON "FeedbackActionLink"("actionId");
CREATE INDEX "FeedbackActionLink_surveyId_idx" ON "FeedbackActionLink"("surveyId");

CREATE TABLE "ResourceFlag" (
  "id" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "reporterKey" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "detail" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "qaReviewId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "ResourceFlag_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ResourceFlag_resourceType_resourceId_reporterKey_key" ON "ResourceFlag"("resourceType", "resourceId", "reporterKey");
CREATE INDEX "ResourceFlag_status_createdAt_idx" ON "ResourceFlag"("status", "createdAt");

CREATE TABLE "ContentReviewAlert" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "reviewDueDate" TIMESTAMP(3) NOT NULL,
  "alertedUserId" TEXT,
  "alertedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContentReviewAlert_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContentReviewAlert_lessonId_reviewDueDate_key" ON "ContentReviewAlert"("lessonId", "reviewDueDate");

CREATE TABLE "ReflectionFinding" (
  "id" TEXT NOT NULL,
  "reflectionId" TEXT NOT NULL,
  "surveyId" TEXT NOT NULL,
  "questionId" TEXT,
  "finding" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReflectionFinding_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReflectionFinding_reflectionId_surveyId_key" ON "ReflectionFinding"("reflectionId", "surveyId");
CREATE INDEX "ReflectionFinding_surveyId_idx" ON "ReflectionFinding"("surveyId");

CREATE TABLE "NotificationDelivery" (
  "id" TEXT NOT NULL,
  "notificationId" TEXT,
  "userId" TEXT,
  "channel" TEXT NOT NULL,
  "address" TEXT,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "category" TEXT,
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "status" TEXT NOT NULL DEFAULT 'queued',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "nextAttemptAt" TIMESTAMP(3),
  "dedupeKey" TEXT,
  "scheduledFor" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "escalatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "NotificationDelivery_status_nextAttemptAt_idx" ON "NotificationDelivery"("status", "nextAttemptAt");
CREATE INDEX "NotificationDelivery_userId_createdAt_idx" ON "NotificationDelivery"("userId", "createdAt");
CREATE INDEX "NotificationDelivery_dedupeKey_createdAt_idx" ON "NotificationDelivery"("dedupeKey", "createdAt");
CREATE INDEX "NotificationDelivery_priority_status_idx" ON "NotificationDelivery"("priority", "status");

CREATE TABLE "NotificationTemplate" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "language" TEXT NOT NULL DEFAULT 'en',
  "channel" TEXT NOT NULL DEFAULT 'in_app',
  "subject" TEXT,
  "body" TEXT NOT NULL,
  "placeholders" JSONB NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NotificationTemplate_key_language_channel_key" ON "NotificationTemplate"("key", "language", "channel");

CREATE TABLE "ConsentRecord" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "granted" BOOLEAN NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'self',
  "recordedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ConsentRecord_userId_channel_category_createdAt_idx" ON "ConsentRecord"("userId", "channel", "category", "createdAt");

CREATE TABLE "NotificationSuppression" (
  "id" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "liftedAt" TIMESTAMP(3),
  CONSTRAINT "NotificationSuppression_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NotificationSuppression_channel_address_key" ON "NotificationSuppression"("channel", "address");

CREATE TABLE "UserQuietHours" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "startHour" INTEGER NOT NULL DEFAULT 22,
  "endHour" INTEGER NOT NULL DEFAULT 6,
  "utcOffsetMinutes" INTEGER NOT NULL DEFAULT 180,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserQuietHours_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserQuietHours_userId_key" ON "UserQuietHours"("userId");

CREATE TABLE "BulkSend" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "audience" JSONB NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "channels" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending_approval',
  "recipientCount" INTEGER NOT NULL DEFAULT 0,
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "decisionNote" TEXT,
  "decidedAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BulkSend_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BulkSend_status_createdAt_idx" ON "BulkSend"("status", "createdAt");

CREATE TABLE "ScheduledNotification" (
  "id" TEXT NOT NULL,
  "audience" JSONB NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "channels" JSONB NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "category" TEXT,
  "runAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "createdById" TEXT NOT NULL,
  "recipientCount" INTEGER NOT NULL DEFAULT 0,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ScheduledNotification_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ScheduledNotification_status_runAt_idx" ON "ScheduledNotification"("status", "runAt");

CREATE TABLE "NotificationEscalation" (
  "id" TEXT NOT NULL,
  "notificationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "escalatedToId" TEXT NOT NULL,
  "escalatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationEscalation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NotificationEscalation_notificationId_key" ON "NotificationEscalation"("notificationId");

CREATE TABLE "ExaminerAppointmentMeta" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "idReference" TEXT,
  "verifiedById" TEXT,
  "verifiedBySecondId" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "expiryWarnedAt" TIMESTAMP(3),
  "expiredAt" TIMESTAMP(3),
  "extendedCount" INTEGER NOT NULL DEFAULT 0,
  "lastAckVersion" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExaminerAppointmentMeta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExaminerAppointmentMeta_assignmentId_key" ON "ExaminerAppointmentMeta"("assignmentId");

CREATE TABLE "ExaminerCourseConflict" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "examinerUserId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExaminerCourseConflict_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExaminerCourseConflict_assignmentId_courseId_key" ON "ExaminerCourseConflict"("assignmentId", "courseId");
CREATE INDEX "ExaminerCourseConflict_examinerUserId_idx" ON "ExaminerCourseConflict"("examinerUserId");

CREATE TABLE "ExaminerAccessLog" (
  "id" TEXT NOT NULL,
  "examinerUserId" TEXT NOT NULL,
  "assignmentId" TEXT,
  "courseId" TEXT,
  "scope" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "detail" JSONB,
  "allowed" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExaminerAccessLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExaminerAccessLog_examinerUserId_createdAt_idx" ON "ExaminerAccessLog"("examinerUserId", "createdAt");
CREATE INDEX "ExaminerAccessLog_courseId_createdAt_idx" ON "ExaminerAccessLog"("courseId", "createdAt");
CREATE INDEX "ExaminerAccessLog_scope_createdAt_idx" ON "ExaminerAccessLog"("scope", "createdAt");

CREATE TABLE "PushSubscription" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "authKey" TEXT NOT NULL,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");
CREATE INDEX "PushSubscription_userId_revokedAt_idx" ON "PushSubscription"("userId", "revokedAt");

CREATE TABLE "ExaminerDiscrepancy" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "examinerUserId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "detail" TEXT NOT NULL,
  "candidateCode" TEXT,
  "questionId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "responseNote" TEXT,
  "respondedById" TEXT,
  "respondedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExaminerDiscrepancy_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExaminerDiscrepancy_assessmentId_status_idx" ON "ExaminerDiscrepancy"("assessmentId", "status");
CREATE INDEX "ExaminerDiscrepancy_examinerUserId_createdAt_idx" ON "ExaminerDiscrepancy"("examinerUserId", "createdAt");

CREATE TABLE "ExaminerReport" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "examinerUserId" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "recommendation" TEXT NOT NULL,
  "metrics" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "submittedAt" TIMESTAMP(3),
  "acknowledgedById" TEXT,
  "acknowledgedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExaminerReport_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExaminerReport_assignmentId_key" ON "ExaminerReport"("assignmentId");
CREATE INDEX "ExaminerReport_examinerUserId_status_idx" ON "ExaminerReport"("examinerUserId", "status");

CREATE TABLE "ExaminerEvidenceReview" (
  "id" TEXT NOT NULL,
  "evidenceId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "examinerUserId" TEXT NOT NULL,
  "verdict" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExaminerEvidenceReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExaminerEvidenceReview_evidenceId_examinerUserId_key" ON "ExaminerEvidenceReview"("evidenceId", "examinerUserId");
CREATE INDEX "ExaminerEvidenceReview_assignmentId_idx" ON "ExaminerEvidenceReview"("assignmentId");

CREATE TABLE "ExaminerSample" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "examinerUserId" TEXT NOT NULL,
  "seed" TEXT NOT NULL,
  "submissionIds" JSONB NOT NULL,
  "cohortSize" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExaminerSample_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExaminerSample_assessmentId_examinerUserId_key" ON "ExaminerSample"("assessmentId", "examinerUserId");

CREATE TABLE "ExportJob" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "params" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "requestedById" TEXT NOT NULL,
  "requestedByRole" TEXT NOT NULL,
  "format" TEXT NOT NULL DEFAULT 'csv',
  "content" TEXT,
  "rowCount" INTEGER,
  "sha256" TEXT,
  "error" TEXT,
  "tokenHash" TEXT,
  "maxDownloads" INTEGER NOT NULL DEFAULT 3,
  "downloads" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "purgedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExportJob_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExportJob_requestedById_createdAt_idx" ON "ExportJob"("requestedById", "createdAt");
CREATE INDEX "ExportJob_status_expiresAt_idx" ON "ExportJob"("status", "expiresAt");

CREATE TABLE "ExportDownload" (
  "id" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "ip" TEXT,
  "allowed" BOOLEAN NOT NULL DEFAULT true,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExportDownload_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExportDownload_jobId_createdAt_idx" ON "ExportDownload"("jobId", "createdAt");

CREATE TABLE "AuditSeal" (
  "id" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "fromAt" TIMESTAMP(3) NOT NULL,
  "toAt" TIMESTAMP(3) NOT NULL,
  "count" INTEGER NOT NULL,
  "firstId" TEXT NOT NULL,
  "lastId" TEXT NOT NULL,
  "prevHash" TEXT NOT NULL,
  "hash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditSeal_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AuditSeal_seq_key" ON "AuditSeal"("seq");
CREATE INDEX "AuditSeal_toAt_idx" ON "AuditSeal"("toAt");

CREATE TABLE "SecurityIncident" (
  "id" TEXT NOT NULL,
  "ref" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'reported',
  "reportedById" TEXT NOT NULL,
  "assigneeId" TEXT,
  "detectedAt" TIMESTAMP(3) NOT NULL,
  "affectsPersonalData" BOOLEAN NOT NULL DEFAULT false,
  "notifyRegulatorBy" TIMESTAMP(3),
  "regulatorNotifiedAt" TIMESTAMP(3),
  "triagedAt" TIMESTAMP(3),
  "containedAt" TIMESTAMP(3),
  "recoveredAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "rootCause" TEXT,
  "lessons" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SecurityIncident_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SecurityIncident_ref_key" ON "SecurityIncident"("ref");
CREATE INDEX "SecurityIncident_status_severity_idx" ON "SecurityIncident"("status", "severity");
CREATE INDEX "SecurityIncident_reportedById_idx" ON "SecurityIncident"("reportedById");

CREATE TABLE "SecurityIncidentEvent" (
  "id" TEXT NOT NULL,
  "incidentId" TEXT NOT NULL,
  "actorId" TEXT,
  "kind" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SecurityIncidentEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SecurityIncidentEvent_incidentId_createdAt_idx" ON "SecurityIncidentEvent"("incidentId", "createdAt");

CREATE TABLE "VulnerabilityRecord" (
  "id" TEXT NOT NULL,
  "ref" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'manual',
  "component" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "cvss" DOUBLE PRECISION,
  "status" TEXT NOT NULL DEFAULT 'open',
  "description" TEXT,
  "ownerId" TEXT,
  "reportedById" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "fixedAt" TIMESTAMP(3),
  "fixNote" TEXT,
  "acceptedById" TEXT,
  "acceptedReason" TEXT,
  "acceptedUntil" TIMESTAMP(3),
  "overdueAlertedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VulnerabilityRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VulnerabilityRecord_ref_key" ON "VulnerabilityRecord"("ref");
CREATE INDEX "VulnerabilityRecord_status_severity_idx" ON "VulnerabilityRecord"("status", "severity");
CREATE INDEX "VulnerabilityRecord_dueAt_idx" ON "VulnerabilityRecord"("dueAt");

CREATE TABLE "ResilienceTest" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "scheduledFor" TIMESTAMP(3) NOT NULL,
  "performedAt" TIMESTAMP(3),
  "performedById" TEXT,
  "targetMinutes" INTEGER NOT NULL,
  "actualMinutes" INTEGER,
  "dataLossMinutesTarget" INTEGER,
  "dataLossMinutesActual" INTEGER,
  "checksumVerified" BOOLEAN,
  "result" TEXT,
  "findings" TEXT,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "nextDueAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ResilienceTest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ResilienceTest_kind_status_idx" ON "ResilienceTest"("kind", "status");
CREATE INDEX "ResilienceTest_kind_scheduledFor_idx" ON "ResilienceTest"("kind", "scheduledFor");

