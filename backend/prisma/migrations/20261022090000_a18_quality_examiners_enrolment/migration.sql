-- A18 — quality-review workflow (QA, CMP034), regulatory source/version and mapping (CMP035, REG008),
-- external-examiner appointments (IAM008, EXT007, EXT011) and enrolment approval (ENR005).
-- Additive only: new columns are nullable, new tables are empty.

ALTER TABLE "CorrectiveAction" ADD COLUMN "qualityReviewId" TEXT;
ALTER TABLE "CorrectiveAction" ADD COLUMN "closedAt" TIMESTAMP(3);
CREATE INDEX "CorrectiveAction_qualityReviewId_idx" ON "CorrectiveAction"("qualityReviewId");

ALTER TABLE "ComplianceRequirement" ADD COLUMN "sourceDocument" TEXT;
ALTER TABLE "ComplianceRequirement" ADD COLUMN "sourceVersion" TEXT;
ALTER TABLE "ComplianceRequirement" ADD COLUMN "effectiveFrom" TIMESTAMP(3);

ALTER TABLE "ExternalModerationReview" ADD COLUMN "examinerAssignmentId" TEXT;
ALTER TABLE "ExternalModerationReview" ADD COLUMN "outcomeAt" TIMESTAMP(3);
CREATE INDEX "ExternalModerationReview_assessmentId_idx" ON "ExternalModerationReview"("assessmentId");
CREATE INDEX "ExternalModerationReview_examinerId_idx" ON "ExternalModerationReview"("examinerId");

CREATE TABLE "QualityReview" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "subjectType" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "subjectLabel" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "scope" TEXT,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "requestedById" TEXT NOT NULL,
  "assigneeId" TEXT,
  "dueDate" TIMESTAMP(3),
  "decisionNote" TEXT,
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "nextReviewDue" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "QualityReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QualityReview_status_kind_idx" ON "QualityReview"("status", "kind");
CREATE INDEX "QualityReview_assigneeId_idx" ON "QualityReview"("assigneeId");
CREATE INDEX "QualityReview_subjectType_subjectId_idx" ON "QualityReview"("subjectType", "subjectId");

CREATE TABLE "QualityReviewEvent" (
  "id" TEXT NOT NULL,
  "reviewId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QualityReviewEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QualityReviewEvent_reviewId_createdAt_idx" ON "QualityReviewEvent"("reviewId", "createdAt");
ALTER TABLE "QualityReviewEvent" ADD CONSTRAINT "QualityReviewEvent_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "QualityReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "QualityReviewEvidence" (
  "id" TEXT NOT NULL,
  "reviewId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "description" TEXT,
  "addedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QualityReviewEvidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QualityReviewEvidence_reviewId_idx" ON "QualityReviewEvidence"("reviewId");
ALTER TABLE "QualityReviewEvidence" ADD CONSTRAINT "QualityReviewEvidence_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "QualityReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ComplianceMapping" (
  "id" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "targetLabel" TEXT NOT NULL,
  "note" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ComplianceMapping_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ComplianceMapping_requirementId_targetType_targetId_key" ON "ComplianceMapping"("requirementId", "targetType", "targetId");
CREATE INDEX "ComplianceMapping_targetType_targetId_idx" ON "ComplianceMapping"("targetType", "targetId");
ALTER TABLE "ComplianceMapping" ADD CONSTRAINT "ComplianceMapping_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "ComplianceRequirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ExaminerAssignment" (
  "id" TEXT NOT NULL,
  "examinerUserId" TEXT NOT NULL,
  "programmeId" TEXT,
  "courseId" TEXT,
  "validFrom" TIMESTAMP(3) NOT NULL,
  "validTo" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'invited',
  "conflictDeclaredAt" TIMESTAMP(3),
  "conflictOfInterest" BOOLEAN,
  "conflictNote" TEXT,
  "confidentialityAcceptedAt" TIMESTAMP(3),
  "assignedById" TEXT NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "revokedReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExaminerAssignment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExaminerAssignment_examinerUserId_status_idx" ON "ExaminerAssignment"("examinerUserId", "status");
CREATE INDEX "ExaminerAssignment_programmeId_idx" ON "ExaminerAssignment"("programmeId");
CREATE INDEX "ExaminerAssignment_courseId_idx" ON "ExaminerAssignment"("courseId");

CREATE TABLE "EnrolmentRequest" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "courseId" TEXT,
  "semester" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'self',
  "reason" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "enrollmentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EnrolmentRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EnrolmentRequest_status_createdAt_idx" ON "EnrolmentRequest"("status", "createdAt");
CREATE INDEX "EnrolmentRequest_studentId_unitId_idx" ON "EnrolmentRequest"("studentId", "unitId");
