CREATE TABLE "AttendanceEvidence" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "sessionDate" TIMESTAMP(3) NOT NULL,
  "refType" TEXT NOT NULL,
  "ref" TEXT NOT NULL,
  "description" TEXT,
  "correctionRequestId" TEXT,
  "excuseRequestId" TEXT,
  "disputeId" TEXT,
  "addedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceEvidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AttendanceEvidence_studentId_courseId_sessionDate_idx" ON "AttendanceEvidence"("studentId", "courseId", "sessionDate");
CREATE INDEX "AttendanceEvidence_disputeId_idx" ON "AttendanceEvidence"("disputeId");

CREATE TABLE "AttendanceDispute" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "sessionDate" TIMESTAMP(3) NOT NULL,
  "correctionRequestId" TEXT,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "raisedById" TEXT NOT NULL,
  "reviewerId" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "AttendanceDispute_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AttendanceDispute_courseId_status_idx" ON "AttendanceDispute"("courseId", "status");
CREATE INDEX "AttendanceDispute_studentId_status_idx" ON "AttendanceDispute"("studentId", "status");

CREATE TABLE "AttendanceReconciliationRun" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "fromDate" TIMESTAMP(3) NOT NULL,
  "toDate" TIMESTAMP(3) NOT NULL,
  "findings" JSONB NOT NULL,
  "mismatches" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceReconciliationRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AttendanceReconciliationRun_courseId_createdAt_idx" ON "AttendanceReconciliationRun"("courseId", "createdAt");

CREATE TABLE "CertificateApprovalStep" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "stepNo" INTEGER NOT NULL,
  "role" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "decidedById" TEXT,
  "note" TEXT,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CertificateApprovalStep_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CertificateApprovalStep_requestId_stepNo_key" ON "CertificateApprovalStep"("requestId", "stepNo");
CREATE INDEX "CertificateApprovalStep_requestId_status_idx" ON "CertificateApprovalStep"("requestId", "status");

CREATE TABLE "CertificateRevocation" (
  "id" TEXT NOT NULL,
  "certificateId" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "detail" TEXT NOT NULL,
  "revokedById" TEXT NOT NULL,
  "reinstatedAt" TIMESTAMP(3),
  "reinstatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CertificateRevocation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CertificateRevocation_certificateId_idx" ON "CertificateRevocation"("certificateId");

CREATE TABLE "CertificateCorrection" (
  "id" TEXT NOT NULL,
  "certificateId" TEXT NOT NULL,
  "field" TEXT NOT NULL,
  "oldValue" TEXT,
  "newValue" TEXT,
  "oldCode" TEXT,
  "newCode" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "correctedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CertificateCorrection_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CertificateCorrection_certificateId_idx" ON "CertificateCorrection"("certificateId");

CREATE TABLE "CertificateShareLink" (
  "id" TEXT NOT NULL,
  "certificateId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "maxViews" INTEGER NOT NULL DEFAULT 50,
  "viewCount" INTEGER NOT NULL DEFAULT 0,
  "revokedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CertificateShareLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CertificateShareLink_tokenHash_key" ON "CertificateShareLink"("tokenHash");
CREATE INDEX "CertificateShareLink_certificateId_idx" ON "CertificateShareLink"("certificateId");

CREATE TABLE "TemporaryLearningAccess" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "grantedById" TEXT NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TemporaryLearningAccess_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TemporaryLearningAccess_userId_courseId_idx" ON "TemporaryLearningAccess"("userId", "courseId");

CREATE TABLE "ExamPaperVersion" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "label" TEXT,
  "contentHash" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "createdById" TEXT NOT NULL,
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamPaperVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExamPaperVersion_assessmentId_version_key" ON "ExamPaperVersion"("assessmentId", "version");

CREATE TABLE "ExamInvigilatorAssignment" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'invigilator',
  "venue" TEXT,
  "status" TEXT NOT NULL DEFAULT 'assigned',
  "assignedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamInvigilatorAssignment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExamInvigilatorAssignment_assessmentId_userId_key" ON "ExamInvigilatorAssignment"("assessmentId", "userId");

CREATE TABLE "ExamIdentityCheck" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "result" TEXT NOT NULL,
  "note" TEXT,
  "checkedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamIdentityCheck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExamIdentityCheck_assessmentId_studentId_idx" ON "ExamIdentityCheck"("assessmentId", "studentId");

CREATE TABLE "ExamBlindCode" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "revealedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamBlindCode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExamBlindCode_assessmentId_studentId_key" ON "ExamBlindCode"("assessmentId", "studentId");
CREATE UNIQUE INDEX "ExamBlindCode_assessmentId_code_key" ON "ExamBlindCode"("assessmentId", "code");

CREATE TABLE "ExamReassessmentSlot" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "scheduledAt" TIMESTAMP(3) NOT NULL,
  "venue" TEXT,
  "reasonCode" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamReassessmentSlot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExamReassessmentSlot_assessmentId_studentId_idx" ON "ExamReassessmentSlot"("assessmentId", "studentId");

CREATE TABLE "ExamSupplementary" (
  "id" TEXT NOT NULL,
  "originalAssessmentId" TEXT NOT NULL,
  "supplementaryAssessmentId" TEXT,
  "studentId" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "markCapPercent" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "decidedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamSupplementary_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExamSupplementary_originalAssessmentId_studentId_idx" ON "ExamSupplementary"("originalAssessmentId", "studentId");

CREATE TABLE "ExamAbsence" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "evidence" TEXT,
  "status" TEXT NOT NULL DEFAULT 'recorded',
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamAbsence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExamAbsence_assessmentId_studentId_key" ON "ExamAbsence"("assessmentId", "studentId");

CREATE TABLE "ExamSecureDocument" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "cipher" TEXT NOT NULL,
  "iv" TEXT NOT NULL,
  "tag" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamSecureDocument_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExamSecureDocument_assessmentId_kind_idx" ON "ExamSecureDocument"("assessmentId", "kind");

CREATE TABLE "ExamArchive" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "summary" JSONB NOT NULL,
  "checksum" TEXT NOT NULL,
  "legalHoldUntil" TIMESTAMP(3),
  "archivedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamArchive_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExamArchive_assessmentId_key" ON "ExamArchive"("assessmentId");

CREATE TABLE "GradebookSnapshot" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "checksum" TEXT NOT NULL,
  "takenById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GradebookSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GradebookSnapshot_courseId_createdAt_idx" ON "GradebookSnapshot"("courseId", "createdAt");

CREATE TABLE "ExamScheduleSlot" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "venue" TEXT NOT NULL,
  "section" TEXT,
  "capacity" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "createdById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamScheduleSlot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExamScheduleSlot_assessmentId_key" ON "ExamScheduleSlot"("assessmentId");
CREATE INDEX "ExamScheduleSlot_venue_startsAt_idx" ON "ExamScheduleSlot"("venue", "startsAt");

CREATE TABLE "ExamScheduleChange" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "fromStartsAt" TIMESTAMP(3),
  "toStartsAt" TIMESTAMP(3) NOT NULL,
  "fromVenue" TEXT,
  "toVenue" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamScheduleChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExamScheduleChange_assessmentId_createdAt_idx" ON "ExamScheduleChange"("assessmentId", "createdAt");

CREATE TABLE "ExamRegistration" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'registered',
  "reason" TEXT,
  "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamRegistration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExamRegistration_assessmentId_studentId_key" ON "ExamRegistration"("assessmentId", "studentId");
CREATE INDEX "ExamRegistration_studentId_status_idx" ON "ExamRegistration"("studentId", "status");

CREATE TABLE "ExamCandidateSet" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "questionIds" JSONB NOT NULL,
  "assignedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamCandidateSet_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExamCandidateSet_assessmentId_studentUserId_key" ON "ExamCandidateSet"("assessmentId", "studentUserId");

CREATE TABLE "ExamMarkingAllocation" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "markerId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'first',
  "status" TEXT NOT NULL DEFAULT 'allocated',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamMarkingAllocation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExamMarkingAllocation_submissionId_role_key" ON "ExamMarkingAllocation"("submissionId", "role");
CREATE INDEX "ExamMarkingAllocation_assessmentId_markerId_idx" ON "ExamMarkingAllocation"("assessmentId", "markerId");

CREATE TABLE "ExamAutoSubmitRun" (
  "id" TEXT NOT NULL,
  "examined" INTEGER NOT NULL DEFAULT 0,
  "submitted" INTEGER NOT NULL DEFAULT 0,
  "details" JSONB NOT NULL,
  "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamAutoSubmitRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExamAutoSubmitRun_ranAt_idx" ON "ExamAutoSubmitRun"("ranAt");

CREATE TABLE "GradeSyncFailure" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "itemKind" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "errorMessage" TEXT NOT NULL,
  "errorClass" TEXT NOT NULL DEFAULT 'transient',
  "attempts" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'open',
  "nextRetryAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "GradeSyncFailure_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GradeSyncFailure_status_nextRetryAt_idx" ON "GradeSyncFailure"("status", "nextRetryAt");
CREATE INDEX "GradeSyncFailure_courseId_studentId_idx" ON "GradeSyncFailure"("courseId", "studentId");

CREATE TABLE "AssignmentObjective" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "text" TEXT NOT NULL,
  "outcomeCode" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentObjective_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssignmentObjective_assignmentId_position_key" ON "AssignmentObjective"("assignmentId", "position");

CREATE TABLE "AssignmentAttachment" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "ref" TEXT NOT NULL,
  "sizeBytes" INTEGER,
  "uploadedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentAttachment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AssignmentAttachment_assignmentId_idx" ON "AssignmentAttachment"("assignmentId");

CREATE TABLE "SubmissionMedia" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "mediaAssetId" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "durationSeconds" INTEGER NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "transcript" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubmissionMedia_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SubmissionMedia_submissionId_kind_idx" ON "SubmissionMedia"("submissionId", "kind");

CREATE TABLE "AssignmentLateRequest" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "evidenceNote" TEXT,
  "daysLate" INTEGER NOT NULL,
  "tier" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "grantedUntil" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "AssignmentLateRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssignmentLateRequest_assignmentId_studentUserId_key" ON "AssignmentLateRequest"("assignmentId", "studentUserId");
CREATE INDEX "AssignmentLateRequest_status_tier_idx" ON "AssignmentLateRequest"("status", "tier");

CREATE TABLE "AssignmentDraft" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "text" TEXT,
  "fileAssetIds" JSONB NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentDraft_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssignmentDraft_assignmentId_studentUserId_key" ON "AssignmentDraft"("assignmentId", "studentUserId");

CREATE TABLE "AssignmentWithdrawal" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentWithdrawal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AssignmentWithdrawal_assignmentId_studentUserId_idx" ON "AssignmentWithdrawal"("assignmentId", "studentUserId");

CREATE TABLE "AssignmentGroupAuthorization" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "memberUserId" TEXT NOT NULL,
  "submitterUserId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentGroupAuthorization_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssignmentGroupAuthorization_groupId_memberUserId_submitterUserId_key" ON "AssignmentGroupAuthorization"("groupId", "memberUserId", "submitterUserId");
CREATE INDEX "AssignmentGroupAuthorization_groupId_status_idx" ON "AssignmentGroupAuthorization"("groupId", "status");

CREATE TABLE "AssignmentMarkingMode" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "blind" BOOLEAN NOT NULL DEFAULT false,
  "anonymousMarkers" BOOLEAN NOT NULL DEFAULT false,
  "revealedAt" TIMESTAMP(3),
  "setById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentMarkingMode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssignmentMarkingMode_assignmentId_key" ON "AssignmentMarkingMode"("assignmentId");

CREATE TABLE "AssignmentBlindCode" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentBlindCode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssignmentBlindCode_assignmentId_studentUserId_key" ON "AssignmentBlindCode"("assignmentId", "studentUserId");
CREATE UNIQUE INDEX "AssignmentBlindCode_assignmentId_code_key" ON "AssignmentBlindCode"("assignmentId", "code");

CREATE TABLE "MarkingGuide" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "items" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarkingGuide_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarkingGuide_assignmentId_key" ON "MarkingGuide"("assignmentId");

CREATE TABLE "AssignmentInlineComment" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "startOffset" INTEGER NOT NULL,
  "endOffset" INTEGER NOT NULL,
  "quote" TEXT NOT NULL,
  "comment" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "resolved" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentInlineComment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AssignmentInlineComment_submissionId_idx" ON "AssignmentInlineComment"("submissionId");

CREATE TABLE "AssignmentMediaFeedback" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "mediaAssetId" TEXT NOT NULL,
  "durationSeconds" INTEGER NOT NULL,
  "note" TEXT,
  "authorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentMediaFeedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AssignmentMediaFeedback_submissionId_kind_idx" ON "AssignmentMediaFeedback"("submissionId", "kind");

CREATE TABLE "AssignmentMarkingAllocation" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "markerId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'first',
  "status" TEXT NOT NULL DEFAULT 'allocated',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentMarkingAllocation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssignmentMarkingAllocation_submissionId_role_key" ON "AssignmentMarkingAllocation"("submissionId", "role");
CREATE INDEX "AssignmentMarkingAllocation_assignmentId_markerId_idx" ON "AssignmentMarkingAllocation"("assignmentId", "markerId");

CREATE TABLE "AssignmentDoubleMark" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "markerNumber" INTEGER NOT NULL,
  "markerId" TEXT NOT NULL,
  "score" DOUBLE PRECISION NOT NULL,
  "feedback" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentDoubleMark_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssignmentDoubleMark_submissionId_markerNumber_key" ON "AssignmentDoubleMark"("submissionId", "markerNumber");

CREATE TABLE "AssignmentRetentionPolicy" (
  "id" TEXT NOT NULL,
  "courseId" TEXT,
  "assignmentId" TEXT,
  "retainMonths" INTEGER NOT NULL,
  "action" TEXT NOT NULL DEFAULT 'anonymise',
  "legalHold" BOOLEAN NOT NULL DEFAULT false,
  "setById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentRetentionPolicy_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AssignmentRetentionPolicy_courseId_idx" ON "AssignmentRetentionPolicy"("courseId");
CREATE INDEX "AssignmentRetentionPolicy_assignmentId_idx" ON "AssignmentRetentionPolicy"("assignmentId");

CREATE TABLE "AssignmentRetentionRun" (
  "id" TEXT NOT NULL,
  "policyId" TEXT NOT NULL,
  "affected" INTEGER NOT NULL DEFAULT 0,
  "dryRun" BOOLEAN NOT NULL DEFAULT false,
  "ranById" TEXT NOT NULL,
  "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentRetentionRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AssignmentRetentionRun_policyId_ranAt_idx" ON "AssignmentRetentionRun"("policyId", "ranAt");

CREATE TABLE "WorkplaceScenario" (
  "id" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "context" TEXT NOT NULL,
  "tasks" JSONB NOT NULL,
  "safetyNotes" TEXT,
  "workplaceType" TEXT NOT NULL DEFAULT 'simulated',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkplaceScenario_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WorkplaceScenario_competencyId_status_idx" ON "WorkplaceScenario"("competencyId", "status");

CREATE TABLE "WorkplaceScenarioRun" (
  "id" TEXT NOT NULL,
  "scenarioId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "assessorId" TEXT NOT NULL,
  "scheduledFor" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'booked',
  "observations" JSONB,
  "outcome" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkplaceScenarioRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WorkplaceScenarioRun_scenarioId_studentId_idx" ON "WorkplaceScenarioRun"("scenarioId", "studentId");
CREATE INDEX "WorkplaceScenarioRun_assessorId_status_idx" ON "WorkplaceScenarioRun"("assessorId", "status");

CREATE TABLE "EvidenceResubmission" (
  "id" TEXT NOT NULL,
  "evidenceId" TEXT NOT NULL,
  "attemptNo" INTEGER NOT NULL,
  "previousNote" TEXT,
  "description" TEXT NOT NULL,
  "fileAssetIds" JSONB NOT NULL,
  "resubmittedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvidenceResubmission_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EvidenceResubmission_evidenceId_idx" ON "EvidenceResubmission"("evidenceId");

CREATE TABLE "AssessorAuthorization" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "qualificationRef" TEXT NOT NULL,
  "awardingBody" TEXT NOT NULL,
  "validFrom" TIMESTAMP(3) NOT NULL,
  "validTo" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "verifiedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssessorAuthorization_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AssessorAuthorization_userId_competencyId_status_idx" ON "AssessorAuthorization"("userId", "competencyId", "status");

CREATE TABLE "EvidenceAuthenticityDeclaration" (
  "id" TEXT NOT NULL,
  "evidenceId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "statement" TEXT NOT NULL,
  "declaredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvidenceAuthenticityDeclaration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EvidenceAuthenticityDeclaration_evidenceId_key" ON "EvidenceAuthenticityDeclaration"("evidenceId");

CREATE TABLE "EvidenceAuthenticityReview" (
  "id" TEXT NOT NULL,
  "evidenceId" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "note" TEXT,
  "reviewerId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvidenceAuthenticityReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EvidenceAuthenticityReview_evidenceId_idx" ON "EvidenceAuthenticityReview"("evidenceId");

CREATE TABLE "EvidenceCurrencyReview" (
  "id" TEXT NOT NULL,
  "evidenceId" TEXT NOT NULL,
  "evidenceDate" TIMESTAMP(3) NOT NULL,
  "maxAgeMonths" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvidenceCurrencyReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EvidenceCurrencyReview_evidenceId_idx" ON "EvidenceCurrencyReview"("evidenceId");

CREATE TABLE "EvidenceValidityDecision" (
  "id" TEXT NOT NULL,
  "evidenceId" TEXT NOT NULL,
  "valid" BOOLEAN NOT NULL DEFAULT false,
  "authentic" BOOLEAN NOT NULL DEFAULT false,
  "sufficient" BOOLEAN NOT NULL DEFAULT false,
  "current" BOOLEAN NOT NULL DEFAULT false,
  "decision" TEXT NOT NULL,
  "note" TEXT,
  "decidedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvidenceValidityDecision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EvidenceValidityDecision_evidenceId_idx" ON "EvidenceValidityDecision"("evidenceId");

CREATE TABLE "CbaModerationSample" (
  "id" TEXT NOT NULL,
  "evidenceId" TEXT NOT NULL,
  "assessorId" TEXT NOT NULL,
  "moderatorId" TEXT,
  "outcome" TEXT,
  "note" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "CbaModerationSample_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CbaModerationSample_evidenceId_key" ON "CbaModerationSample"("evidenceId");
CREATE INDEX "CbaModerationSample_status_moderatorId_idx" ON "CbaModerationSample"("status", "moderatorId");

CREATE TABLE "CbaIndependentReview" (
  "id" TEXT NOT NULL,
  "evidenceId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CbaIndependentReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CbaIndependentReview_evidenceId_idx" ON "CbaIndependentReview"("evidenceId");

CREATE TABLE "PracticalSession" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "assessorId" TEXT NOT NULL,
  "venue" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "capacity" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PracticalSession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PracticalSession_assessmentId_startsAt_idx" ON "PracticalSession"("assessmentId", "startsAt");
CREATE INDEX "PracticalSession_assessorId_startsAt_idx" ON "PracticalSession"("assessorId", "startsAt");

CREATE TABLE "PracticalAttendance" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'booked',
  "checkedInAt" TIMESTAMP(3),
  "recordedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PracticalAttendance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PracticalAttendance_sessionId_studentId_key" ON "PracticalAttendance"("sessionId", "studentId");

CREATE TABLE "PracticalIncident" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "studentId" TEXT,
  "kind" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "actionTaken" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "reportedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  CONSTRAINT "PracticalIncident_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PracticalIncident_sessionId_status_idx" ON "PracticalIncident"("sessionId", "status");

CREATE TABLE "EvidenceRetentionPolicy" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "retainMonths" INTEGER NOT NULL,
  "setById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvidenceRetentionPolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EvidenceRetentionPolicy_programmeId_key" ON "EvidenceRetentionPolicy"("programmeId");

CREATE TABLE "EvidenceHold" (
  "id" TEXT NOT NULL,
  "evidenceId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "placedById" TEXT NOT NULL,
  "releasedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvidenceHold_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EvidenceHold_evidenceId_idx" ON "EvidenceHold"("evidenceId");

CREATE TABLE "EvidenceAuditExport" (
  "id" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "scope" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "approvedById" TEXT,
  "expiresAt" TIMESTAMP(3),
  "checksum" TEXT,
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvidenceAuditExport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EvidenceAuditExport_status_idx" ON "EvidenceAuditExport"("status");

CREATE TABLE "CompetencyElementProgress" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "elementId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'not_started',
  "evidenceId" TEXT,
  "assessedById" TEXT,
  "achievedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompetencyElementProgress_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CompetencyElementProgress_studentId_elementId_key" ON "CompetencyElementProgress"("studentId", "elementId");
CREATE INDEX "CompetencyElementProgress_studentId_competencyId_idx" ON "CompetencyElementProgress"("studentId", "competencyId");

CREATE TABLE "QuestionReviewAssignment" (
  "id" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "assignedById" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "note" TEXT,
  "dueAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "QuestionReviewAssignment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QuestionReviewAssignment_questionId_status_idx" ON "QuestionReviewAssignment"("questionId", "status");
CREATE INDEX "QuestionReviewAssignment_reviewerId_status_idx" ON "QuestionReviewAssignment"("reviewerId", "status");

CREATE TABLE "QuestionQualityReview" (
  "id" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "checklist" JSONB NOT NULL,
  "note" TEXT,
  "reviewerId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuestionQualityReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QuestionQualityReview_questionId_kind_idx" ON "QuestionQualityReview"("questionId", "kind");

CREATE TABLE "QuestionBankAccess" (
  "id" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "level" TEXT NOT NULL,
  "grantedById" TEXT NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuestionBankAccess_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QuestionBankAccess_unitId_userId_idx" ON "QuestionBankAccess"("unitId", "userId");

