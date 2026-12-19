CREATE TABLE "A11yMediaAlternative" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "language" TEXT NOT NULL DEFAULT 'en',
  "body" TEXT,
  "url" TEXT,
  "mediaAssetId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "reviewedById" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A11yMediaAlternative_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A11yMediaAlternative_lessonId_kind_language_key" ON "A11yMediaAlternative"("lessonId", "kind", "language");
CREATE INDEX "A11yMediaAlternative_lessonId_idx" ON "A11yMediaAlternative"("lessonId");
CREATE INDEX "A11yMediaAlternative_status_idx" ON "A11yMediaAlternative"("status");

CREATE TABLE "A11yIssueReport" (
  "id" TEXT NOT NULL,
  "reporterId" TEXT NOT NULL,
  "courseId" TEXT,
  "page" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "assistiveTech" TEXT,
  "severity" TEXT NOT NULL DEFAULT 'medium',
  "status" TEXT NOT NULL DEFAULT 'open',
  "complianceItemId" TEXT,
  "resolutionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A11yIssueReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A11yIssueReport_status_severity_idx" ON "A11yIssueReport"("status", "severity");
CREATE INDEX "A11yIssueReport_reporterId_idx" ON "A11yIssueReport"("reporterId");

CREATE TABLE "A11yRemediationTask" (
  "id" TEXT NOT NULL,
  "issueId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'open',
  "doneAt" TIMESTAMP(3),
  "verifiedById" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "note" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A11yRemediationTask_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A11yRemediationTask_issueId_idx" ON "A11yRemediationTask"("issueId");
CREATE INDEX "A11yRemediationTask_status_dueAt_idx" ON "A11yRemediationTask"("status", "dueAt");

CREATE TABLE "A11yConformanceRun" (
  "id" TEXT NOT NULL,
  "standard" TEXT NOT NULL DEFAULT 'WCAG',
  "results" JSONB NOT NULL,
  "passCount" INTEGER NOT NULL DEFAULT 0,
  "failCount" INTEGER NOT NULL DEFAULT 0,
  "manualCount" INTEGER NOT NULL DEFAULT 0,
  "verdict" TEXT NOT NULL DEFAULT 'partial',
  "sourceAvailable" BOOLEAN NOT NULL DEFAULT true,
  "runById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A11yConformanceRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A11yConformanceRun_createdAt_idx" ON "A11yConformanceRun"("createdAt");

CREATE TABLE "A11yAtTestResult" (
  "id" TEXT NOT NULL,
  "tool" TEXT NOT NULL,
  "toolVersion" TEXT,
  "platform" TEXT NOT NULL,
  "page" TEXT NOT NULL,
  "task" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "notes" TEXT,
  "testerId" TEXT NOT NULL,
  "testedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A11yAtTestResult_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A11yAtTestResult_tool_platform_idx" ON "A11yAtTestResult"("tool", "platform");
CREATE INDEX "A11yAtTestResult_page_idx" ON "A11yAtTestResult"("page");

CREATE TABLE "A11yDocumentCheck" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "lessonId" TEXT,
  "mediaAssetId" TEXT,
  "answers" JSONB NOT NULL,
  "score" INTEGER NOT NULL DEFAULT 0,
  "issues" JSONB NOT NULL,
  "checkedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A11yDocumentCheck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A11yDocumentCheck_lessonId_idx" ON "A11yDocumentCheck"("lessonId");

CREATE TABLE "A11yTextPresentation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "letterSpacing" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "wordSpacing" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "paragraphSpacing" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "lineHeight" DOUBLE PRECISION NOT NULL DEFAULT 1.5,
  "maxLineChars" INTEGER NOT NULL DEFAULT 0,
  "fontFamily" TEXT NOT NULL DEFAULT 'default',
  "textAlign" TEXT NOT NULL DEFAULT 'start',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A11yTextPresentation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A11yTextPresentation_userId_key" ON "A11yTextPresentation"("userId");

CREATE TABLE "A11yExamArrangement" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "restBreakMinutes" INTEGER NOT NULL DEFAULT 0,
  "reader" BOOLEAN NOT NULL DEFAULT false,
  "scribe" BOOLEAN NOT NULL DEFAULT false,
  "separateRoom" BOOLEAN NOT NULL DEFAULT false,
  "assistiveTech" JSONB NOT NULL,
  "paperFormat" TEXT NOT NULL DEFAULT 'standard',
  "status" TEXT NOT NULL DEFAULT 'requested',
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A11yExamArrangement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A11yExamArrangement_assessmentId_studentUserId_key" ON "A11yExamArrangement"("assessmentId", "studentUserId");
CREATE INDEX "A11yExamArrangement_status_idx" ON "A11yExamArrangement"("status");

CREATE TABLE "A11yAssessmentAlternative" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "format" TEXT NOT NULL,
  "barrier" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A11yAssessmentAlternative_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A11yAssessmentAlternative_assessmentId_idx" ON "A11yAssessmentAlternative"("assessmentId");
CREATE INDEX "A11yAssessmentAlternative_studentUserId_status_idx" ON "A11yAssessmentAlternative"("studentUserId", "status");

CREATE TABLE "A11yAccommodationAccess" (
  "id" TEXT NOT NULL,
  "viewerId" TEXT NOT NULL,
  "viewerRole" TEXT NOT NULL,
  "subjectUserId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "allowed" BOOLEAN NOT NULL DEFAULT true,
  "fields" JSONB NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A11yAccommodationAccess_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A11yAccommodationAccess_subjectUserId_idx" ON "A11yAccommodationAccess"("subjectUserId");
CREATE INDEX "A11yAccommodationAccess_viewerId_idx" ON "A11yAccommodationAccess"("viewerId");

CREATE TABLE "PathStepRule" (
  "id" TEXT NOT NULL,
  "stepId" TEXT NOT NULL,
  "pathId" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'free',
  "prerequisiteUnitIds" JSONB NOT NULL,
  "requirePreviousComplete" BOOLEAN NOT NULL DEFAULT false,
  "minScore" DOUBLE PRECISION,
  "scoreUnitId" TEXT,
  "releaseAt" TIMESTAMP(3),
  "releaseAfterStepId" TEXT,
  "releaseAfterDays" INTEGER,
  "minAttendancePct" DOUBLE PRECISION,
  "competencyIds" JSONB NOT NULL,
  "minCompetencyLevel" TEXT NOT NULL DEFAULT 'competent',
  "mandatory" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PathStepRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PathStepRule_stepId_key" ON "PathStepRule"("stepId");
CREATE INDEX "PathStepRule_pathId_idx" ON "PathStepRule"("pathId");

CREATE TABLE "PathMeta" (
  "id" TEXT NOT NULL,
  "pathId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'standard',
  "triggerUnitId" TEXT,
  "belowPct" DOUBLE PRECISION,
  "atOrAbovePct" DOUBLE PRECISION,
  "version" INTEGER NOT NULL DEFAULT 1,
  "accessOptions" JSONB NOT NULL,
  "certificateOnCompletion" BOOLEAN NOT NULL DEFAULT false,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PathMeta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PathMeta_pathId_key" ON "PathMeta"("pathId");

CREATE TABLE "PathRevision" (
  "id" TEXT NOT NULL,
  "pathId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "reason" TEXT NOT NULL,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PathRevision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PathRevision_pathId_version_key" ON "PathRevision"("pathId", "version");

CREATE TABLE "PathAssignment" (
  "id" TEXT NOT NULL,
  "pathId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "assignedById" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'trainer',
  "reason" TEXT,
  "dueAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'active',
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PathAssignment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PathAssignment_pathId_studentId_key" ON "PathAssignment"("pathId", "studentId");
CREATE INDEX "PathAssignment_studentId_status_idx" ON "PathAssignment"("studentId", "status");

CREATE TABLE "PathGoal" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "pathId" TEXT,
  "title" TEXT NOT NULL,
  "targetDate" TIMESTAMP(3),
  "targetUnitIds" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PathGoal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PathGoal_studentId_status_idx" ON "PathGoal"("studentId", "status");

CREATE TABLE "PathDiagnostic" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "pathId" TEXT NOT NULL,
  "answers" JSONB NOT NULL,
  "scorePct" DOUBLE PRECISION NOT NULL,
  "placement" TEXT NOT NULL,
  "skippedUnitIds" JSONB NOT NULL,
  "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PathDiagnostic_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PathDiagnostic_studentId_pathId_idx" ON "PathDiagnostic"("studentId", "pathId");

CREATE TABLE "PathReferral" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "pathId" TEXT,
  "trigger" TEXT NOT NULL,
  "supportKind" TEXT NOT NULL,
  "detail" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "handledById" TEXT,
  "handledAt" TIMESTAMP(3),
  CONSTRAINT "PathReferral_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PathReferral_studentId_status_idx" ON "PathReferral"("studentId", "status");
CREATE INDEX "PathReferral_trigger_createdAt_idx" ON "PathReferral"("trigger", "createdAt");

CREATE TABLE "PathRecommendation" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "unitId" TEXT,
  "outcome" TEXT,
  "title" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "resourceRef" TEXT,
  "rank" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'open',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PathRecommendation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PathRecommendation_studentId_status_idx" ON "PathRecommendation"("studentId", "status");

CREATE TABLE "PathCertificateIssue" (
  "id" TEXT NOT NULL,
  "pathId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "hash" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "PathCertificateIssue_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PathCertificateIssue_pathId_studentId_key" ON "PathCertificateIssue"("pathId", "studentId");
CREATE UNIQUE INDEX "PathCertificateIssue_code_key" ON "PathCertificateIssue"("code");

CREATE TABLE "PracticeActivity" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "instructions" TEXT NOT NULL,
  "courseId" TEXT,
  "unitId" TEXT,
  "skill" TEXT NOT NULL DEFAULT 'general',
  "difficulty" TEXT NOT NULL DEFAULT 'medium',
  "config" JSONB NOT NULL,
  "maxScore" DOUBLE PRECISION NOT NULL DEFAULT 10,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "timeLimitMins" INTEGER,
  "published" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PracticeActivity_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PracticeActivity_courseId_published_idx" ON "PracticeActivity"("courseId", "published");
CREATE INDEX "PracticeActivity_skill_difficulty_idx" ON "PracticeActivity"("skill", "difficulty");

CREATE TABLE "PracticeAttempt" (
  "id" TEXT NOT NULL,
  "activityId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "attemptNo" INTEGER NOT NULL DEFAULT 1,
  "answers" JSONB NOT NULL,
  "autoScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "finalScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "maxScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "feedback" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'graded',
  "gradedBy" TEXT NOT NULL DEFAULT 'auto',
  "trainerFeedback" TEXT,
  "gradedById" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "durationSec" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "PracticeAttempt_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PracticeAttempt_activityId_studentId_idx" ON "PracticeAttempt"("activityId", "studentId");
CREATE INDEX "PracticeAttempt_studentId_submittedAt_idx" ON "PracticeAttempt"("studentId", "submittedAt");

CREATE TABLE "SkillMastery" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "skill" TEXT NOT NULL,
  "level" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastScorePct" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'novice',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SkillMastery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SkillMastery_studentId_skill_key" ON "SkillMastery"("studentId", "skill");

CREATE TABLE "SkillLessonProgress" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "lessonKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'started',
  "quizScorePct" DOUBLE PRECISION,
  "completedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SkillLessonProgress_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SkillLessonProgress_studentId_lessonKey_key" ON "SkillLessonProgress"("studentId", "lessonKey");

CREATE TABLE "PredictionModelRun" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'completion',
  "version" INTEGER NOT NULL,
  "weights" JSONB NOT NULL,
  "standardisation" JSONB NOT NULL,
  "metrics" JSONB NOT NULL,
  "sampleSize" INTEGER NOT NULL DEFAULT 0,
  "trainSize" INTEGER NOT NULL DEFAULT 0,
  "testSize" INTEGER NOT NULL DEFAULT 0,
  "featureStats" JSONB NOT NULL,
  "driftScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "driftFlag" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'active',
  "trainedById" TEXT NOT NULL,
  "trainedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PredictionModelRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PredictionModelRun_kind_trainedAt_idx" ON "PredictionModelRun"("kind", "trainedAt");

CREATE TABLE "PredictionScore" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "probability" DOUBLE PRECISION NOT NULL,
  "band" TEXT NOT NULL,
  "factors" JSONB NOT NULL,
  "outcome" TEXT,
  "scoredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PredictionScore_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PredictionScore_runId_idx" ON "PredictionScore"("runId");
CREATE INDEX "PredictionScore_studentId_idx" ON "PredictionScore"("studentId");

CREATE TABLE "FairnessReview" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "groupBy" TEXT NOT NULL,
  "minGroupSize" INTEGER NOT NULL DEFAULT 10,
  "groups" JSONB NOT NULL,
  "flags" JSONB NOT NULL,
  "limits" TEXT NOT NULL,
  "reviewedById" TEXT NOT NULL,
  "decision" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FairnessReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FairnessReview_runId_idx" ON "FairnessReview"("runId");

