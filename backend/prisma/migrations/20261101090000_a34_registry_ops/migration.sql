CREATE TABLE "QuizTemplate" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "settings" JSONB NOT NULL,
  "ruleBlueprint" JSONB NOT NULL,
  "diagnostic" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedAt" TIMESTAMP(3),
  CONSTRAINT "QuizTemplate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QuizTemplate_createdById_idx" ON "QuizTemplate"("createdById");

CREATE TABLE "QuizDiagnosticResult" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "byOutcome" JSONB NOT NULL,
  "weakOutcomes" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuizDiagnosticResult_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuizDiagnosticResult_submissionId_key" ON "QuizDiagnosticResult"("submissionId");
CREATE INDEX "QuizDiagnosticResult_assessmentId_idx" ON "QuizDiagnosticResult"("assessmentId");

CREATE TABLE "QuestionPool" (
  "id" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "questionIds" JSONB NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedAt" TIMESTAMP(3),
  CONSTRAINT "QuestionPool_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuestionPool_unitId_name_key" ON "QuestionPool"("unitId", "name");
CREATE INDEX "QuestionPool_unitId_idx" ON "QuestionPool"("unitId");

CREATE TABLE "QuizReviewPolicy" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "showAnswers" TEXT NOT NULL DEFAULT 'after_attempt',
  "showScore" BOOLEAN NOT NULL DEFAULT true,
  "showFeedback" BOOLEAN NOT NULL DEFAULT true,
  "releaseAt" TIMESTAMP(3),
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuizReviewPolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuizReviewPolicy_assessmentId_key" ON "QuizReviewPolicy"("assessmentId");

CREATE TABLE "GradeBoundarySet" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT,
  "courseId" TEXT,
  "name" TEXT NOT NULL,
  "bands" JSONB NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GradeBoundarySet_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GradeBoundarySet_assessmentId_idx" ON "GradeBoundarySet"("assessmentId");
CREATE INDEX "GradeBoundarySet_courseId_idx" ON "GradeBoundarySet"("courseId");

CREATE TABLE "QuestionTiming" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "attemptKey" TEXT NOT NULL,
  "seconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "visits" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuestionTiming_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuestionTiming_assessmentId_studentUserId_questionId_attemptKey_key" ON "QuestionTiming"("assessmentId", "studentUserId", "questionId", "attemptKey");
CREATE INDEX "QuestionTiming_assessmentId_questionId_idx" ON "QuestionTiming"("assessmentId", "questionId");

CREATE TABLE "QuizAccessibilityPref" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "reader" BOOLEAN NOT NULL DEFAULT false,
  "largeText" BOOLEAN NOT NULL DEFAULT false,
  "reducedMotion" BOOLEAN NOT NULL DEFAULT false,
  "highContrast" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuizAccessibilityPref_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuizAccessibilityPref_studentUserId_key" ON "QuizAccessibilityPref"("studentUserId");

CREATE TABLE "QuizConnectionEvent" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "meta" JSONB,
  CONSTRAINT "QuizConnectionEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QuizConnectionEvent_assessmentId_studentUserId_idx" ON "QuizConnectionEvent"("assessmentId", "studentUserId");

CREATE TABLE "DiagnosticAssessment" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "templateId" TEXT,
  "weakThreshold" INTEGER NOT NULL DEFAULT 60,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DiagnosticAssessment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DiagnosticAssessment_assessmentId_key" ON "DiagnosticAssessment"("assessmentId");

CREATE TABLE "QaReview" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "subjectType" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "subjectVersion" INTEGER,
  "reviewerId" TEXT NOT NULL,
  "assignedById" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'assigned',
  "outcome" TEXT,
  "checklist" JSONB,
  "findings" JSONB,
  "note" TEXT,
  "dueAt" TIMESTAMP(3),
  "remindedAt" TIMESTAMP(3),
  "escalatedAt" TIMESTAMP(3),
  "stale" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "QaReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QaReview_kind_subjectType_subjectId_idx" ON "QaReview"("kind", "subjectType", "subjectId");
CREATE INDEX "QaReview_reviewerId_status_idx" ON "QaReview"("reviewerId", "status");
CREATE INDEX "QaReview_status_dueAt_idx" ON "QaReview"("status", "dueAt");

CREATE TABLE "ReviewComment" (
  "id" TEXT NOT NULL,
  "subjectType" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "reviewId" TEXT,
  "authorId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "parentId" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "resolvedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReviewComment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReviewComment_subjectType_subjectId_idx" ON "ReviewComment"("subjectType", "subjectId");
CREATE INDEX "ReviewComment_reviewId_idx" ON "ReviewComment"("reviewId");

CREATE TABLE "ChangeApproval" (
  "id" TEXT NOT NULL,
  "subjectType" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "proposal" JSONB NOT NULL,
  "requestedById" TEXT NOT NULL,
  "steps" JSONB NOT NULL,
  "currentStep" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "appliedAt" TIMESTAMP(3),
  "appliedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "ChangeApproval_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ChangeApproval_subjectType_subjectId_status_idx" ON "ChangeApproval"("subjectType", "subjectId", "status");
CREATE INDEX "ChangeApproval_requestedById_idx" ON "ChangeApproval"("requestedById");

CREATE TABLE "ChangeApprovalDecision" (
  "id" TEXT NOT NULL,
  "approvalId" TEXT NOT NULL,
  "stepNo" INTEGER NOT NULL,
  "role" TEXT NOT NULL,
  "deciderId" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "note" TEXT,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChangeApprovalDecision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ChangeApprovalDecision_approvalId_stepNo_key" ON "ChangeApprovalDecision"("approvalId", "stepNo");

CREATE TABLE "TrainerPermission" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "permission" TEXT NOT NULL,
  "courseId" TEXT,
  "grantedById" TEXT NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "TrainerPermission_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TrainerPermission_userId_permission_idx" ON "TrainerPermission"("userId", "permission");

CREATE TABLE "SensitiveRecordGrant" (
  "id" TEXT NOT NULL,
  "trainerUserId" TEXT NOT NULL,
  "studentId" TEXT,
  "recordType" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "grantedById" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "SensitiveRecordGrant_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SensitiveRecordGrant_trainerUserId_recordType_idx" ON "SensitiveRecordGrant"("trainerUserId", "recordType");

CREATE TABLE "MarkingGuideTemplate" (
  "id" TEXT NOT NULL,
  "courseId" TEXT,
  "ownerId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "items" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedAt" TIMESTAMP(3),
  CONSTRAINT "MarkingGuideTemplate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MarkingGuideTemplate_ownerId_idx" ON "MarkingGuideTemplate"("ownerId");

CREATE TABLE "ForumModerationAction" (
  "id" TEXT NOT NULL,
  "forumId" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "reason" TEXT,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ForumModerationAction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ForumModerationAction_postId_idx" ON "ForumModerationAction"("postId");
CREATE INDEX "ForumModerationAction_forumId_action_idx" ON "ForumModerationAction"("forumId", "action");

CREATE TABLE "ForumPostFlag" (
  "id" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "forumId" TEXT NOT NULL,
  "reporterId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "resolvedById" TEXT,
  CONSTRAINT "ForumPostFlag_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ForumPostFlag_postId_reporterId_key" ON "ForumPostFlag"("postId", "reporterId");
CREATE INDEX "ForumPostFlag_forumId_status_idx" ON "ForumPostFlag"("forumId", "status");

CREATE TABLE "SupportReferral" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "trainerUserId" TEXT NOT NULL,
  "courseId" TEXT,
  "category" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "urgency" TEXT NOT NULL DEFAULT 'normal',
  "status" TEXT NOT NULL DEFAULT 'open',
  "assignedToId" TEXT,
  "outcome" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  CONSTRAINT "SupportReferral_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SupportReferral_studentId_status_idx" ON "SupportReferral"("studentId", "status");
CREATE INDEX "SupportReferral_trainerUserId_idx" ON "SupportReferral"("trainerUserId");
CREATE INDEX "SupportReferral_status_urgency_idx" ON "SupportReferral"("status", "urgency");

CREATE TABLE "ConsultationSlot" (
  "id" TEXT NOT NULL,
  "trainerUserId" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'in_person',
  "location" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsultationSlot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ConsultationSlot_trainerUserId_startsAt_idx" ON "ConsultationSlot"("trainerUserId", "startsAt");
CREATE INDEX "ConsultationSlot_status_startsAt_idx" ON "ConsultationSlot"("status", "startsAt");

CREATE TABLE "ConsultationBooking" (
  "id" TEXT NOT NULL,
  "slotId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "topic" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'booked',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  CONSTRAINT "ConsultationBooking_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ConsultationBooking_slotId_status_idx" ON "ConsultationBooking"("slotId", "status");
CREATE INDEX "ConsultationBooking_studentUserId_status_idx" ON "ConsultationBooking"("studentUserId", "status");

CREATE TABLE "CourseBackup" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "checksum" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "bundle" JSONB NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseBackup_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CourseBackup_courseId_idx" ON "CourseBackup"("courseId");

CREATE TABLE "CourseEvaluationReply" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "trainerUserId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseEvaluationReply_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CourseEvaluationReply_courseId_idx" ON "CourseEvaluationReply"("courseId");

CREATE TABLE "TrainerReflection" (
  "id" TEXT NOT NULL,
  "trainerUserId" TEXT NOT NULL,
  "courseId" TEXT,
  "body" TEXT NOT NULL,
  "tags" JSONB NOT NULL,
  "mood" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TrainerReflection_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TrainerReflection_trainerUserId_createdAt_idx" ON "TrainerReflection"("trainerUserId", "createdAt");

CREATE TABLE "TeachingResource" (
  "id" TEXT NOT NULL,
  "ownerUserId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "url" TEXT,
  "body" TEXT,
  "visibility" TEXT NOT NULL DEFAULT 'private',
  "courseId" TEXT,
  "tags" JSONB NOT NULL,
  "copiedFromId" TEXT,
  "copies" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedAt" TIMESTAMP(3),
  CONSTRAINT "TeachingResource_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TeachingResource_visibility_createdAt_idx" ON "TeachingResource"("visibility", "createdAt");
CREATE INDEX "TeachingResource_ownerUserId_idx" ON "TeachingResource"("ownerUserId");

CREATE TABLE "CourseCollabItem" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "authorUserId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'note',
  "body" TEXT NOT NULL,
  "pinned" BOOLEAN NOT NULL DEFAULT false,
  "assignedToUserId" TEXT,
  "dueAt" TIMESTAMP(3),
  "doneAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseCollabItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CourseCollabItem_courseId_kind_idx" ON "CourseCollabItem"("courseId", "kind");

CREATE TABLE "TrainerHandover" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "fromUserId" TEXT NOT NULL,
  "toUserId" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "note" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  CONSTRAINT "TrainerHandover_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TrainerHandover_toUserId_status_idx" ON "TrainerHandover"("toUserId", "status");
CREATE INDEX "TrainerHandover_courseId_idx" ON "TrainerHandover"("courseId");

CREATE TABLE "LearningGoal" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "courseId" TEXT,
  "targetDate" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'active',
  "progress" INTEGER NOT NULL DEFAULT 0,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "achievedAt" TIMESTAMP(3),
  CONSTRAINT "LearningGoal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LearningGoal_studentUserId_status_idx" ON "LearningGoal"("studentUserId", "status");

CREATE TABLE "StudyPlanItem" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "courseId" TEXT,
  "kind" TEXT NOT NULL DEFAULT 'study',
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "sourceKey" TEXT,
  "doneAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudyPlanItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StudyPlanItem_studentUserId_sourceKey_key" ON "StudyPlanItem"("studentUserId", "sourceKey");
CREATE INDEX "StudyPlanItem_studentUserId_startsAt_idx" ON "StudyPlanItem"("studentUserId", "startsAt");

CREATE TABLE "LearningReminder" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'custom',
  "title" TEXT NOT NULL,
  "remindAt" TIMESTAMP(3) NOT NULL,
  "repeat" TEXT NOT NULL DEFAULT 'none',
  "refType" TEXT,
  "refId" TEXT,
  "sentAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningReminder_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LearningReminder_studentUserId_remindAt_idx" ON "LearningReminder"("studentUserId", "remindAt");
CREATE INDEX "LearningReminder_remindAt_sentAt_idx" ON "LearningReminder"("remindAt", "sentAt");

CREATE TABLE "FeedbackAck" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "understood" BOOLEAN NOT NULL DEFAULT true,
  "question" TEXT,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeedbackAck_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FeedbackAck_submissionId_studentUserId_key" ON "FeedbackAck"("submissionId", "studentUserId");

CREATE TABLE "LearnerReflection" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "courseId" TEXT,
  "prompt" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearnerReflection_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LearnerReflection_studentUserId_createdAt_idx" ON "LearnerReflection"("studentUserId", "createdAt");

CREATE TABLE "SelfAssessment" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "outcomeId" TEXT NOT NULL,
  "rating" INTEGER NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SelfAssessment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SelfAssessment_studentUserId_courseId_idx" ON "SelfAssessment"("studentUserId", "courseId");
CREATE INDEX "SelfAssessment_outcomeId_idx" ON "SelfAssessment"("outcomeId");

CREATE TABLE "StudentPreference" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "language" TEXT NOT NULL DEFAULT 'en',
  "pace" TEXT NOT NULL DEFAULT 'steady',
  "format" TEXT NOT NULL DEFAULT 'mixed',
  "studyDays" JSONB NOT NULL,
  "studyStartHour" INTEGER,
  "dailyGoalMinutes" INTEGER,
  "remindersOn" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentPreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StudentPreference_studentUserId_key" ON "StudentPreference"("studentUserId");

CREATE TABLE "OfflineSyncOp" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "clientOpId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "clientTime" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL,
  "message" TEXT,
  "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OfflineSyncOp_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OfflineSyncOp_studentUserId_clientOpId_key" ON "OfflineSyncOp"("studentUserId", "clientOpId");
CREATE INDEX "OfflineSyncOp_studentUserId_status_idx" ON "OfflineSyncOp"("studentUserId", "status");

CREATE TABLE "StudyGroupMeta" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "description" TEXT,
  "maxMembers" INTEGER NOT NULL DEFAULT 8,
  "status" TEXT NOT NULL DEFAULT 'open',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudyGroupMeta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StudyGroupMeta_groupId_key" ON "StudyGroupMeta"("groupId");

CREATE TABLE "PersonalCalendarEvent" (
  "id" TEXT NOT NULL,
  "ownerUserId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "allDay" BOOLEAN NOT NULL DEFAULT false,
  "timezone" TEXT NOT NULL,
  "recurrence" TEXT NOT NULL DEFAULT 'none',
  "interval" INTEGER NOT NULL DEFAULT 1,
  "until" TIMESTAMP(3),
  "count" INTEGER,
  "attendeeUserIds" JSONB NOT NULL,
  "location" TEXT,
  "notes" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PersonalCalendarEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PersonalCalendarEvent_ownerUserId_startsAt_idx" ON "PersonalCalendarEvent"("ownerUserId", "startsAt");
CREATE INDEX "PersonalCalendarEvent_status_idx" ON "PersonalCalendarEvent"("status");

CREATE TABLE "CalendarEventException" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "occurrenceStart" TIMESTAMP(3) NOT NULL,
  "kind" TEXT NOT NULL,
  "newStartsAt" TIMESTAMP(3),
  "newEndsAt" TIMESTAMP(3),
  "reason" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CalendarEventException_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CalendarEventException_eventId_occurrenceStart_key" ON "CalendarEventException"("eventId", "occurrenceStart");

CREATE TABLE "CalendarFeedToken" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "label" TEXT,
  "scope" TEXT NOT NULL DEFAULT 'all',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "CalendarFeedToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CalendarFeedToken_tokenHash_key" ON "CalendarFeedToken"("tokenHash");
CREATE INDEX "CalendarFeedToken_userId_idx" ON "CalendarFeedToken"("userId");

CREATE TABLE "CalendarShare" (
  "id" TEXT NOT NULL,
  "ownerUserId" TEXT NOT NULL,
  "viewerUserId" TEXT NOT NULL,
  "level" TEXT NOT NULL DEFAULT 'busy',
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "CalendarShare_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CalendarShare_ownerUserId_idx" ON "CalendarShare"("ownerUserId");
CREATE INDEX "CalendarShare_viewerUserId_idx" ON "CalendarShare"("viewerUserId");

CREATE TABLE "UserCalendarPref" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "timezone" TEXT NOT NULL DEFAULT 'Africa/Nairobi',
  "weekStartsOn" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "UserCalendarPref_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserCalendarPref_userId_key" ON "UserCalendarPref"("userId");

CREATE TABLE "AssessmentEventReminder" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "offsetMinutes" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssessmentEventReminder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssessmentEventReminder_userId_assessmentId_kind_offsetMinutes_key" ON "AssessmentEventReminder"("userId", "assessmentId", "kind", "offsetMinutes");
CREATE INDEX "AssessmentEventReminder_assessmentId_idx" ON "AssessmentEventReminder"("assessmentId");

