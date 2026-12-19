CREATE TABLE "SearchQueryLog" (
  "id" TEXT NOT NULL,
  "term" TEXT NOT NULL,
  "resultCount" INTEGER NOT NULL DEFAULT 0,
  "role" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SearchQueryLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SearchQueryLog_createdAt_idx" ON "SearchQueryLog"("createdAt");
CREATE INDEX "SearchQueryLog_term_idx" ON "SearchQueryLog"("term");

CREATE TABLE "QualityEvidence" (
  "id" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "url" TEXT,
  "fileAssetId" TEXT,
  "note" TEXT,
  "addedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QualityEvidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QualityEvidence_targetType_targetId_idx" ON "QualityEvidence"("targetType", "targetId");

CREATE TABLE "WorkplaceAssignment" (
  "id" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "brief" TEXT NOT NULL,
  "workplaceContext" TEXT,
  "dueAt" TIMESTAMP(3),
  "checklistAssessmentId" TEXT,
  "simulationSessionRef" TEXT,
  "createdById" TEXT NOT NULL,
  "isOpen" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkplaceAssignment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WorkplaceAssignment_competencyId_idx" ON "WorkplaceAssignment"("competencyId");
CREATE TABLE "WorkplaceSubmission" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "attemptNo" INTEGER NOT NULL,
  "narrative" TEXT NOT NULL,
  "evidenceUrl" TEXT,
  "fileAssetIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "status" TEXT NOT NULL DEFAULT 'submitted',
  "late" BOOLEAN NOT NULL DEFAULT false,
  "feedback" TEXT,
  "signedOffById" TEXT,
  "signedOffAt" TIMESTAMP(3),
  "evidenceId" TEXT,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkplaceSubmission_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WorkplaceSubmission_assignmentId_studentId_attemptNo_key" ON "WorkplaceSubmission"("assignmentId", "studentId", "attemptNo");
CREATE INDEX "WorkplaceSubmission_assignmentId_status_idx" ON "WorkplaceSubmission"("assignmentId", "status");
CREATE INDEX "WorkplaceSubmission_studentId_idx" ON "WorkplaceSubmission"("studentId");

ALTER TABLE "WorkflowDefinition" ADD COLUMN "settings" JSONB;

CREATE TABLE "AnnouncementRead" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "announcementId" TEXT NOT NULL,
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnnouncementRead_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AnnouncementRead_userId_announcementId_key" ON "AnnouncementRead"("userId", "announcementId");
CREATE TABLE "DashboardPreference" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "hidden" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "density" TEXT NOT NULL DEFAULT 'comfortable',
  "textScale" TEXT NOT NULL DEFAULT 'normal',
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DashboardPreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DashboardPreference_userId_key" ON "DashboardPreference"("userId");

CREATE TABLE "SecurityEvent" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "ip" TEXT,
  "deviceId" TEXT,
  "deviceLabel" TEXT,
  "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "actorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SecurityEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SecurityEvent_userId_createdAt_idx" ON "SecurityEvent"("userId", "createdAt");
CREATE INDEX "SecurityEvent_createdAt_idx" ON "SecurityEvent"("createdAt");

CREATE TABLE "AccessGrant" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "scopeType" TEXT NOT NULL,
  "scopeId" TEXT NOT NULL,
  "permission" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "expiresAt" TIMESTAMP(3),
  "grantedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "lastReviewedAt" TIMESTAMP(3),
  "lastReviewedById" TEXT,
  "revokedAt" TIMESTAMP(3),
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessGrant_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AccessGrant_userId_status_idx" ON "AccessGrant"("userId", "status");
CREATE INDEX "AccessGrant_scopeType_scopeId_idx" ON "AccessGrant"("scopeType", "scopeId");
CREATE TABLE "AccessDenial" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "scopeType" TEXT NOT NULL,
  "scopeId" TEXT NOT NULL,
  "needed" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessDenial_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AccessDenial_createdAt_idx" ON "AccessDenial"("createdAt");
CREATE INDEX "AccessDenial_userId_createdAt_idx" ON "AccessDenial"("userId", "createdAt");

CREATE TABLE "CompetencyElement" ("id" TEXT NOT NULL, "competencyId" TEXT NOT NULL, "position" INTEGER NOT NULL, "text" TEXT NOT NULL, "createdById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "CompetencyElement_pkey" PRIMARY KEY ("id"));
CREATE INDEX "CompetencyElement_competencyId_position_idx" ON "CompetencyElement"("competencyId", "position");
CREATE TABLE "PerformanceCriterion" ("id" TEXT NOT NULL, "elementId" TEXT NOT NULL, "position" INTEGER NOT NULL, "kind" TEXT NOT NULL DEFAULT 'performance', "text" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "PerformanceCriterion_pkey" PRIMARY KEY ("id"));
CREATE INDEX "PerformanceCriterion_elementId_position_idx" ON "PerformanceCriterion"("elementId", "position");
CREATE TABLE "CriterionAssessmentLink" ("id" TEXT NOT NULL, "criterionId" TEXT NOT NULL, "assessmentId" TEXT NOT NULL, "linkedById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "CriterionAssessmentLink_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "CriterionAssessmentLink_criterionId_assessmentId_key" ON "CriterionAssessmentLink"("criterionId", "assessmentId");
CREATE INDEX "CriterionAssessmentLink_assessmentId_idx" ON "CriterionAssessmentLink"("assessmentId");
CREATE TABLE "CompetencyAssessor" ("id" TEXT NOT NULL, "competencyId" TEXT NOT NULL, "userId" TEXT NOT NULL, "assignedById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "CompetencyAssessor_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "CompetencyAssessor_competencyId_userId_key" ON "CompetencyAssessor"("competencyId", "userId");
CREATE TABLE "CompetencyStatusEvent" ("id" TEXT NOT NULL, "studentId" TEXT NOT NULL, "competencyId" TEXT NOT NULL, "fromLevel" TEXT, "toLevel" TEXT NOT NULL, "byUserId" TEXT, "reason" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "CompetencyStatusEvent_pkey" PRIMARY KEY ("id"));
CREATE INDEX "CompetencyStatusEvent_studentId_competencyId_createdAt_idx" ON "CompetencyStatusEvent"("studentId", "competencyId", "createdAt");

CREATE TABLE "TicketReferral" ("id" TEXT NOT NULL, "ticketId" TEXT NOT NULL, "type" TEXT NOT NULL, "toUserId" TEXT NOT NULL, "note" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'open', "outcomeNote" TEXT, "createdById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "decidedAt" TIMESTAMP(3), CONSTRAINT "TicketReferral_pkey" PRIMARY KEY ("id"));
CREATE INDEX "TicketReferral_ticketId_idx" ON "TicketReferral"("ticketId");
CREATE INDEX "TicketReferral_toUserId_status_idx" ON "TicketReferral"("toUserId", "status");
CREATE TABLE "SupportSlaTarget" ("priority" TEXT NOT NULL, "hours" INTEGER NOT NULL, "updatedById" TEXT NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "SupportSlaTarget_pkey" PRIMARY KEY ("priority"));
CREATE TABLE "SupportNotice" ("id" TEXT NOT NULL, "title" TEXT NOT NULL, "body" TEXT NOT NULL, "startsAt" TIMESTAMP(3) NOT NULL, "endsAt" TIMESTAMP(3) NOT NULL, "retractedAt" TIMESTAMP(3), "createdById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "SupportNotice_pkey" PRIMARY KEY ("id"));
CREATE INDEX "SupportNotice_startsAt_endsAt_idx" ON "SupportNotice"("startsAt", "endsAt");

CREATE TABLE "LiveSessionCohost" ("id" TEXT NOT NULL, "sessionId" TEXT NOT NULL, "userId" TEXT NOT NULL, "addedById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "LiveSessionCohost_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "LiveSessionCohost_sessionId_userId_key" ON "LiveSessionCohost"("sessionId", "userId");
CREATE TABLE "LiveHandRaise" ("id" TEXT NOT NULL, "sessionId" TEXT NOT NULL, "userId" TEXT NOT NULL, "raisedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "loweredAt" TIMESTAMP(3), "loweredById" TEXT, CONSTRAINT "LiveHandRaise_pkey" PRIMARY KEY ("id"));
CREATE INDEX "LiveHandRaise_sessionId_loweredAt_idx" ON "LiveHandRaise"("sessionId", "loweredAt");
CREATE TABLE "LiveSessionBar" ("id" TEXT NOT NULL, "sessionId" TEXT NOT NULL, "userId" TEXT NOT NULL, "reason" TEXT NOT NULL, "removedById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "LiveSessionBar_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "LiveSessionBar_sessionId_userId_key" ON "LiveSessionBar"("sessionId", "userId");
CREATE TABLE "LiveRecordingPolicy" ("sessionId" TEXT NOT NULL, "access" TEXT NOT NULL DEFAULT 'course', "publishedAt" TIMESTAMP(3), "unpublishedAt" TIMESTAMP(3), "expiresAt" TIMESTAMP(3), "publishedById" TEXT, CONSTRAINT "LiveRecordingPolicy_pkey" PRIMARY KEY ("sessionId"));
CREATE TABLE "LiveSessionChange" ("id" TEXT NOT NULL, "sessionId" TEXT NOT NULL, "fromAt" TIMESTAMP(3) NOT NULL, "toAt" TIMESTAMP(3) NOT NULL, "fromMinutes" INTEGER NOT NULL, "toMinutes" INTEGER NOT NULL, "reason" TEXT, "changedById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "LiveSessionChange_pkey" PRIMARY KEY ("id"));
CREATE INDEX "LiveSessionChange_sessionId_idx" ON "LiveSessionChange"("sessionId");
CREATE TABLE "LiveSessionLesson" ("id" TEXT NOT NULL, "sessionId" TEXT NOT NULL, "lessonId" TEXT NOT NULL, "linkedById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "LiveSessionLesson_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "LiveSessionLesson_sessionId_lessonId_key" ON "LiveSessionLesson"("sessionId", "lessonId");
CREATE INDEX "LiveSessionLesson_lessonId_idx" ON "LiveSessionLesson"("lessonId");

CREATE TABLE "AuditPackExport" ("id" TEXT NOT NULL, "requestedById" TEXT NOT NULL, "kinds" TEXT[], "fromDate" TIMESTAMP(3) NOT NULL, "toDate" TIMESTAMP(3) NOT NULL, "purpose" TEXT NOT NULL, "sha256" TEXT NOT NULL, "counts" JSONB NOT NULL, "content" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "AuditPackExport_pkey" PRIMARY KEY ("id"));
CREATE INDEX "AuditPackExport_requestedById_createdAt_idx" ON "AuditPackExport"("requestedById", "createdAt");

CREATE TABLE "AnalyticsAccessLog" ("id" TEXT NOT NULL, "userId" TEXT NOT NULL, "role" TEXT NOT NULL, "view" TEXT NOT NULL, "filters" JSONB NOT NULL, "groupsShown" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "AnalyticsAccessLog_pkey" PRIMARY KEY ("id"));
CREATE INDEX "AnalyticsAccessLog_createdAt_idx" ON "AnalyticsAccessLog"("createdAt");
CREATE INDEX "AnalyticsAccessLog_userId_createdAt_idx" ON "AnalyticsAccessLog"("userId", "createdAt");
