-- B2 workflow engine: columns added to the existing Workflow* tables (all nullable or defaulted, so existing rows stay valid).
ALTER TABLE "WorkflowDefinition" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "WorkflowDefinition" ADD COLUMN "versionGroupId" TEXT;
ALTER TABLE "WorkflowDefinition" ADD COLUMN "supersededAt" TIMESTAMP(3);
ALTER TABLE "WorkflowDefinition" ADD COLUMN "changeNote" TEXT;
ALTER TABLE "WorkflowDefinition" ADD COLUMN "valueUnit" TEXT;

ALTER TABLE "WorkflowStage" ADD COLUMN "minAmount" DECIMAL(14,2);
ALTER TABLE "WorkflowStage" ADD COLUMN "maxAmount" DECIMAL(14,2);
ALTER TABLE "WorkflowStage" ADD COLUMN "requiredEvidence" JSONB;
ALTER TABLE "WorkflowStage" ADD COLUMN "dueInHours" INTEGER;
ALTER TABLE "WorkflowStage" ADD COLUMN "escalateAfterHours" INTEGER;
ALTER TABLE "WorkflowStage" ADD COLUMN "escalateToRole" "Role";
ALTER TABLE "WorkflowStage" ADD COLUMN "allowResubmit" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "WorkflowStage" ADD COLUMN "requireDistinctActor" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "WorkflowInstance" ADD COLUMN "amount" DECIMAL(14,2);
ALTER TABLE "WorkflowInstance" ADD COLUMN "stageEnteredAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "dueAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "overdueAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "escalatedAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "escalationLevel" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WorkflowInstance" ADD COLUMN "resubmitCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WorkflowInstance" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "cancelledById" TEXT;
ALTER TABLE "WorkflowInstance" ADD COLUMN "cancelReason" TEXT;
ALTER TABLE "WorkflowInstance" ADD COLUMN "reversedAt" TIMESTAMP(3);
ALTER TABLE "WorkflowInstance" ADD COLUMN "reversedById" TEXT;
ALTER TABLE "WorkflowInstance" ADD COLUMN "reverseReason" TEXT;

ALTER TABLE "WorkflowStageAction" ADD COLUMN "seq" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WorkflowStageAction" ADD COLUMN "hash" TEXT;
ALTER TABLE "WorkflowStageAction" ADD COLUMN "prevHash" TEXT;
ALTER TABLE "WorkflowStageAction" ADD COLUMN "onBehalfOfId" TEXT;

-- WFL-010: decision history is append-only. Rows can be inserted but never changed or removed.
CREATE OR REPLACE FUNCTION wf_stage_action_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'WorkflowStageAction rows are append-only (%).', TG_OP USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "WorkflowStageAction_append_only" BEFORE UPDATE OR DELETE ON "WorkflowStageAction"
  FOR EACH ROW EXECUTE FUNCTION wf_stage_action_immutable();
-- B2 workflow engine tables
CREATE TABLE "WfStageApprover" (
  "id" TEXT NOT NULL,
  "stageId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "addedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WfStageApprover_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WfStageApprover_stageId_userId_key" ON "WfStageApprover"("stageId", "userId");
CREATE INDEX "WfStageApprover_userId_idx" ON "WfStageApprover"("userId");

CREATE TABLE "WfDelegation" (
  "id" TEXT NOT NULL,
  "fromUserId" TEXT NOT NULL,
  "toUserId" TEXT NOT NULL,
  "definitionId" TEXT,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "revokedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WfDelegation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WfDelegation_fromUserId_idx" ON "WfDelegation"("fromUserId");
CREATE INDEX "WfDelegation_toUserId_endsAt_idx" ON "WfDelegation"("toUserId", "endsAt");

CREATE TABLE "WfEvidence" (
  "id" TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "stageOrder" INTEGER NOT NULL,
  "label" TEXT NOT NULL,
  "fileName" TEXT,
  "assetId" TEXT,
  "url" TEXT,
  "note" TEXT,
  "addedById" TEXT NOT NULL,
  "supersededAt" TIMESTAMP(3),
  "supersededById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WfEvidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WfEvidence_instanceId_stageOrder_idx" ON "WfEvidence"("instanceId", "stageOrder");

CREATE TABLE "WfEscalation" (
  "id" TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "stageOrder" INTEGER NOT NULL,
  "level" INTEGER NOT NULL,
  "fromRole" TEXT,
  "toRole" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "notified" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WfEscalation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WfEscalation_instanceId_stageOrder_level_key" ON "WfEscalation"("instanceId", "stageOrder", "level");
CREATE INDEX "WfEscalation_instanceId_idx" ON "WfEscalation"("instanceId");

CREATE TABLE "WfCompensation" (
  "id" TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "detail" JSONB,
  "requestedById" TEXT NOT NULL,
  "appliedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WfCompensation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WfCompensation_instanceId_idx" ON "WfCompensation"("instanceId");

CREATE TABLE "WfSweepRun" (
  "id" TEXT NOT NULL,
  "ranById" TEXT,
  "checked" INTEGER NOT NULL DEFAULT 0,
  "overdueMarked" INTEGER NOT NULL DEFAULT 0,
  "escalated" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WfSweepRun_pkey" PRIMARY KEY ("id")
);
-- generated by scripts/b2-prisma-to-sql.py from b2-applicant.prisma
CREATE TABLE "AdmApplicationEvent" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "detail" TEXT,
  "actorId" TEXT,
  "actorRole" TEXT,
  "visibleToApplicant" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmApplicationEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmDocumentReview" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reason" TEXT,
  "reviewedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmDocumentReview_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmInfoRequest" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "raisedById" TEXT NOT NULL,
  "note" TEXT,
  "dueAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'open',
  "closedAt" TIMESTAMP(3),
  "closedById" TEXT,
  "lastReminderAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdmInfoRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmInfoRequestItem" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "detail" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "response" TEXT,
  "responseDocumentId" TEXT,
  "answeredAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmInfoRequestItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmOffer" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'issued',
  "programmeId" TEXT NOT NULL,
  "intakeKey" TEXT NOT NULL,
  "studyMode" TEXT NOT NULL,
  "conditions" JSONB,
  "letterText" TEXT NOT NULL,
  "issuedById" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "respondedAt" TIMESTAMP(3),
  "responseNote" TEXT,
  "withdrawnReason" TEXT,
  "overrideReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmOffer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmIntakeCapacity" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "intakeKey" TEXT NOT NULL,
  "capacity" INTEGER NOT NULL,
  "note" TEXT,
  "updatedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdmIntakeCapacity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmAppeal" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'filed',
  "grounds" TEXT NOT NULL,
  "decisionStatus" TEXT NOT NULL,
  "decisionById" TEXT,
  "filedById" TEXT NOT NULL,
  "reviewerId" TEXT,
  "outcomeNote" TEXT,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdmAppeal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmAppealEvent" (
  "id" TEXT NOT NULL,
  "appealId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "note" TEXT,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmAppealEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmCommPreference" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "emailEnabled" BOOLEAN NOT NULL DEFAULT true,
  "smsEnabled" BOOLEAN NOT NULL DEFAULT false,
  "statusUpdates" BOOLEAN NOT NULL DEFAULT true,
  "offers" BOOLEAN NOT NULL DEFAULT true,
  "reminders" BOOLEAN NOT NULL DEFAULT true,
  "consentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdmCommPreference_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmCommPreferenceChange" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmCommPreferenceChange_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmMessage" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'portal',
  "subject" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "templateKey" TEXT,
  "sentById" TEXT,
  "deliveredVia" TEXT,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmCorrectionRequest" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "field" TEXT NOT NULL,
  "oldValue" TEXT,
  "newValue" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmCorrectionRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmSupportRequest" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT,
  "userId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "assignedToId" TEXT,
  "firstResponseAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdmSupportRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmSupportMessage" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "authorRole" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmSupportMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdmClosure" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "closedById" TEXT NOT NULL,
  "retentionMonths" INTEGER NOT NULL,
  "retainUntil" TIMESTAMP(3) NOT NULL,
  "noticeSentAt" TIMESTAMP(3),
  "purgeReviewedAt" TIMESTAMP(3),
  "purgeReviewedById" TEXT,
  "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmClosure_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdmApplicationEvent_applicationId_createdAt_idx" ON "AdmApplicationEvent"("applicationId", "createdAt");
CREATE INDEX "AdmDocumentReview_applicationId_idx" ON "AdmDocumentReview"("applicationId");
CREATE INDEX "AdmDocumentReview_documentId_idx" ON "AdmDocumentReview"("documentId");
CREATE INDEX "AdmInfoRequest_applicationId_status_idx" ON "AdmInfoRequest"("applicationId", "status");
CREATE INDEX "AdmInfoRequestItem_requestId_idx" ON "AdmInfoRequestItem"("requestId");
CREATE INDEX "AdmOffer_applicationId_status_idx" ON "AdmOffer"("applicationId", "status");
CREATE INDEX "AdmOffer_programmeId_intakeKey_status_idx" ON "AdmOffer"("programmeId", "intakeKey", "status");
CREATE UNIQUE INDEX "AdmIntakeCapacity_programmeId_intakeKey_key" ON "AdmIntakeCapacity"("programmeId", "intakeKey");
CREATE INDEX "AdmAppeal_applicationId_idx" ON "AdmAppeal"("applicationId");
CREATE INDEX "AdmAppeal_status_idx" ON "AdmAppeal"("status");
CREATE INDEX "AdmAppealEvent_appealId_idx" ON "AdmAppealEvent"("appealId");
CREATE UNIQUE INDEX "AdmCommPreference_userId_key" ON "AdmCommPreference"("userId");
CREATE INDEX "AdmCommPreferenceChange_userId_createdAt_idx" ON "AdmCommPreferenceChange"("userId", "createdAt");
CREATE INDEX "AdmMessage_applicationId_createdAt_idx" ON "AdmMessage"("applicationId", "createdAt");
CREATE INDEX "AdmCorrectionRequest_applicationId_status_idx" ON "AdmCorrectionRequest"("applicationId", "status");
CREATE INDEX "AdmSupportRequest_userId_idx" ON "AdmSupportRequest"("userId");
CREATE INDEX "AdmSupportRequest_status_idx" ON "AdmSupportRequest"("status");
CREATE INDEX "AdmSupportMessage_requestId_idx" ON "AdmSupportMessage"("requestId");
CREATE UNIQUE INDEX "AdmClosure_applicationId_key" ON "AdmClosure"("applicationId");

ALTER TABLE "AdmInfoRequestItem" ADD CONSTRAINT "AdmInfoRequestItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "AdmInfoRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdmAppealEvent" ADD CONSTRAINT "AdmAppealEvent_appealId_fkey" FOREIGN KEY ("appealId") REFERENCES "AdmAppeal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdmSupportMessage" ADD CONSTRAINT "AdmSupportMessage_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "AdmSupportRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- generated by scripts/b2-prisma-to-sql.py from b2-hr.prisma
CREATE TABLE "HrVacancy" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "departmentId" TEXT,
  "employmentType" TEXT NOT NULL,
  "headcount" INTEGER NOT NULL DEFAULT 1,
  "description" TEXT NOT NULL,
  "requirements" JSONB,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "openedAt" TIMESTAMP(3),
  "closesAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HrVacancy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrCandidate" (
  "id" TEXT NOT NULL,
  "vacancyId" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "phone" TEXT,
  "source" TEXT,
  "stage" TEXT NOT NULL DEFAULT 'applied',
  "rejectReason" TEXT,
  "hiredUserId" TEXT,
  "addedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HrCandidate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrCandidateEvent" (
  "id" TEXT NOT NULL,
  "candidateId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "fromStage" TEXT,
  "toStage" TEXT,
  "note" TEXT,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrCandidateEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrInterview" (
  "id" TEXT NOT NULL,
  "candidateId" TEXT NOT NULL,
  "scheduledAt" TIMESTAMP(3) NOT NULL,
  "location" TEXT,
  "panel" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "scores" JSONB,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrInterview_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrHoliday" (
  "id" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "name" TEXT NOT NULL,
  CONSTRAINT "HrHoliday_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrLeaveRequest" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "leaveType" TEXT NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "days" INTEGER NOT NULL,
  "reason" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "coverUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrLeaveRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrAttendanceEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "day" TIMESTAMP(3) NOT NULL,
  "clockIn" TIMESTAMP(3),
  "clockOut" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'present',
  "method" TEXT NOT NULL DEFAULT 'self',
  "note" TEXT,
  "editedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HrAttendanceEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrAppraisalCycle" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrAppraisalCycle_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrAppraisal" (
  "id" TEXT NOT NULL,
  "cycleId" TEXT NOT NULL,
  "staffUserId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "goals" JSONB NOT NULL,
  "selfComment" TEXT,
  "managerComment" TEXT,
  "overallScore" DOUBLE PRECISION,
  "rating" TEXT,
  "selfSubmittedAt" TIMESTAMP(3),
  "reviewedAt" TIMESTAMP(3),
  "finalisedById" TEXT,
  "finalisedAt" TIMESTAMP(3),
  "acknowledgedAt" TIMESTAMP(3),
  "staffResponse" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrAppraisal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrPersonnelDocument" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "confidential" BOOLEAN NOT NULL DEFAULT false,
  "expiresAt" TIMESTAMP(3),
  "uploadedById" TEXT NOT NULL,
  "supersededAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrPersonnelDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrFileAccessLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "actorRole" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrFileAccessLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrContract" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "contractType" TEXT NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3),
  "noticeDays" INTEGER NOT NULL DEFAULT 30,
  "terms" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "supersedesId" TEXT,
  "endedReason" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrContract_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrRenewal" (
  "id" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "proposedEndDate" TIMESTAMP(3) NOT NULL,
  "proposedType" TEXT,
  "status" TEXT NOT NULL DEFAULT 'proposed',
  "recommendation" TEXT NOT NULL,
  "proposedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "newContractId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrRenewal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrDepartmentAssignment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "departmentId" TEXT NOT NULL,
  "positionTitle" TEXT NOT NULL,
  "isPrimary" BOOLEAN NOT NULL DEFAULT true,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3),
  "reason" TEXT,
  "assignedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrDepartmentAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrOffboarding" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "lastDay" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "exitInterview" TEXT,
  "exitInterviewAt" TIMESTAMP(3),
  "startedById" TEXT NOT NULL,
  "completedAt" TIMESTAMP(3),
  "completedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrOffboarding_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrAssetAssignment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "assetName" TEXT NOT NULL,
  "assetTag" TEXT NOT NULL,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "assignedById" TEXT NOT NULL,
  "returnedAt" TIMESTAMP(3),
  "returnCondition" TEXT,
  "receivedById" TEXT,
  "note" TEXT,
  CONSTRAINT "HrAssetAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrGrievance" (
  "id" TEXT NOT NULL,
  "caseNumber" TEXT NOT NULL,
  "raisedById" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "detail" TEXT NOT NULL,
  "againstUserId" TEXT,
  "confidential" BOOLEAN NOT NULL DEFAULT true,
  "status" TEXT NOT NULL DEFAULT 'received',
  "assignedToId" TEXT,
  "outcome" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HrGrievance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HrGrievanceEvent" (
  "id" TEXT NOT NULL,
  "grievanceId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "note" TEXT,
  "actorId" TEXT NOT NULL,
  "visibleToRaiser" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HrGrievanceEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HrVacancy_status_idx" ON "HrVacancy"("status");
CREATE UNIQUE INDEX "HrCandidate_vacancyId_email_key" ON "HrCandidate"("vacancyId", "email");
CREATE INDEX "HrCandidate_stage_idx" ON "HrCandidate"("stage");
CREATE INDEX "HrCandidateEvent_candidateId_createdAt_idx" ON "HrCandidateEvent"("candidateId", "createdAt");
CREATE INDEX "HrInterview_candidateId_idx" ON "HrInterview"("candidateId");
CREATE UNIQUE INDEX "HrHoliday_date_key" ON "HrHoliday"("date");
CREATE INDEX "HrLeaveRequest_userId_status_idx" ON "HrLeaveRequest"("userId", "status");
CREATE INDEX "HrLeaveRequest_startDate_endDate_idx" ON "HrLeaveRequest"("startDate", "endDate");
CREATE UNIQUE INDEX "HrAttendanceEntry_userId_day_key" ON "HrAttendanceEntry"("userId", "day");
CREATE INDEX "HrAttendanceEntry_day_idx" ON "HrAttendanceEntry"("day");
CREATE UNIQUE INDEX "HrAppraisalCycle_name_key" ON "HrAppraisalCycle"("name");
CREATE UNIQUE INDEX "HrAppraisal_cycleId_staffUserId_key" ON "HrAppraisal"("cycleId", "staffUserId");
CREATE INDEX "HrAppraisal_reviewerId_idx" ON "HrAppraisal"("reviewerId");
CREATE INDEX "HrPersonnelDocument_userId_idx" ON "HrPersonnelDocument"("userId");
CREATE INDEX "HrFileAccessLog_userId_createdAt_idx" ON "HrFileAccessLog"("userId", "createdAt");
CREATE INDEX "HrContract_userId_status_idx" ON "HrContract"("userId", "status");
CREATE INDEX "HrContract_endDate_idx" ON "HrContract"("endDate");
CREATE INDEX "HrRenewal_contractId_idx" ON "HrRenewal"("contractId");
CREATE INDEX "HrRenewal_status_idx" ON "HrRenewal"("status");
CREATE INDEX "HrDepartmentAssignment_userId_endDate_idx" ON "HrDepartmentAssignment"("userId", "endDate");
CREATE INDEX "HrDepartmentAssignment_departmentId_endDate_idx" ON "HrDepartmentAssignment"("departmentId", "endDate");
CREATE UNIQUE INDEX "HrOffboarding_userId_key" ON "HrOffboarding"("userId");
CREATE INDEX "HrAssetAssignment_userId_returnedAt_idx" ON "HrAssetAssignment"("userId", "returnedAt");
CREATE INDEX "HrAssetAssignment_assetTag_idx" ON "HrAssetAssignment"("assetTag");
CREATE UNIQUE INDEX "HrGrievance_caseNumber_key" ON "HrGrievance"("caseNumber");
CREATE INDEX "HrGrievance_status_idx" ON "HrGrievance"("status");
CREATE INDEX "HrGrievance_raisedById_idx" ON "HrGrievance"("raisedById");
CREATE INDEX "HrGrievanceEvent_grievanceId_createdAt_idx" ON "HrGrievanceEvent"("grievanceId", "createdAt");

ALTER TABLE "HrCandidate" ADD CONSTRAINT "HrCandidate_vacancyId_fkey" FOREIGN KEY ("vacancyId") REFERENCES "HrVacancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HrCandidateEvent" ADD CONSTRAINT "HrCandidateEvent_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "HrCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HrInterview" ADD CONSTRAINT "HrInterview_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "HrCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HrAppraisal" ADD CONSTRAINT "HrAppraisal_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "HrAppraisalCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HrGrievanceEvent" ADD CONSTRAINT "HrGrievanceEvent_grievanceId_fkey" FOREIGN KEY ("grievanceId") REFERENCES "HrGrievance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- generated by scripts/b2-prisma-to-sql.py from b2-governance.prisma
CREATE TABLE "GovObjective" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "perspective" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "targetDate" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'on_track',
  "progress" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GovObjective_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovObjectiveUpdate" (
  "id" TEXT NOT NULL,
  "objectiveId" TEXT NOT NULL,
  "progress" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GovObjectiveUpdate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovCommittee" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "responsibilities" JSONB NOT NULL,
  "meetingLabel" TEXT,
  "quorumPercent" INTEGER NOT NULL DEFAULT 50,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GovCommittee_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovCommitteeMember" (
  "id" TEXT NOT NULL,
  "committeeId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3),
  "addedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GovCommitteeMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovAttendance" (
  "id" TEXT NOT NULL,
  "meetingId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "arrivedLate" BOOLEAN NOT NULL DEFAULT false,
  "note" TEXT,
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GovAttendance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovCoiDeclaration" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "meetingId" TEXT,
  "hasInterest" BOOLEAN NOT NULL,
  "entityName" TEXT,
  "nature" TEXT,
  "detail" TEXT,
  "status" TEXT NOT NULL DEFAULT 'declared',
  "managementPlan" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "declaredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GovCoiDeclaration_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovBoardPack" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "meetingId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "publishedAt" TIMESTAMP(3),
  "publishedById" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GovBoardPack_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovBoardPackItem" (
  "id" TEXT NOT NULL,
  "packId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "confidential" BOOLEAN NOT NULL DEFAULT false,
  "addedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GovBoardPackItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovBoardDocAccess" (
  "id" TEXT NOT NULL,
  "packId" TEXT NOT NULL,
  "itemId" TEXT,
  "userId" TEXT NOT NULL,
  "userRole" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GovBoardDocAccess_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovCapabilityGrant" (
  "id" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "capability" TEXT NOT NULL,
  "granted" BOOLEAN NOT NULL,
  "reason" TEXT NOT NULL,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GovCapabilityGrant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovSecurityException" (
  "id" TEXT NOT NULL,
  "caseNumber" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "controlAffected" TEXT NOT NULL,
  "riskLevel" TEXT NOT NULL,
  "justification" TEXT NOT NULL,
  "compensatingControls" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "expiresAt" TIMESTAMP(3),
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GovSecurityException_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GovObjective_code_key" ON "GovObjective"("code");
CREATE INDEX "GovObjective_status_idx" ON "GovObjective"("status");
CREATE INDEX "GovObjectiveUpdate_objectiveId_createdAt_idx" ON "GovObjectiveUpdate"("objectiveId", "createdAt");
CREATE UNIQUE INDEX "GovCommittee_name_key" ON "GovCommittee"("name");
CREATE INDEX "GovCommitteeMember_committeeId_endDate_idx" ON "GovCommitteeMember"("committeeId", "endDate");
CREATE INDEX "GovCommitteeMember_userId_idx" ON "GovCommitteeMember"("userId");
CREATE UNIQUE INDEX "GovAttendance_meetingId_userId_key" ON "GovAttendance"("meetingId", "userId");
CREATE INDEX "GovAttendance_userId_idx" ON "GovAttendance"("userId");
CREATE INDEX "GovCoiDeclaration_userId_scope_idx" ON "GovCoiDeclaration"("userId", "scope");
CREATE INDEX "GovCoiDeclaration_meetingId_idx" ON "GovCoiDeclaration"("meetingId");
CREATE INDEX "GovBoardPack_status_idx" ON "GovBoardPack"("status");
CREATE INDEX "GovBoardPackItem_packId_position_idx" ON "GovBoardPackItem"("packId", "position");
CREATE INDEX "GovBoardDocAccess_packId_createdAt_idx" ON "GovBoardDocAccess"("packId", "createdAt");
CREATE INDEX "GovBoardDocAccess_userId_idx" ON "GovBoardDocAccess"("userId");
CREATE INDEX "GovCapabilityGrant_role_capability_createdAt_idx" ON "GovCapabilityGrant"("role", "capability", "createdAt");
CREATE UNIQUE INDEX "GovSecurityException_caseNumber_key" ON "GovSecurityException"("caseNumber");
CREATE INDEX "GovSecurityException_status_idx" ON "GovSecurityException"("status");

ALTER TABLE "GovObjectiveUpdate" ADD CONSTRAINT "GovObjectiveUpdate_objectiveId_fkey" FOREIGN KEY ("objectiveId") REFERENCES "GovObjective"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GovCommitteeMember" ADD CONSTRAINT "GovCommitteeMember_committeeId_fkey" FOREIGN KEY ("committeeId") REFERENCES "GovCommittee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GovBoardPackItem" ADD CONSTRAINT "GovBoardPackItem_packId_fkey" FOREIGN KEY ("packId") REFERENCES "GovBoardPack"("id") ON DELETE CASCADE ON UPDATE CASCADE;

