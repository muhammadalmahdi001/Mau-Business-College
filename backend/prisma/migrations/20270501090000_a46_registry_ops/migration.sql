CREATE TABLE "A46AiApproval" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'content',
  "code" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "contentRef" TEXT,
  "courseId" TEXT,
  "forUserId" TEXT,
  "title" TEXT NOT NULL,
  "draft" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "requestedById" TEXT NOT NULL,
  "reviewerId" TEXT,
  "note" TEXT,
  "disclosure" TEXT,
  "appliedRef" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "A46AiApproval_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46AiApproval_status_kind_idx" ON "A46AiApproval"("status", "kind");
CREATE INDEX "A46AiApproval_courseId_status_idx" ON "A46AiApproval"("courseId", "status");
CREATE INDEX "A46AiApproval_requestedById_idx" ON "A46AiApproval"("requestedById");

CREATE TABLE "A46AiGeneration" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT,
  "outcome" TEXT NOT NULL,
  "reason" TEXT,
  "promptChars" INTEGER NOT NULL DEFAULT 0,
  "responseChars" INTEGER NOT NULL DEFAULT 0,
  "problems" JSONB NOT NULL,
  "approvalId" TEXT,
  "sourcesUsed" INTEGER NOT NULL DEFAULT 0,
  "sourcesDropped" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46AiGeneration_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46AiGeneration_code_createdAt_idx" ON "A46AiGeneration"("code", "createdAt");
CREATE INDEX "A46AiGeneration_userId_createdAt_idx" ON "A46AiGeneration"("userId", "createdAt");

CREATE TABLE "A46AiContent" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "lang" TEXT NOT NULL DEFAULT 'en',
  "payload" JSONB NOT NULL,
  "approvalId" TEXT,
  "publishedById" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'published',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46AiContent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46AiContent_courseId_kind_status_idx" ON "A46AiContent"("courseId", "kind", "status");
CREATE INDEX "A46AiContent_approvalId_idx" ON "A46AiContent"("approvalId");

CREATE TABLE "A46AdaptiveState" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "topic" TEXT NOT NULL,
  "rating" DOUBLE PRECISION NOT NULL DEFAULT 1000,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "streak" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46AdaptiveState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46AdaptiveState_userId_courseId_topic_key" ON "A46AdaptiveState"("userId", "courseId", "topic");
CREATE INDEX "A46AdaptiveState_courseId_topic_idx" ON "A46AdaptiveState"("courseId", "topic");

CREATE TABLE "A46AiRecommendation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "itemType" TEXT NOT NULL,
  "itemRef" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "respondedAt" TIMESTAMP(3),
  CONSTRAINT "A46AiRecommendation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46AiRecommendation_userId_courseId_kind_itemType_itemRef_key" ON "A46AiRecommendation"("userId", "courseId", "kind", "itemType", "itemRef");
CREATE INDEX "A46AiRecommendation_userId_courseId_status_idx" ON "A46AiRecommendation"("userId", "courseId", "status");

CREATE TABLE "A46SearchLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "query" TEXT NOT NULL,
  "resultCount" INTEGER NOT NULL DEFAULT 0,
  "openedType" TEXT,
  "openedRef" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46SearchLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46SearchLog_courseId_createdAt_idx" ON "A46SearchLog"("courseId", "createdAt");
CREATE INDEX "A46SearchLog_userId_createdAt_idx" ON "A46SearchLog"("userId", "createdAt");

CREATE TABLE "A46ContentTag" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetRef" TEXT NOT NULL,
  "tag" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'rules',
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'suggested',
  "decidedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ContentTag_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46ContentTag_targetType_targetRef_tag_key" ON "A46ContentTag"("targetType", "targetRef", "tag");
CREATE INDEX "A46ContentTag_courseId_status_idx" ON "A46ContentTag"("courseId", "status");

CREATE TABLE "A46DuplicateFinding" (
  "id" TEXT NOT NULL,
  "courseId" TEXT,
  "aType" TEXT NOT NULL,
  "aRef" TEXT NOT NULL,
  "bType" TEXT NOT NULL,
  "bRef" TEXT NOT NULL,
  "similarity" DOUBLE PRECISION NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "decidedById" TEXT,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46DuplicateFinding_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46DuplicateFinding_aType_aRef_bType_bRef_key" ON "A46DuplicateFinding"("aType", "aRef", "bType", "bRef");
CREATE INDEX "A46DuplicateFinding_status_similarity_idx" ON "A46DuplicateFinding"("status", "similarity");

CREATE TABLE "A46ContentFinding" (
  "id" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "courseId" TEXT,
  "targetType" TEXT NOT NULL,
  "targetRef" TEXT NOT NULL,
  "rule" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'warning',
  "detail" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "resolvedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ContentFinding_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46ContentFinding_source_status_idx" ON "A46ContentFinding"("source", "status");
CREATE INDEX "A46ContentFinding_targetType_targetRef_idx" ON "A46ContentFinding"("targetType", "targetRef");

CREATE TABLE "A46ResourceMeta" (
  "id" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetRef" TEXT NOT NULL,
  "courseId" TEXT,
  "meta" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'suggested',
  "decidedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ResourceMeta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46ResourceMeta_targetType_targetRef_key" ON "A46ResourceMeta"("targetType", "targetRef");

CREATE TABLE "A46QuestionClass" (
  "id" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "bloom" TEXT NOT NULL,
  "difficulty" TEXT NOT NULL,
  "topic" TEXT,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "source" TEXT NOT NULL DEFAULT 'rules',
  "status" TEXT NOT NULL DEFAULT 'suggested',
  "decidedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46QuestionClass_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46QuestionClass_questionId_key" ON "A46QuestionClass"("questionId");
CREATE INDEX "A46QuestionClass_status_idx" ON "A46QuestionClass"("status");

CREATE TABLE "A46FairnessRun" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "courseId" TEXT,
  "metric" TEXT NOT NULL,
  "groupBy" TEXT NOT NULL,
  "result" JSONB NOT NULL,
  "verdict" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46FairnessRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46FairnessRun_scope_createdAt_idx" ON "A46FairnessRun"("scope", "createdAt");

CREATE TABLE "A46SupportReply" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "reply" TEXT NOT NULL,
  "sources" JSONB NOT NULL,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'drafted',
  "escalatedTo" TEXT,
  "reviewerId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46SupportReply_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46SupportReply_userId_createdAt_idx" ON "A46SupportReply"("userId", "createdAt");
CREATE INDEX "A46SupportReply_status_idx" ON "A46SupportReply"("status");

CREATE TABLE "A46FaqSearch" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "query" TEXT NOT NULL,
  "lang" TEXT NOT NULL DEFAULT 'en',
  "hits" INTEGER NOT NULL DEFAULT 0,
  "topArticleId" TEXT,
  "helpful" BOOLEAN,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46FaqSearch_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46FaqSearch_createdAt_idx" ON "A46FaqSearch"("createdAt");

CREATE TABLE "A46Transcript" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "mediaRef" TEXT NOT NULL,
  "lang" TEXT NOT NULL DEFAULT 'en',
  "segments" JSONB NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'provider',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "reviewedById" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46Transcript_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46Transcript_courseId_mediaRef_idx" ON "A46Transcript"("courseId", "mediaRef");

CREATE TABLE "A46Caption" (
  "id" TEXT NOT NULL,
  "transcriptId" TEXT NOT NULL,
  "format" TEXT NOT NULL DEFAULT 'vtt',
  "lang" TEXT NOT NULL DEFAULT 'en',
  "body" TEXT NOT NULL,
  "wordsPerMinute" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "problems" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46Caption_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46Caption_transcriptId_idx" ON "A46Caption"("transcriptId");

CREATE TABLE "A46LanguagePref" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "lang" TEXT NOT NULL DEFAULT 'en',
  "secondary" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46LanguagePref_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46LanguagePref_userId_key" ON "A46LanguagePref"("userId");

CREATE TABLE "A46EvidenceBundle" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "bundle" JSONB NOT NULL,
  "verdict" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46EvidenceBundle_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46EvidenceBundle_studentId_competencyId_idx" ON "A46EvidenceBundle"("studentId", "competencyId");

CREATE TABLE "A46CoverageRun" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "result" JSONB NOT NULL,
  "coveragePct" DOUBLE PRECISION NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46CoverageRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46CoverageRun_courseId_createdAt_idx" ON "A46CoverageRun"("courseId", "createdAt");

CREATE TABLE "A46AltExplanation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "topic" TEXT NOT NULL,
  "style" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "helpful" BOOLEAN,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46AltExplanation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46AltExplanation_userId_courseId_topic_idx" ON "A46AltExplanation"("userId", "courseId", "topic");

CREATE TABLE "A46ProctorPolicy" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "captureVideo" BOOLEAN NOT NULL DEFAULT false,
  "captureAudio" BOOLEAN NOT NULL DEFAULT false,
  "captureScreen" BOOLEAN NOT NULL DEFAULT false,
  "captureKeystrokes" BOOLEAN NOT NULL DEFAULT false,
  "required" BOOLEAN NOT NULL DEFAULT false,
  "allowedBrowsers" JSONB NOT NULL,
  "browserKeys" JSONB NOT NULL,
  "retentionDays" INTEGER NOT NULL DEFAULT 30,
  "viewerRoles" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ProctorPolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46ProctorPolicy_assessmentId_key" ON "A46ProctorPolicy"("assessmentId");

CREATE TABLE "A46ProctorConsentText" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "body" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ProctorConsentText_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46ProctorConsentText_assessmentId_version_key" ON "A46ProctorConsentText"("assessmentId", "version");

CREATE TABLE "A46ProctorConsent" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ipAddress" TEXT,
  "withdrawnAt" TIMESTAMP(3),
  CONSTRAINT "A46ProctorConsent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46ProctorConsent_userId_assessmentId_version_key" ON "A46ProctorConsent"("userId", "assessmentId", "version");
CREATE INDEX "A46ProctorConsent_assessmentId_idx" ON "A46ProctorConsent"("assessmentId");

CREATE TABLE "A46ProctorSession" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "jti" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'issued',
  "browserOk" BOOLEAN,
  "browserName" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "launchedAt" TIMESTAMP(3),
  "resultAt" TIMESTAMP(3),
  "result" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ProctorSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46ProctorSession_jti_key" ON "A46ProctorSession"("jti");
CREATE INDEX "A46ProctorSession_assessmentId_userId_idx" ON "A46ProctorSession"("assessmentId", "userId");

CREATE TABLE "A46ProctorViewLog" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "allowed" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ProctorViewLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46ProctorViewLog_sessionId_idx" ON "A46ProctorViewLog"("sessionId");

CREATE TABLE "A46ProctorAlt" (
  "id" TEXT NOT NULL,
  "assessmentId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "deciderId" TEXT,
  "decisionNote" TEXT,
  "arrangement" JSONB,
  "accommodationId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "A46ProctorAlt_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46ProctorAlt_assessmentId_status_idx" ON "A46ProctorAlt"("assessmentId", "status");
CREATE INDEX "A46ProctorAlt_userId_idx" ON "A46ProctorAlt"("userId");

CREATE TABLE "A46LtiTool" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "loginUrl" TEXT NOT NULL,
  "redirectUris" JSONB NOT NULL,
  "jwksUrl" TEXT,
  "publicKeyPem" TEXT,
  "deploymentId" TEXT NOT NULL DEFAULT '1',
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46LtiTool_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46LtiTool_clientId_key" ON "A46LtiTool"("clientId");

CREATE TABLE "A46LtiKey" (
  "id" TEXT NOT NULL,
  "kid" TEXT NOT NULL,
  "publicPem" TEXT NOT NULL,
  "privatePem" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46LtiKey_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46LtiKey_kid_key" ON "A46LtiKey"("kid");

CREATE TABLE "A46LtiLaunch" (
  "id" TEXT NOT NULL,
  "toolId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT,
  "state" TEXT NOT NULL,
  "nonce" TEXT NOT NULL,
  "messageType" TEXT NOT NULL DEFAULT 'LtiResourceLinkRequest',
  "status" TEXT NOT NULL DEFAULT 'started',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46LtiLaunch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46LtiLaunch_state_key" ON "A46LtiLaunch"("state");
CREATE INDEX "A46LtiLaunch_toolId_userId_idx" ON "A46LtiLaunch"("toolId", "userId");

CREATE TABLE "A46PackageJob" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "unitId" TEXT,
  "courseId" TEXT,
  "userId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'done',
  "counts" JSONB NOT NULL,
  "problems" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46PackageJob_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46PackageJob_kind_createdAt_idx" ON "A46PackageJob"("kind", "createdAt");

CREATE TABLE "A46ToolRegistry" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "standard" TEXT NOT NULL,
  "version" TEXT,
  "launchUrl" TEXT NOT NULL,
  "endpointUrl" TEXT,
  "authMode" TEXT NOT NULL DEFAULT 'none',
  "courseIds" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "notes" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ToolRegistry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46ToolRegistry_standard_status_idx" ON "A46ToolRegistry"("standard", "status");

CREATE TABLE "A46ToolLaunchLog" (
  "id" TEXT NOT NULL,
  "toolId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT,
  "outcome" TEXT NOT NULL,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ToolLaunchLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46ToolLaunchLog_toolId_createdAt_idx" ON "A46ToolLaunchLog"("toolId", "createdAt");

CREATE TABLE "A46ExtAssessSource" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "secretHash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ExtAssessSource_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46ExtAssessSource_name_key" ON "A46ExtAssessSource"("name");

CREATE TABLE "A46ExtAssessResult" (
  "id" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "studentRef" TEXT NOT NULL,
  "unitId" TEXT,
  "score" DOUBLE PRECISION NOT NULL,
  "maxScore" DOUBLE PRECISION NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'received',
  "payload" JSONB NOT NULL,
  "reviewedById" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46ExtAssessResult_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46ExtAssessResult_sourceId_externalId_key" ON "A46ExtAssessResult"("sourceId", "externalId");
CREATE INDEX "A46ExtAssessResult_status_idx" ON "A46ExtAssessResult"("status");

CREATE TABLE "A46LabProvider" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "launchUrl" TEXT NOT NULL,
  "secretEnv" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46LabProvider_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46LabProvider_name_key" ON "A46LabProvider"("name");

CREATE TABLE "A46LabSession" (
  "id" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT,
  "labRef" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'launched',
  "jti" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  "result" JSONB,
  CONSTRAINT "A46LabSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A46LabSession_jti_key" ON "A46LabSession"("jti");
CREATE INDEX "A46LabSession_userId_status_idx" ON "A46LabSession"("userId", "status");

CREATE TABLE "A46UatResult" (
  "id" TEXT NOT NULL,
  "scenarioId" TEXT NOT NULL,
  "testerId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A46UatResult_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A46UatResult_scenarioId_createdAt_idx" ON "A46UatResult"("scenarioId", "createdAt");

