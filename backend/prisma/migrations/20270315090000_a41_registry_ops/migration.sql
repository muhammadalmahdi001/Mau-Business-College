CREATE TABLE "SearchIndexEntry" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "refId" TEXT NOT NULL,
  "courseId" TEXT,
  "unitId" TEXT,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "keywords" TEXT NOT NULL,
  "visibility" TEXT NOT NULL DEFAULT 'enrolled',
  "weightHint" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SearchIndexEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SearchIndexEntry_kind_refId_key" ON "SearchIndexEntry"("kind", "refId");
CREATE INDEX "SearchIndexEntry_courseId_idx" ON "SearchIndexEntry"("courseId");
CREATE INDEX "SearchIndexEntry_kind_visibility_idx" ON "SearchIndexEntry"("kind", "visibility");

CREATE TABLE "SearchIndexRun" (
  "id" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "indexed" INTEGER NOT NULL DEFAULT 0,
  "removed" INTEGER NOT NULL DEFAULT 0,
  "durationMs" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SearchIndexRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SearchIndexRun_startedAt_idx" ON "SearchIndexRun"("startedAt");

CREATE TABLE "GlossaryTerm" (
  "id" TEXT NOT NULL,
  "courseId" TEXT,
  "term" TEXT NOT NULL,
  "definition" TEXT NOT NULL,
  "aliases" JSONB NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GlossaryTerm_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GlossaryTerm_courseId_idx" ON "GlossaryTerm"("courseId");
CREATE INDEX "GlossaryTerm_term_idx" ON "GlossaryTerm"("term");

CREATE TABLE "SearchSynonymGroup" (
  "id" TEXT NOT NULL,
  "terms" JSONB NOT NULL,
  "note" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SearchSynonymGroup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SearchRelevanceSetting" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "weight" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "titleBoost" DOUBLE PRECISION NOT NULL DEFAULT 3,
  "recencyDays" INTEGER NOT NULL DEFAULT 0,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SearchRelevanceSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SearchRelevanceSetting_kind_key" ON "SearchRelevanceSetting"("kind");

CREATE TABLE "SearchHistoryEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "term" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SearchHistoryEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SearchHistoryEntry_userId_createdAt_idx" ON "SearchHistoryEntry"("userId", "createdAt");

CREATE TABLE "SearchHistoryPref" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "paused" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SearchHistoryPref_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SearchHistoryPref_userId_key" ON "SearchHistoryPref"("userId");

CREATE TABLE "SearchHealthCheck" (
  "id" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "latencyMs" INTEGER NOT NULL DEFAULT 0,
  "indexedCount" INTEGER NOT NULL DEFAULT 0,
  "staleCount" INTEGER NOT NULL DEFAULT 0,
  "detail" JSONB NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SearchHealthCheck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SearchHealthCheck_checkedAt_idx" ON "SearchHealthCheck"("checkedAt");

CREATE TABLE "WellbeingResource" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "body" TEXT,
  "url" TEXT,
  "tags" JSONB NOT NULL,
  "audience" TEXT NOT NULL DEFAULT 'all',
  "published" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WellbeingResource_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WellbeingResource_kind_published_idx" ON "WellbeingResource"("kind", "published");

CREATE TABLE "WellbeingResourceView" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "helpful" BOOLEAN,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WellbeingResourceView_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WellbeingResourceView_resourceId_idx" ON "WellbeingResourceView"("resourceId");

CREATE TABLE "AcademicDifficultyReport" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT,
  "category" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'medium',
  "description" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "handledById" TEXT,
  "response" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "AcademicDifficultyReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AcademicDifficultyReport_studentId_idx" ON "AcademicDifficultyReport"("studentId");
CREATE INDEX "AcademicDifficultyReport_status_createdAt_idx" ON "AcademicDifficultyReport"("status", "createdAt");

CREATE TABLE "LearningBarrierReport" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "barrier" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "confidential" BOOLEAN NOT NULL DEFAULT true,
  "status" TEXT NOT NULL DEFAULT 'open',
  "handledById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "LearningBarrierReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LearningBarrierReport_studentId_idx" ON "LearningBarrierReport"("studentId");
CREATE INDEX "LearningBarrierReport_status_idx" ON "LearningBarrierReport"("status");

CREATE TABLE "SupportMessage" (
  "id" TEXT NOT NULL,
  "threadStudentId" TEXT NOT NULL,
  "authorUserId" TEXT NOT NULL,
  "authorRole" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "subjectKind" TEXT,
  "subjectId" TEXT,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SupportMessage_threadStudentId_createdAt_idx" ON "SupportMessage"("threadStudentId", "createdAt");

CREATE TABLE "SupportConfidentiality" (
  "id" TEXT NOT NULL,
  "subjectKind" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "level" TEXT NOT NULL DEFAULT 'restricted',
  "reason" TEXT NOT NULL,
  "setById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportConfidentiality_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SupportConfidentiality_subjectKind_subjectId_key" ON "SupportConfidentiality"("subjectKind", "subjectId");

CREATE TABLE "InterventionOutcomeReview" (
  "id" TEXT NOT NULL,
  "interventionId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "result" TEXT NOT NULL,
  "evidence" TEXT NOT NULL,
  "followUpAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InterventionOutcomeReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InterventionOutcomeReview_interventionId_idx" ON "InterventionOutcomeReview"("interventionId");

CREATE TABLE "SupportEscalation" (
  "id" TEXT NOT NULL,
  "subjectKind" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "level" INTEGER NOT NULL DEFAULT 1,
  "toRole" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "raisedById" TEXT NOT NULL,
  "resolvedById" TEXT,
  "resolution" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "SupportEscalation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SupportEscalation_status_toRole_idx" ON "SupportEscalation"("status", "toRole");

CREATE TABLE "SupportReminder" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "sentAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportReminder_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SupportReminder_dueAt_sentAt_idx" ON "SupportReminder"("dueAt", "sentAt");

CREATE TABLE "SupportSatisfaction" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "subjectKind" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "rating" INTEGER NOT NULL,
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportSatisfaction_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SupportSatisfaction_studentId_subjectKind_subjectId_key" ON "SupportSatisfaction"("studentId", "subjectKind", "subjectId");

CREATE TABLE "PortfolioSection" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioSection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PortfolioSection_studentId_courseId_title_key" ON "PortfolioSection"("studentId", "courseId", "title");
CREATE INDEX "PortfolioSection_studentId_idx" ON "PortfolioSection"("studentId");

CREATE TABLE "PortfolioSectionItem" (
  "id" TEXT NOT NULL,
  "sectionId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioSectionItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PortfolioSectionItem_sectionId_itemId_key" ON "PortfolioSectionItem"("sectionId", "itemId");

CREATE TABLE "PortfolioTag" (
  "id" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "tag" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioTag_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PortfolioTag_itemId_tag_key" ON "PortfolioTag"("itemId", "tag");
CREATE INDEX "PortfolioTag_tag_idx" ON "PortfolioTag"("tag");

CREATE TABLE "PortfolioOutcomeMap" (
  "id" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "outcomeId" TEXT NOT NULL,
  "note" TEXT,
  "mappedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioOutcomeMap_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PortfolioOutcomeMap_itemId_outcomeId_key" ON "PortfolioOutcomeMap"("itemId", "outcomeId");

CREATE TABLE "PortfolioItemVersion" (
  "id" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "linkUrl" TEXT,
  "fileAssetIds" JSONB NOT NULL,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioItemVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PortfolioItemVersion_itemId_version_key" ON "PortfolioItemVersion"("itemId", "version");

CREATE TABLE "PortfolioFeedback" (
  "id" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "authorUserId" TEXT NOT NULL,
  "authorKind" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "verdict" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioFeedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PortfolioFeedback_itemId_idx" ON "PortfolioFeedback"("itemId");

CREATE TABLE "PortfolioVisibility" (
  "id" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "level" TEXT NOT NULL DEFAULT 'private',
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioVisibility_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PortfolioVisibility_itemId_key" ON "PortfolioVisibility"("itemId");

CREATE TABLE "PortfolioShare" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "reviewerUserId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "itemIds" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "lastViewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioShare_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PortfolioShare_tokenHash_key" ON "PortfolioShare"("tokenHash");
CREATE INDEX "PortfolioShare_studentId_idx" ON "PortfolioShare"("studentId");

CREATE TABLE "PortfolioTemplate" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "courseId" TEXT,
  "description" TEXT,
  "sections" JSONB NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PortfolioArchive" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT,
  "snapshot" JSONB NOT NULL,
  "reason" TEXT NOT NULL,
  "archivedById" TEXT NOT NULL,
  "restoredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioArchive_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PortfolioArchive_studentId_idx" ON "PortfolioArchive"("studentId");

CREATE TABLE "PortfolioAccessLog" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "itemId" TEXT,
  "viewerUserId" TEXT NOT NULL,
  "viewerRole" TEXT NOT NULL,
  "via" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioAccessLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PortfolioAccessLog_studentId_createdAt_idx" ON "PortfolioAccessLog"("studentId", "createdAt");

CREATE TABLE "PointEvent" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "courseId" TEXT,
  "source" TEXT NOT NULL,
  "sourceRef" TEXT NOT NULL,
  "points" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PointEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PointEvent_studentId_source_sourceRef_key" ON "PointEvent"("studentId", "source", "sourceRef");
CREATE INDEX "PointEvent_studentId_createdAt_idx" ON "PointEvent"("studentId", "createdAt");
CREATE INDEX "PointEvent_courseId_idx" ON "PointEvent"("courseId");

CREATE TABLE "GamificationRule" (
  "id" TEXT NOT NULL,
  "courseId" TEXT,
  "trigger" TEXT NOT NULL,
  "points" INTEGER NOT NULL,
  "dailyCap" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GamificationRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GamificationRule_courseId_trigger_key" ON "GamificationRule"("courseId", "trigger");

CREATE TABLE "GamificationConfig" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "pointsEnabled" BOOLEAN NOT NULL DEFAULT true,
  "streaksEnabled" BOOLEAN NOT NULL DEFAULT true,
  "challengesEnabled" BOOLEAN NOT NULL DEFAULT true,
  "leaderboardsEnabled" BOOLEAN NOT NULL DEFAULT false,
  "celebrationsEnabled" BOOLEAN NOT NULL DEFAULT true,
  "settings" JSONB NOT NULL,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GamificationConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GamificationConfig_scope_key" ON "GamificationConfig"("scope");

CREATE TABLE "LearningStreak" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "current" INTEGER NOT NULL DEFAULT 0,
  "longest" INTEGER NOT NULL DEFAULT 0,
  "lastActiveDay" TEXT,
  "freezesLeft" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningStreak_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LearningStreak_studentId_key" ON "LearningStreak"("studentId");

CREATE TABLE "LearningChallenge" (
  "id" TEXT NOT NULL,
  "courseId" TEXT,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "metric" TEXT NOT NULL,
  "target" INTEGER NOT NULL,
  "rewardPoints" INTEGER NOT NULL DEFAULT 10,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningChallenge_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LearningChallenge_courseId_active_idx" ON "LearningChallenge"("courseId", "active");

CREATE TABLE "ChallengeParticipation" (
  "id" TEXT NOT NULL,
  "challengeId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "progress" INTEGER NOT NULL DEFAULT 0,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "ChallengeParticipation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ChallengeParticipation_challengeId_studentId_key" ON "ChallengeParticipation"("challengeId", "studentId");

CREATE TABLE "AchievementMilestone" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "courseId" TEXT,
  "title" TEXT NOT NULL,
  "threshold" INTEGER NOT NULL,
  "rewardPoints" INTEGER NOT NULL DEFAULT 5,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AchievementMilestone_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AchievementMilestone_kind_active_idx" ON "AchievementMilestone"("kind", "active");

CREATE TABLE "MilestoneReached" (
  "id" TEXT NOT NULL,
  "milestoneId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "reachedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MilestoneReached_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MilestoneReached_milestoneId_studentId_key" ON "MilestoneReached"("milestoneId", "studentId");

CREATE TABLE "CelebrationEvent" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "seenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CelebrationEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CelebrationEvent_studentId_seenAt_idx" ON "CelebrationEvent"("studentId", "seenAt");

CREATE TABLE "AchievementGoal" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "metric" TEXT NOT NULL,
  "target" INTEGER NOT NULL,
  "baseline" INTEGER NOT NULL DEFAULT 0,
  "deadline" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'active',
  "achievedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AchievementGoal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AchievementGoal_studentId_status_idx" ON "AchievementGoal"("studentId", "status");

CREATE TABLE "LeaderboardPreference" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "optedIn" BOOLEAN NOT NULL DEFAULT false,
  "alias" TEXT,
  "showPoints" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeaderboardPreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LeaderboardPreference_studentId_key" ON "LeaderboardPreference"("studentId");

CREATE TABLE "GamificationPreference" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "hideAll" BOOLEAN NOT NULL DEFAULT false,
  "reduceMotion" BOOLEAN NOT NULL DEFAULT false,
  "muteCelebrations" BOOLEAN NOT NULL DEFAULT false,
  "hideLeaderboards" BOOLEAN NOT NULL DEFAULT false,
  "cooperativeOnly" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GamificationPreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GamificationPreference_studentId_key" ON "GamificationPreference"("studentId");

CREATE TABLE "GamificationAbuseFlag" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "rule" TEXT NOT NULL,
  "detail" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "GamificationAbuseFlag_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GamificationAbuseFlag_studentId_idx" ON "GamificationAbuseFlag"("studentId");
CREATE INDEX "GamificationAbuseFlag_reviewedAt_idx" ON "GamificationAbuseFlag"("reviewedAt");

CREATE TABLE "ReleaseRecord" (
  "id" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'stable',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "commitSha" TEXT,
  "summary" TEXT NOT NULL,
  "migrationNames" JSONB NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deployedAt" TIMESTAMP(3),
  CONSTRAINT "ReleaseRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReleaseRecord_version_key" ON "ReleaseRecord"("version");

CREATE TABLE "ReleaseNoteEntry" (
  "id" TEXT NOT NULL,
  "releaseId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "audience" TEXT NOT NULL DEFAULT 'staff',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReleaseNoteEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReleaseNoteEntry_releaseId_idx" ON "ReleaseNoteEntry"("releaseId");

CREATE TABLE "ReleaseApproval" (
  "id" TEXT NOT NULL,
  "releaseId" TEXT NOT NULL,
  "approverId" TEXT NOT NULL,
  "approverRole" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReleaseApproval_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReleaseApproval_releaseId_approverId_key" ON "ReleaseApproval"("releaseId", "approverId");

CREATE TABLE "EnvironmentDeployment" (
  "id" TEXT NOT NULL,
  "environment" TEXT NOT NULL,
  "releaseId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "checks" JSONB NOT NULL,
  "requestedById" TEXT NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "note" TEXT,
  CONSTRAINT "EnvironmentDeployment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EnvironmentDeployment_environment_requestedAt_idx" ON "EnvironmentDeployment"("environment", "requestedAt");
CREATE INDEX "EnvironmentDeployment_releaseId_idx" ON "EnvironmentDeployment"("releaseId");

CREATE TABLE "EnvironmentSecretRegister" (
  "id" TEXT NOT NULL,
  "environment" TEXT NOT NULL,
  "keyName" TEXT NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT true,
  "fingerprint" TEXT,
  "rotatedAt" TIMESTAMP(3),
  "registeredById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EnvironmentSecretRegister_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EnvironmentSecretRegister_environment_keyName_key" ON "EnvironmentSecretRegister"("environment", "keyName");

CREATE TABLE "MigrationDeploymentRun" (
  "id" TEXT NOT NULL,
  "environment" TEXT NOT NULL,
  "releaseId" TEXT,
  "pendingNames" JSONB NOT NULL,
  "appliedNames" JSONB NOT NULL,
  "status" TEXT NOT NULL,
  "dryRun" BOOLEAN NOT NULL DEFAULT true,
  "error" TEXT,
  "startedById" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "MigrationDeploymentRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MigrationDeploymentRun_startedAt_idx" ON "MigrationDeploymentRun"("startedAt");

CREATE TABLE "RollbackPlan" (
  "id" TEXT NOT NULL,
  "releaseId" TEXT NOT NULL,
  "targetVersion" TEXT NOT NULL,
  "steps" JSONB NOT NULL,
  "databaseSafe" BOOLEAN NOT NULL DEFAULT true,
  "risk" TEXT NOT NULL DEFAULT 'low',
  "createdById" TEXT NOT NULL,
  "rehearsedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RollbackPlan_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RollbackPlan_releaseId_idx" ON "RollbackPlan"("releaseId");

CREATE TABLE "SmokeTestRun" (
  "id" TEXT NOT NULL,
  "environment" TEXT NOT NULL,
  "releaseId" TEXT,
  "baseUrl" TEXT NOT NULL,
  "checks" JSONB NOT NULL,
  "passed" BOOLEAN NOT NULL,
  "durationMs" INTEGER NOT NULL DEFAULT 0,
  "runById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SmokeTestRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SmokeTestRun_environment_createdAt_idx" ON "SmokeTestRun"("environment", "createdAt");

CREATE TABLE "DeploymentAuditEntry" (
  "id" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "actorId" TEXT,
  "action" TEXT NOT NULL,
  "releaseId" TEXT,
  "environment" TEXT,
  "detail" JSONB NOT NULL,
  "prevHash" TEXT NOT NULL,
  "hash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeploymentAuditEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DeploymentAuditEntry_seq_key" ON "DeploymentAuditEntry"("seq");

CREATE TABLE "ReleaseRollout" (
  "id" TEXT NOT NULL,
  "flagKey" TEXT NOT NULL,
  "releaseId" TEXT,
  "stages" JSONB NOT NULL,
  "currentStage" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'running',
  "haltedReason" TEXT,
  "updatedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReleaseRollout_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReleaseRollout_flagKey_idx" ON "ReleaseRollout"("flagKey");

CREATE TABLE "MaintenanceWindowMeta" (
  "id" TEXT NOT NULL,
  "windowId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'planned',
  "scope" JSONB NOT NULL,
  "owner" TEXT NOT NULL,
  "rollbackNote" TEXT,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "closingNote" TEXT,
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MaintenanceWindowMeta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MaintenanceWindowMeta_windowId_key" ON "MaintenanceWindowMeta"("windowId");

CREATE TABLE "MaintenanceNoticeLog" (
  "id" TEXT NOT NULL,
  "windowId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "recipients" INTEGER NOT NULL DEFAULT 0,
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MaintenanceNoticeLog_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MaintenanceNoticeLog_windowId_kind_key" ON "MaintenanceNoticeLog"("windowId", "kind");

CREATE TABLE "DependencyUpdatePlan" (
  "id" TEXT NOT NULL,
  "packageName" TEXT NOT NULL,
  "area" TEXT NOT NULL,
  "currentVersion" TEXT NOT NULL,
  "targetVersion" TEXT NOT NULL,
  "bump" TEXT NOT NULL,
  "risk" TEXT NOT NULL DEFAULT 'low',
  "status" TEXT NOT NULL DEFAULT 'proposed',
  "advisory" TEXT,
  "testedAt" TIMESTAMP(3),
  "decidedById" TEXT,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DependencyUpdatePlan_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DependencyUpdatePlan_area_packageName_targetVersion_key" ON "DependencyUpdatePlan"("area", "packageName", "targetVersion");
CREATE INDEX "DependencyUpdatePlan_status_idx" ON "DependencyUpdatePlan"("status");

CREATE TABLE "IncidentRollback" (
  "id" TEXT NOT NULL,
  "releaseId" TEXT NOT NULL,
  "incidentRef" TEXT NOT NULL,
  "fromVersion" TEXT NOT NULL,
  "toVersion" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'high',
  "status" TEXT NOT NULL DEFAULT 'requested',
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "verification" JSONB NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "IncidentRollback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "IncidentRollback_status_idx" ON "IncidentRollback"("status");

CREATE TABLE "AnalyticsRetentionRun" (
  "id" TEXT NOT NULL,
  "policy" JSONB NOT NULL,
  "cutoffs" JSONB NOT NULL,
  "removed" JSONB NOT NULL,
  "dryRun" BOOLEAN NOT NULL DEFAULT true,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnalyticsRetentionRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DataQualityRun" (
  "id" TEXT NOT NULL,
  "checks" JSONB NOT NULL,
  "issueCount" INTEGER NOT NULL DEFAULT 0,
  "runById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DataQualityRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SelfHelpGuideProgress" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "guideId" TEXT NOT NULL,
  "stepNumber" INTEGER NOT NULL,
  "doneAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SelfHelpGuideProgress_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SelfHelpGuideProgress_studentId_guideId_stepNumber_key" ON "SelfHelpGuideProgress"("studentId", "guideId", "stepNumber");
CREATE INDEX "SelfHelpGuideProgress_studentId_idx" ON "SelfHelpGuideProgress"("studentId");

