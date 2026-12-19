CREATE TABLE IF NOT EXISTS "EnrolmentStatusEvent" (
  "id" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "reason" TEXT,
  "actorId" TEXT,
  "source" TEXT NOT NULL DEFAULT 'manual',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EnrolmentStatusEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EnrolmentStatusEvent_enrollmentId_createdAt_idx" ON "EnrolmentStatusEvent"("enrollmentId", "createdAt");

CREATE TABLE IF NOT EXISTS "EnrolmentWindow" (
  "id" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "setById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EnrolmentWindow_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "EnrolmentWindow_enrollmentId_key" ON "EnrolmentWindow"("enrollmentId");

CREATE TABLE IF NOT EXISTS "EnrolmentAccessHold" (
  "id" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "staffNote" TEXT,
  "studentMessage" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "placedById" TEXT NOT NULL,
  "liftedById" TEXT,
  "liftNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "liftedAt" TIMESTAMP(3),
  CONSTRAINT "EnrolmentAccessHold_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EnrolmentAccessHold_enrollmentId_status_idx" ON "EnrolmentAccessHold"("enrollmentId", "status");

CREATE TABLE IF NOT EXISTS "EnrolmentAccessDecision" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "allowed" BOOLEAN NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EnrolmentAccessDecision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EnrolmentAccessDecision_courseId_createdAt_idx" ON "EnrolmentAccessDecision"("courseId", "createdAt");
CREATE INDEX IF NOT EXISTS "EnrolmentAccessDecision_userId_createdAt_idx" ON "EnrolmentAccessDecision"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "EnrolmentLateRequest" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "courseId" TEXT,
  "semester" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "EnrolmentLateRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EnrolmentLateRequest_status_createdAt_idx" ON "EnrolmentLateRequest"("status", "createdAt");

CREATE TABLE IF NOT EXISTS "EnrolmentException" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "raisedById" TEXT NOT NULL,
  "resolvedById" TEXT,
  "resolutionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "EnrolmentException_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EnrolmentException_status_createdAt_idx" ON "EnrolmentException"("status", "createdAt");

CREATE TABLE IF NOT EXISTS "EnrolmentAuditAccess" (
  "id" TEXT NOT NULL,
  "auditorUserId" TEXT NOT NULL,
  "studentId" TEXT,
  "courseId" TEXT,
  "purpose" TEXT NOT NULL,
  "grantedById" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EnrolmentAuditAccess_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EnrolmentAuditAccess_auditorUserId_expiresAt_idx" ON "EnrolmentAuditAccess"("auditorUserId", "expiresAt");

CREATE TABLE IF NOT EXISTS "EnrolmentAllocation" (
  "id" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "cohortCode" TEXT,
  "classGroup" TEXT,
  "allocatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EnrolmentAllocation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "EnrolmentAllocation_enrollmentId_key" ON "EnrolmentAllocation"("enrollmentId");

CREATE TABLE IF NOT EXISTS "EnrolmentSyncFailure" (
  "id" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "target" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "errorMessage" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'open',
  "alertedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "EnrolmentSyncFailure_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EnrolmentSyncFailure_status_createdAt_idx" ON "EnrolmentSyncFailure"("status", "createdAt");


-- A31 models that were in schema.prisma without a migration (found by check-migrations in A32)
CREATE TABLE IF NOT EXISTS "CompetencyElement" (
  "id" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "text" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompetencyElement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CompetencyElement_competencyId_position_idx" ON "CompetencyElement"("competencyId", "position");

CREATE TABLE IF NOT EXISTS "PerformanceCriterion" (
  "id" TEXT NOT NULL,
  "elementId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'performance',
  "text" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PerformanceCriterion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PerformanceCriterion_elementId_position_idx" ON "PerformanceCriterion"("elementId", "position");

CREATE TABLE IF NOT EXISTS "CriterionAssessmentLink" (
  "id" TEXT NOT NULL,
  "criterionId" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "linkedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CriterionAssessmentLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CriterionAssessmentLink_criterionId_assessmentId_key" ON "CriterionAssessmentLink"("criterionId", "assessmentId");
CREATE INDEX IF NOT EXISTS "CriterionAssessmentLink_assessmentId_idx" ON "CriterionAssessmentLink"("assessmentId");

CREATE TABLE IF NOT EXISTS "CompetencyAssessor" (
  "id" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "assignedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompetencyAssessor_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CompetencyAssessor_competencyId_userId_key" ON "CompetencyAssessor"("competencyId", "userId");

CREATE TABLE IF NOT EXISTS "CompetencyStatusEvent" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "fromLevel" TEXT,
  "toLevel" TEXT NOT NULL,
  "byUserId" TEXT,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompetencyStatusEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CompetencyStatusEvent_studentId_competencyId_createdAt_idx" ON "CompetencyStatusEvent"("studentId", "competencyId", "createdAt");

CREATE TABLE IF NOT EXISTS "TicketReferral" (
  "id" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "toUserId" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "outcomeNote" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "TicketReferral_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "TicketReferral_ticketId_idx" ON "TicketReferral"("ticketId");
CREATE INDEX IF NOT EXISTS "TicketReferral_toUserId_status_idx" ON "TicketReferral"("toUserId", "status");

CREATE TABLE IF NOT EXISTS "SupportSlaTarget" (
  "priority" TEXT NOT NULL,
  "hours" INTEGER NOT NULL,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SupportSlaTarget_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SupportNotice" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "retractedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportNotice_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SupportNotice_startsAt_endsAt_idx" ON "SupportNotice"("startsAt", "endsAt");

-- LiveSessionCohost is created by 20261028090000_a31_search_query_log; an earlier copy of it here merged columns of other tables and was removed.

CREATE TABLE IF NOT EXISTS "LiveSessionChange" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "fromAt" TIMESTAMP(3) NOT NULL,
  "toAt" TIMESTAMP(3) NOT NULL,
  "fromMinutes" INTEGER NOT NULL,
  "toMinutes" INTEGER NOT NULL,
  "reason" TEXT,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LiveSessionChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "LiveSessionChange_sessionId_idx" ON "LiveSessionChange"("sessionId");

CREATE TABLE IF NOT EXISTS "AnalyticsAccessLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "view" TEXT NOT NULL,
  "filters" JSONB NOT NULL,
  "groupsShown" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnalyticsAccessLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AnalyticsAccessLog_createdAt_idx" ON "AnalyticsAccessLog"("createdAt");
CREATE INDEX IF NOT EXISTS "AnalyticsAccessLog_userId_createdAt_idx" ON "AnalyticsAccessLog"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "ExamIncidentDetail" (
  "id" TEXT NOT NULL,
  "incidentId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'medium',
  "location" TEXT,
  "occurredAt" TIMESTAMP(3),
  "witnesses" TEXT,
  "sessionId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamIncidentDetail_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExamIncidentDetail_incidentId_key" ON "ExamIncidentDetail"("incidentId");

CREATE TABLE IF NOT EXISTS "ExamIncidentEntry" (
  "id" TEXT NOT NULL,
  "incidentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamIncidentEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ExamIncidentEntry_incidentId_createdAt_idx" ON "ExamIncidentEntry"("incidentId", "createdAt");

CREATE TABLE IF NOT EXISTS "ExamAccessLog" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "detail" TEXT,
  "allowed" BOOLEAN NOT NULL DEFAULT true,
  "ip" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamAccessLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ExamAccessLog_assessmentId_createdAt_idx" ON "ExamAccessLog"("assessmentId", "createdAt");
CREATE INDEX IF NOT EXISTS "ExamAccessLog_userId_createdAt_idx" ON "ExamAccessLog"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "ExamTimeRequest" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "minutes" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "ExamTimeRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ExamTimeRequest_assessmentId_status_idx" ON "ExamTimeRequest"("assessmentId", "status");

CREATE TABLE IF NOT EXISTS "ExamContentRestriction" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "level" TEXT NOT NULL DEFAULT 'staff_only',
  "releaseAt" TIMESTAMP(3),
  "setById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamContentRestriction_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExamContentRestriction_assessmentId_key" ON "ExamContentRestriction"("assessmentId");

CREATE TABLE IF NOT EXISTS "ExamResultHold" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "note" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "placedById" TEXT NOT NULL,
  "liftedById" TEXT,
  "liftNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "liftedAt" TIMESTAMP(3),
  CONSTRAINT "ExamResultHold_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ExamResultHold_assessmentId_status_idx" ON "ExamResultHold"("assessmentId", "status");
CREATE INDEX IF NOT EXISTS "ExamResultHold_studentUserId_status_idx" ON "ExamResultHold"("studentUserId", "status");

CREATE TABLE IF NOT EXISTS "ExamExportRequest" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "copies" INTEGER NOT NULL DEFAULT 1,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  "usedAt" TIMESTAMP(3),
  CONSTRAINT "ExamExportRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ExamExportRequest_assessmentId_status_idx" ON "ExamExportRequest"("assessmentId", "status");

CREATE TABLE IF NOT EXISTS "ExamBankGrant" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "permission" TEXT NOT NULL DEFAULT 'view',
  "grantedById" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamBankGrant_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ExamBankGrant_userId_unitId_idx" ON "ExamBankGrant"("userId", "unitId");

CREATE TABLE IF NOT EXISTS "ExamRetentionRun" (
  "id" TEXT NOT NULL,
  "ranById" TEXT NOT NULL,
  "dryRun" BOOLEAN NOT NULL DEFAULT true,
  "cutoff" TIMESTAMP(3) NOT NULL,
  "summary" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamRetentionRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AccessGrantRule" (
  "id" TEXT NOT NULL,
  "grantId" TEXT NOT NULL,
  "inherit" BOOLEAN NOT NULL DEFAULT true,
  "setById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessGrantRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AccessGrantRule_grantId_key" ON "AccessGrantRule"("grantId");

CREATE TABLE IF NOT EXISTS "AccessDenyRule" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "scopeType" TEXT NOT NULL,
  "scopeId" TEXT NOT NULL,
  "permission" TEXT NOT NULL DEFAULT '*',
  "reason" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessDenyRule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AccessDenyRule_userId_revokedAt_idx" ON "AccessDenyRule"("userId", "revokedAt");

CREATE TABLE IF NOT EXISTS "AccessDelegation" (
  "id" TEXT NOT NULL,
  "grantId" TEXT NOT NULL,
  "fromUserId" TEXT NOT NULL,
  "toUserId" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessDelegation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AccessDelegation_toUserId_status_idx" ON "AccessDelegation"("toUserId", "status");
CREATE INDEX IF NOT EXISTS "AccessDelegation_grantId_idx" ON "AccessDelegation"("grantId");

CREATE TABLE IF NOT EXISTS "AccessChangeRequest" (
  "id" TEXT NOT NULL,
  "grantId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "newPermission" TEXT,
  "newExpiresAt" TIMESTAMP(3),
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "AccessChangeRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AccessChangeRequest_status_createdAt_idx" ON "AccessChangeRequest"("status", "createdAt");

CREATE TABLE IF NOT EXISTS "AccessEmergency" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "scopeType" TEXT NOT NULL,
  "scopeId" TEXT NOT NULL,
  "permission" TEXT NOT NULL,
  "justification" TEXT NOT NULL,
  "authorizedById" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "closedAt" TIMESTAMP(3),
  "reviewedById" TEXT,
  "reviewNote" TEXT,
  "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "AccessEmergency_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AccessEmergency_userId_status_idx" ON "AccessEmergency"("userId", "status");
CREATE INDEX IF NOT EXISTS "AccessEmergency_status_expiresAt_idx" ON "AccessEmergency"("status", "expiresAt");

CREATE TABLE IF NOT EXISTS "GradeOverride" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "oldScore" DOUBLE PRECISION,
  "newScore" DOUBLE PRECISION NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "GradeOverride_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "GradeOverride_submissionId_status_idx" ON "GradeOverride"("submissionId", "status");

CREATE TABLE IF NOT EXISTS "GradeImportBatch" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "uploadedById" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'preview',
  "rowCount" INTEGER NOT NULL,
  "okCount" INTEGER NOT NULL,
  "errorCount" INTEGER NOT NULL,
  "rows" JSONB NOT NULL,
  "errors" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "committedAt" TIMESTAMP(3),
  CONSTRAINT "GradeImportBatch_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "GradeImportBatch_assessmentId_status_idx" ON "GradeImportBatch"("assessmentId", "status");

CREATE TABLE IF NOT EXISTS "BorderlineReview" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "originalScore" DOUBLE PRECISION NOT NULL,
  "decision" TEXT NOT NULL,
  "newScore" DOUBLE PRECISION,
  "reviewerId" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BorderlineReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BorderlineReview_submissionId_key" ON "BorderlineReview"("submissionId");
CREATE INDEX IF NOT EXISTS "BorderlineReview_assessmentId_idx" ON "BorderlineReview"("assessmentId");

CREATE TABLE IF NOT EXISTS "MissingAssessmentRecord" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "treatment" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "decidedById" TEXT NOT NULL,
  "sourceConsiderationId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MissingAssessmentRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "MissingAssessmentRecord_assessmentId_studentUserId_key" ON "MissingAssessmentRecord"("assessmentId", "studentUserId");

CREATE TABLE IF NOT EXISTS "SpecialConsideration" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "evidenceNote" TEXT NOT NULL,
  "outcome" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "SpecialConsideration_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SpecialConsideration_assessmentId_status_idx" ON "SpecialConsideration"("assessmentId", "status");

CREATE TABLE IF NOT EXISTS "GradeIntegrityLink" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "effect" TEXT NOT NULL DEFAULT 'hold',
  "capPercent" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'active',
  "linkedById" TEXT NOT NULL,
  "clearedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "clearedAt" TIMESTAMP(3),
  CONSTRAINT "GradeIntegrityLink_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "GradeIntegrityLink_submissionId_status_idx" ON "GradeIntegrityLink"("submissionId", "status");
CREATE INDEX IF NOT EXISTS "GradeIntegrityLink_caseId_idx" ON "GradeIntegrityLink"("caseId");

CREATE TABLE IF NOT EXISTS "ReassessmentResult" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "originalScore" DOUBLE PRECISION,
  "attemptScore" DOUBLE PRECISION NOT NULL,
  "finalScore" DOUBLE PRECISION NOT NULL,
  "capped" BOOLEAN NOT NULL DEFAULT false,
  "attemptNo" INTEGER NOT NULL DEFAULT 2,
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReassessmentResult_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ReassessmentResult_assessmentId_studentUserId_idx" ON "ReassessmentResult"("assessmentId", "studentUserId");

CREATE TABLE IF NOT EXISTS "GradeLockRecord" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "lockedById" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "releasedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "releasedAt" TIMESTAMP(3),
  CONSTRAINT "GradeLockRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "GradeLockRecord_assessmentId_status_idx" ON "GradeLockRecord"("assessmentId", "status");

CREATE TABLE IF NOT EXISTS "GradeReopening" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "reopenedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GradeReopening_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "GradeReopening_assessmentId_status_idx" ON "GradeReopening"("assessmentId", "status");

CREATE TABLE IF NOT EXISTS "AttendanceCorrectionRequest" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "sessionDate" TIMESTAMP(3) NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "AttendanceCorrectionRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AttendanceCorrectionRequest_courseId_status_idx" ON "AttendanceCorrectionRequest"("courseId", "status");
CREATE INDEX IF NOT EXISTS "AttendanceCorrectionRequest_studentId_status_idx" ON "AttendanceCorrectionRequest"("studentId", "status");

CREATE TABLE IF NOT EXISTS "AttendanceImportBatch" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "sessionDate" TIMESTAMP(3) NOT NULL,
  "uploadedById" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'preview',
  "rowCount" INTEGER NOT NULL,
  "okCount" INTEGER NOT NULL,
  "errorCount" INTEGER NOT NULL,
  "rows" JSONB NOT NULL,
  "errors" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "committedAt" TIMESTAMP(3),
  CONSTRAINT "AttendanceImportBatch_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AttendanceImportBatch_courseId_status_idx" ON "AttendanceImportBatch"("courseId", "status");

CREATE TABLE IF NOT EXISTS "AbsenceExcuse" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "fromDate" TIMESTAMP(3) NOT NULL,
  "toDate" TIMESTAMP(3) NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "evidenceNote" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "AbsenceExcuse_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AbsenceExcuse_courseId_status_idx" ON "AbsenceExcuse"("courseId", "status");
CREATE INDEX IF NOT EXISTS "AbsenceExcuse_studentId_status_idx" ON "AbsenceExcuse"("studentId", "status");

CREATE TABLE IF NOT EXISTS "AttendanceChangeLog" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "sessionDate" TIMESTAMP(3) NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "changedById" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'manual',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceChangeLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AttendanceChangeLog_courseId_sessionDate_idx" ON "AttendanceChangeLog"("courseId", "sessionDate");
CREATE INDEX IF NOT EXISTS "AttendanceChangeLog_studentId_courseId_idx" ON "AttendanceChangeLog"("studentId", "courseId");

CREATE TABLE IF NOT EXISTS "AttendanceWarning" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "level" TEXT NOT NULL,
  "percent" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceWarning_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AttendanceWarning_studentId_courseId_createdAt_idx" ON "AttendanceWarning"("studentId", "courseId", "createdAt");

CREATE TABLE IF NOT EXISTS "AttendanceViewLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "studentId" TEXT,
  "kind" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceViewLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AttendanceViewLog_courseId_createdAt_idx" ON "AttendanceViewLog"("courseId", "createdAt");
CREATE INDEX IF NOT EXISTS "AttendanceViewLog_userId_createdAt_idx" ON "AttendanceViewLog"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "AttendanceSessionTag" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "sessionDate" TIMESTAMP(3) NOT NULL,
  "kind" TEXT NOT NULL,
  "assessmentId" TEXT,
  "title" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceSessionTag_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AttendanceSessionTag_courseId_sessionDate_kind_key" ON "AttendanceSessionTag"("courseId", "sessionDate", "kind");

CREATE TABLE IF NOT EXISTS "ParticipationEvent" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "points" INTEGER NOT NULL DEFAULT 1,
  "note" TEXT,
  "recordedById" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ParticipationEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ParticipationEvent_studentId_courseId_idx" ON "ParticipationEvent"("studentId", "courseId");
CREATE INDEX IF NOT EXISTS "ParticipationEvent_courseId_occurredAt_idx" ON "ParticipationEvent"("courseId", "occurredAt");

CREATE TABLE IF NOT EXISTS "CertificateTemplate" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'course',
  "bodyText" TEXT NOT NULL,
  "footerText" TEXT,
  "signatoryName" TEXT,
  "signatoryTitle" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CertificateTemplate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CertificateTemplate_kind_status_idx" ON "CertificateTemplate"("kind", "status");

CREATE TABLE IF NOT EXISTS "CertificateRule" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "requireCompletion" BOOLEAN NOT NULL DEFAULT false,
  "minGradePercent" INTEGER,
  "minAttendancePercent" INTEGER,
  "blockOnHold" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CertificateRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CertificateRule_courseId_key" ON "CertificateRule"("courseId");

CREATE TABLE IF NOT EXISTS "CertificateEvent" (
  "id" TEXT NOT NULL,
  "certificateId" TEXT,
  "courseId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "actorId" TEXT,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CertificateEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CertificateEvent_certificateId_createdAt_idx" ON "CertificateEvent"("certificateId", "createdAt");
CREATE INDEX IF NOT EXISTS "CertificateEvent_courseId_createdAt_idx" ON "CertificateEvent"("courseId", "createdAt");

CREATE TABLE IF NOT EXISTS "CertificateIssueRequest" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "grade" TEXT,
  "requestedById" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "certificateId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "CertificateIssueRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CertificateIssueRequest_status_createdAt_idx" ON "CertificateIssueRequest"("status", "createdAt");

CREATE TABLE IF NOT EXISTS "BadgeCriteria" (
  "id" TEXT NOT NULL,
  "badgeId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "threshold" INTEGER,
  "courseId" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BadgeCriteria_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BadgeCriteria_badgeId_key" ON "BadgeCriteria"("badgeId");

CREATE TABLE IF NOT EXISTS "BadgeEvidence" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "badgeId" TEXT NOT NULL,
  "evidenceType" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "note" TEXT,
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BadgeEvidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BadgeEvidence_studentId_badgeId_idx" ON "BadgeEvidence"("studentId", "badgeId");

