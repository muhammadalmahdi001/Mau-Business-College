CREATE TABLE "A43LessonSetting" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "archivedAt" TIMESTAMP(3),
  "archivedById" TEXT,
  "archiveReason" TEXT,
  "prerequisiteLessonIds" JSONB NOT NULL,
  "estimatedMinutes" INTEGER,
  "releaseAt" TIMESTAMP(3),
  "releaseAfterLessonId" TEXT,
  "releaseAfterDays" INTEGER,
  "visibility" TEXT NOT NULL DEFAULT 'all',
  "visibleGroups" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "expiryAction" TEXT NOT NULL DEFAULT 'hide',
  "ownerUserId" TEXT,
  "ownerNote" TEXT,
  "licence" TEXT,
  "licenceUrl" TEXT,
  "attributionText" TEXT,
  "sourceUrl" TEXT,
  "summary" TEXT,
  "summaryAuto" BOOLEAN NOT NULL DEFAULT false,
  "furtherReading" JSONB NOT NULL,
  "objectives" JSONB NOT NULL,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LessonSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43LessonSetting_lessonId_key" ON "A43LessonSetting"("lessonId");
CREATE INDEX "A43LessonSetting_archivedAt_idx" ON "A43LessonSetting"("archivedAt");
CREATE INDEX "A43LessonSetting_expiresAt_idx" ON "A43LessonSetting"("expiresAt");

CREATE TABLE "A43LessonAnnotation" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "blockRef" TEXT,
  "authorId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "audience" TEXT NOT NULL DEFAULT 'staff',
  "resolved" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LessonAnnotation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LessonAnnotation_lessonId_audience_idx" ON "A43LessonAnnotation"("lessonId", "audience");

CREATE TABLE "A43LessonTranslation" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'translation',
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "translatedById" TEXT NOT NULL,
  "reviewedById" TEXT,
  "sourceHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LessonTranslation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43LessonTranslation_lessonId_locale_key" ON "A43LessonTranslation"("lessonId", "locale");
CREATE INDEX "A43LessonTranslation_locale_status_idx" ON "A43LessonTranslation"("locale", "status");

CREATE TABLE "A43Citation" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "citeKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'book',
  "authors" JSONB NOT NULL,
  "title" TEXT NOT NULL,
  "year" INTEGER,
  "publisher" TEXT,
  "url" TEXT,
  "accessedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43Citation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43Citation_lessonId_citeKey_key" ON "A43Citation"("lessonId", "citeKey");

CREATE TABLE "A43GlossaryTerm" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "term" TEXT NOT NULL,
  "definition" TEXT NOT NULL,
  "aliases" JSONB NOT NULL,
  "lessonIds" JSONB NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43GlossaryTerm_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43GlossaryTerm_courseId_term_key" ON "A43GlossaryTerm"("courseId", "term");

CREATE TABLE "A43SelfCheck" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "blockRef" TEXT,
  "kind" TEXT NOT NULL DEFAULT 'single',
  "prompt" TEXT NOT NULL,
  "options" JSONB NOT NULL,
  "answer" JSONB NOT NULL,
  "explanation" TEXT,
  "hint" TEXT,
  "position" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43SelfCheck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43SelfCheck_lessonId_idx" ON "A43SelfCheck"("lessonId");

CREATE TABLE "A43SelfCheckAttempt" (
  "id" TEXT NOT NULL,
  "checkId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "response" JSONB NOT NULL,
  "correct" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43SelfCheckAttempt_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43SelfCheckAttempt_checkId_userId_idx" ON "A43SelfCheckAttempt"("checkId", "userId");

CREATE TABLE "A43ReviewChecklist" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "items" JSONB NOT NULL,
  "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "verdict" TEXT NOT NULL DEFAULT 'pending',
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43ReviewChecklist_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43ReviewChecklist_lessonId_idx" ON "A43ReviewChecklist"("lessonId");

CREATE TABLE "A43ContentEmbed" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "embedUrl" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "width" INTEGER,
  "height" INTEGER,
  "sandbox" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43ContentEmbed_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43ContentEmbed_lessonId_idx" ON "A43ContentEmbed"("lessonId");

CREATE TABLE "A43ContentReuse" (
  "id" TEXT NOT NULL,
  "sourceLessonId" TEXT NOT NULL,
  "targetCourseId" TEXT NOT NULL,
  "targetLessonId" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'copy',
  "sourceVersionHash" TEXT NOT NULL,
  "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById" TEXT NOT NULL,
  CONSTRAINT "A43ContentReuse_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43ContentReuse_sourceLessonId_idx" ON "A43ContentReuse"("sourceLessonId");
CREATE INDEX "A43ContentReuse_targetLessonId_idx" ON "A43ContentReuse"("targetLessonId");

CREATE TABLE "A43EditLock" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "baseHash" TEXT NOT NULL,
  "baseBody" TEXT NOT NULL,
  "heartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43EditLock_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43EditLock_lessonId_userId_key" ON "A43EditLock"("lessonId", "userId");
CREATE INDEX "A43EditLock_lessonId_heartbeatAt_idx" ON "A43EditLock"("lessonId", "heartbeatAt");

CREATE TABLE "A43ChangeSubscription" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'in_app',
  "lastNotifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43ChangeSubscription_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43ChangeSubscription_lessonId_userId_key" ON "A43ChangeSubscription"("lessonId", "userId");

CREATE TABLE "A43LiveRecurrence" (
  "id" TEXT NOT NULL,
  "templateSessionId" TEXT NOT NULL,
  "freq" TEXT NOT NULL DEFAULT 'weekly',
  "intervalN" INTEGER NOT NULL DEFAULT 1,
  "byDay" JSONB NOT NULL,
  "untilAt" TIMESTAMP(3),
  "countN" INTEGER,
  "exceptions" JSONB NOT NULL,
  "generatedUntil" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveRecurrence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43LiveRecurrence_templateSessionId_key" ON "A43LiveRecurrence"("templateSessionId");

CREATE TABLE "A43LivePoll" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'poll',
  "options" JSONB NOT NULL,
  "correctIndex" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "anonymous" BOOLEAN NOT NULL DEFAULT false,
  "openedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LivePoll_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LivePoll_sessionId_status_idx" ON "A43LivePoll"("sessionId", "status");

CREATE TABLE "A43LivePollVote" (
  "id" TEXT NOT NULL,
  "pollId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "optionIndex" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LivePollVote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43LivePollVote_pollId_userId_key" ON "A43LivePollVote"("pollId", "userId");

CREATE TABLE "A43LiveBreakout" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "capacity" INTEGER NOT NULL DEFAULT 8,
  "memberIds" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "openedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveBreakout_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LiveBreakout_sessionId_idx" ON "A43LiveBreakout"("sessionId");

CREATE TABLE "A43LiveFile" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "audience" TEXT NOT NULL DEFAULT 'all',
  "sizeBytes" INTEGER NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sharedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LiveFile_sessionId_idx" ON "A43LiveFile"("sessionId");

CREATE TABLE "A43LiveChat" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'message',
  "flagged" BOOLEAN NOT NULL DEFAULT false,
  "hidden" BOOLEAN NOT NULL DEFAULT false,
  "replyToId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveChat_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LiveChat_sessionId_createdAt_idx" ON "A43LiveChat"("sessionId", "createdAt");

CREATE TABLE "A43LiveBoardOp" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "op" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveBoardOp_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43LiveBoardOp_sessionId_seq_key" ON "A43LiveBoardOp"("sessionId", "seq");

CREATE TABLE "A43LiveProvider" (
  "id" TEXT NOT NULL,
  "courseId" TEXT,
  "provider" TEXT NOT NULL DEFAULT 'jitsi',
  "baseUrl" TEXT NOT NULL,
  "features" JSONB NOT NULL,
  "secretRef" TEXT,
  "audioOnlyFallback" BOOLEAN NOT NULL DEFAULT true,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveProvider_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LiveProvider_courseId_idx" ON "A43LiveProvider"("courseId");

CREATE TABLE "A43LiveEvent" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "detail" JSONB NOT NULL,
  CONSTRAINT "A43LiveEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LiveEvent_sessionId_userId_idx" ON "A43LiveEvent"("sessionId", "userId");
CREATE INDEX "A43LiveEvent_sessionId_kind_idx" ON "A43LiveEvent"("sessionId", "kind");

CREATE TABLE "A43LiveFeedback" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "ratings" JSONB NOT NULL,
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveFeedback_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43LiveFeedback_sessionId_userId_key" ON "A43LiveFeedback"("sessionId", "userId");

CREATE TABLE "A43LiveIncident" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "reporterId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'medium',
  "detail" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "resolutionNote" TEXT,
  "resolvedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveIncident_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LiveIncident_sessionId_status_idx" ON "A43LiveIncident"("sessionId", "status");

CREATE TABLE "A43LiveCaption" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "startMs" INTEGER NOT NULL,
  "endMs" INTEGER NOT NULL,
  "speakerId" TEXT,
  "text" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'manual',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveCaption_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LiveCaption_sessionId_startMs_idx" ON "A43LiveCaption"("sessionId", "startMs");

CREATE TABLE "A43LiveAccessPref" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "captions" BOOLEAN NOT NULL DEFAULT true,
  "highContrast" BOOLEAN NOT NULL DEFAULT false,
  "largeText" BOOLEAN NOT NULL DEFAULT false,
  "reducedMotion" BOOLEAN NOT NULL DEFAULT false,
  "audioOnly" BOOLEAN NOT NULL DEFAULT false,
  "maxVideoKbps" INTEGER NOT NULL DEFAULT 0,
  "slidesOnly" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveAccessPref_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43LiveAccessPref_userId_key" ON "A43LiveAccessPref"("userId");

CREATE TABLE "A43LiveSecurity" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "passcodeHash" TEXT,
  "waitingRoom" BOOLEAN NOT NULL DEFAULT false,
  "enrolledOnly" BOOLEAN NOT NULL DEFAULT true,
  "allowedEmailDomains" JSONB NOT NULL,
  "maxParticipants" INTEGER NOT NULL DEFAULT 70,
  "lockedAt" TIMESTAMP(3),
  "recordingExpiryDays" INTEGER,
  "recordingDownload" TEXT NOT NULL DEFAULT 'staff',
  "watermark" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveSecurity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43LiveSecurity_sessionId_key" ON "A43LiveSecurity"("sessionId");

CREATE TABLE "A43LiveCancelNotice" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "notified" INTEGER NOT NULL DEFAULT 0,
  "sentById" TEXT NOT NULL,
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LiveCancelNotice_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LiveCancelNotice_sessionId_idx" ON "A43LiveCancelNotice"("sessionId");

CREATE TABLE "A43CalendarFeed" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "rotatedAt" TIMESTAMP(3),
  CONSTRAINT "A43CalendarFeed_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43CalendarFeed_userId_key" ON "A43CalendarFeed"("userId");
CREATE INDEX "A43CalendarFeed_tokenHash_idx" ON "A43CalendarFeed"("tokenHash");

CREATE TABLE "A43MobileUpload" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "totalBytes" INTEGER NOT NULL,
  "chunkSize" INTEGER NOT NULL,
  "receivedChunks" JSONB NOT NULL,
  "sha256" TEXT,
  "purpose" TEXT NOT NULL DEFAULT 'assignment',
  "status" TEXT NOT NULL DEFAULT 'open',
  "assetId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43MobileUpload_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43MobileUpload_userId_status_idx" ON "A43MobileUpload"("userId", "status");

CREATE TABLE "A43EvidenceCapture" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "uploadId" TEXT NOT NULL,
  "assignmentId" TEXT,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "deviceNote" TEXT,
  "sha256" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43EvidenceCapture_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43EvidenceCapture_userId_idx" ON "A43EvidenceCapture"("userId");
CREATE INDEX "A43EvidenceCapture_assignmentId_idx" ON "A43EvidenceCapture"("assignmentId");

CREATE TABLE "A43OfflinePack" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "manifest" JSONB NOT NULL,
  "bytes" INTEGER NOT NULL,
  "etag" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43OfflinePack_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43OfflinePack_userId_deviceId_courseId_key" ON "A43OfflinePack"("userId", "deviceId", "courseId");

CREATE TABLE "A43SyncOp" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "opId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "clientAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'applied',
  "conflict" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43SyncOp_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43SyncOp_userId_opId_key" ON "A43SyncOp"("userId", "opId");
CREATE INDEX "A43SyncOp_userId_status_idx" ON "A43SyncOp"("userId", "status");

CREATE TABLE "A43PushSubscription" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43PushSubscription_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43PushSubscription_userId_endpoint_key" ON "A43PushSubscription"("userId", "endpoint");

CREATE TABLE "A43AssessmentSnapshot" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "answers" JSONB NOT NULL,
  "currentIndex" INTEGER NOT NULL DEFAULT 0,
  "remainingSeconds" INTEGER,
  "deviceId" TEXT NOT NULL,
  "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43AssessmentSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43AssessmentSnapshot_userId_assessmentId_key" ON "A43AssessmentSnapshot"("userId", "assessmentId");

CREATE TABLE "A43AppRelease" (
  "id" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "minSupported" TEXT NOT NULL,
  "notes" TEXT NOT NULL,
  "forced" BOOLEAN NOT NULL DEFAULT false,
  "publishedById" TEXT NOT NULL,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43AppRelease_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A43AppRelease_version_key" ON "A43AppRelease"("version");

CREATE TABLE "A43LessonActivity" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "spec" JSONB NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43LessonActivity_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43LessonActivity_lessonId_idx" ON "A43LessonActivity"("lessonId");

CREATE TABLE "A43ActivityAttempt" (
  "id" TEXT NOT NULL,
  "activityId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "maxScore" INTEGER NOT NULL,
  "response" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A43ActivityAttempt_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A43ActivityAttempt_activityId_userId_idx" ON "A43ActivityAttempt"("activityId", "userId");

