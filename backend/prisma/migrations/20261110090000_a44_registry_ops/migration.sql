CREATE TABLE "A44Topic" (
  "id" TEXT NOT NULL,
  "forumId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "prompt" TEXT,
  "kind" TEXT NOT NULL DEFAULT 'topic',
  "createdById" TEXT NOT NULL,
  "pinned" BOOLEAN NOT NULL DEFAULT false,
  "locked" BOOLEAN NOT NULL DEFAULT false,
  "restrictedTo" JSONB NOT NULL,
  "anonymousMode" TEXT NOT NULL DEFAULT 'off',
  "graded" BOOLEAN NOT NULL DEFAULT false,
  "gradeMax" INTEGER NOT NULL DEFAULT 100,
  "dueAt" TIMESTAMP(3),
  "rubric" JSONB NOT NULL,
  "retentionDays" INTEGER,
  "retentionAction" TEXT NOT NULL DEFAULT 'archive',
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44Topic_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44Topic_forumId_idx" ON "A44Topic"("forumId");
CREATE INDEX "A44Topic_courseId_kind_idx" ON "A44Topic"("courseId", "kind");

CREATE TABLE "A44PostMeta" (
  "id" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "topicId" TEXT,
  "anonymous" BOOLEAN NOT NULL DEFAULT false,
  "alias" TEXT,
  "editCount" INTEGER NOT NULL DEFAULT 0,
  "editedAt" TIMESTAMP(3),
  "hidden" BOOLEAN NOT NULL DEFAULT false,
  "hiddenReason" TEXT,
  "hiddenById" TEXT,
  "searchText" TEXT,
  CONSTRAINT "A44PostMeta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44PostMeta_postId_key" ON "A44PostMeta"("postId");
CREATE INDEX "A44PostMeta_topicId_idx" ON "A44PostMeta"("topicId");

CREATE TABLE "A44PostRevision" (
  "id" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "body" TEXT NOT NULL,
  "editorId" TEXT NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44PostRevision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44PostRevision_postId_version_key" ON "A44PostRevision"("postId", "version");

CREATE TABLE "A44PostAttachment" (
  "id" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "uploaderId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "bytes" INTEGER NOT NULL,
  "url" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44PostAttachment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44PostAttachment_postId_idx" ON "A44PostAttachment"("postId");

CREATE TABLE "A44TopicSubscription" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "topicId" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'all',
  "lastDigestAt" TIMESTAMP(3),
  CONSTRAINT "A44TopicSubscription_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44TopicSubscription_userId_topicId_key" ON "A44TopicSubscription"("userId", "topicId");
CREATE INDEX "A44TopicSubscription_topicId_idx" ON "A44TopicSubscription"("topicId");

CREATE TABLE "A44DiscussionGrade" (
  "id" TEXT NOT NULL,
  "topicId" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "score" DOUBLE PRECISION NOT NULL,
  "rubricScores" JSONB NOT NULL,
  "feedback" TEXT,
  "graderId" TEXT NOT NULL,
  "gradedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44DiscussionGrade_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44DiscussionGrade_topicId_studentUserId_key" ON "A44DiscussionGrade"("topicId", "studentUserId");

CREATE TABLE "A44CaseReport" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'post',
  "courseId" TEXT,
  "subjectType" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "reporterId" TEXT NOT NULL,
  "anonymousReporter" BOOLEAN NOT NULL DEFAULT false,
  "category" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'normal',
  "detail" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "assigneeId" TEXT,
  "escalationLevel" INTEGER NOT NULL DEFAULT 0,
  "escalatedAt" TIMESTAMP(3),
  "resolution" TEXT,
  "resolvedById" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44CaseReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44CaseReport_kind_status_idx" ON "A44CaseReport"("kind", "status");
CREATE INDEX "A44CaseReport_subjectType_subjectId_idx" ON "A44CaseReport"("subjectType", "subjectId");
CREATE INDEX "A44CaseReport_courseId_status_idx" ON "A44CaseReport"("courseId", "status");

CREATE TABLE "A44Guideline" (
  "id" TEXT NOT NULL,
  "courseId" TEXT,
  "version" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44Guideline_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44Guideline_courseId_active_idx" ON "A44Guideline"("courseId", "active");

CREATE TABLE "A44GuidelineAck" (
  "id" TEXT NOT NULL,
  "guidelineId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "ackedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44GuidelineAck_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44GuidelineAck_guidelineId_userId_key" ON "A44GuidelineAck"("guidelineId", "userId");

CREATE TABLE "A44PeerRubric" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "topicId" TEXT,
  "title" TEXT NOT NULL,
  "criteria" JSONB NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44PeerRubric_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44PeerRubric_courseId_idx" ON "A44PeerRubric"("courseId");

CREATE TABLE "A44PeerFeedback" (
  "id" TEXT NOT NULL,
  "rubricId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "revieweeId" TEXT NOT NULL,
  "scores" JSONB NOT NULL,
  "comment" TEXT,
  "total" DOUBLE PRECISION NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44PeerFeedback_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44PeerFeedback_rubricId_reviewerId_revieweeId_key" ON "A44PeerFeedback"("rubricId", "reviewerId", "revieweeId");

CREATE TABLE "A44Group" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'group',
  "name" TEXT NOT NULL,
  "description" TEXT,
  "maxMembers" INTEGER NOT NULL DEFAULT 8,
  "status" TEXT NOT NULL DEFAULT 'open',
  "createdById" TEXT NOT NULL,
  "assignmentId" TEXT,
  "archivedAt" TIMESTAMP(3),
  "archiveReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44Group_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44Group_courseId_kind_idx" ON "A44Group"("courseId", "kind");
CREATE INDEX "A44Group_status_idx" ON "A44Group"("status");

CREATE TABLE "A44GroupMember" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'member',
  "status" TEXT NOT NULL DEFAULT 'active',
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt" TIMESTAMP(3),
  CONSTRAINT "A44GroupMember_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44GroupMember_groupId_userId_key" ON "A44GroupMember"("groupId", "userId");
CREATE INDEX "A44GroupMember_userId_idx" ON "A44GroupMember"("userId");

CREATE TABLE "A44GroupPost" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44GroupPost_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44GroupPost_groupId_idx" ON "A44GroupPost"("groupId");

CREATE TABLE "A44Contribution" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "units" INTEGER NOT NULL DEFAULT 1,
  "note" TEXT,
  "refId" TEXT,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44Contribution_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44Contribution_groupId_userId_idx" ON "A44Contribution"("groupId", "userId");

CREATE TABLE "A44WorkItem" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'task',
  "title" TEXT NOT NULL,
  "body" TEXT,
  "url" TEXT,
  "status" TEXT NOT NULL DEFAULT 'todo',
  "assigneeId" TEXT,
  "dueAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44WorkItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44WorkItem_groupId_kind_idx" ON "A44WorkItem"("groupId", "kind");

CREATE TABLE "A44Idea" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "cluster" TEXT,
  "votes" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44Idea_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44Idea_groupId_idx" ON "A44Idea"("groupId");

CREATE TABLE "A44IdeaVote" (
  "id" TEXT NOT NULL,
  "ideaId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  CONSTRAINT "A44IdeaVote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44IdeaVote_ideaId_userId_key" ON "A44IdeaVote"("ideaId", "userId");

CREATE TABLE "A44TeamActivity" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "phases" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44TeamActivity_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44TeamActivity_courseId_idx" ON "A44TeamActivity"("courseId");

CREATE TABLE "A44TeamScore" (
  "id" TEXT NOT NULL,
  "activityId" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "userId" TEXT,
  "phase" TEXT NOT NULL,
  "score" DOUBLE PRECISION NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44TeamScore_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44TeamScore_activityId_phase_idx" ON "A44TeamScore"("activityId", "phase");

CREATE TABLE "A44GroupAssignmentLink" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "submittedById" TEXT,
  "submissionRef" TEXT,
  "shares" JSONB NOT NULL,
  "submittedAt" TIMESTAMP(3),
  CONSTRAINT "A44GroupAssignmentLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44GroupAssignmentLink_groupId_assignmentId_key" ON "A44GroupAssignmentLink"("groupId", "assignmentId");

CREATE TABLE "A44Extension" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "manifest" JSONB NOT NULL,
  "permissions" JSONB NOT NULL,
  "config" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'registered',
  "reviewVerdict" TEXT,
  "reviewNotes" JSONB NOT NULL,
  "reviewedById" TEXT,
  "approvedById" TEXT,
  "installedAt" TIMESTAMP(3),
  "removedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44Extension_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44Extension_key_key" ON "A44Extension"("key");
CREATE INDEX "A44Extension_status_idx" ON "A44Extension"("status");

CREATE TABLE "A44ExtensionEvent" (
  "id" TEXT NOT NULL,
  "extensionKey" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorId" TEXT,
  "detail" JSONB NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44ExtensionEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44ExtensionEvent_extensionKey_at_idx" ON "A44ExtensionEvent"("extensionKey", "at");

CREATE TABLE "A44Integration" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "endpoint" TEXT,
  "authMode" TEXT NOT NULL DEFAULT 'none',
  "scopes" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "lastCheckAt" TIMESTAMP(3),
  "lastCheckOk" BOOLEAN,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44Integration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44Integration_key_key" ON "A44Integration"("key");

CREATE TABLE "A44ActivityType" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "fields" JSONB NOT NULL,
  "scoring" TEXT NOT NULL DEFAULT 'none',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44ActivityType_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44ActivityType_key_key" ON "A44ActivityType"("key");

CREATE TABLE "A44ReportDef" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "columns" JSONB NOT NULL,
  "filters" JSONB NOT NULL,
  "sortBy" TEXT,
  "ownerId" TEXT NOT NULL,
  "shared" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44ReportDef_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44ReportDef_ownerId_idx" ON "A44ReportDef"("ownerId");

CREATE TABLE "A44Template" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'course',
  "name" TEXT NOT NULL,
  "body" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44Template_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44Template_kind_active_idx" ON "A44Template"("kind", "active");

CREATE TABLE "A44GradingScale" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "bands" JSONB NOT NULL,
  "passMark" DOUBLE PRECISION NOT NULL DEFAULT 50,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44GradingScale_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44GradingScale_name_key" ON "A44GradingScale"("name");

CREATE TABLE "A44PolicyValue" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "scope" TEXT NOT NULL DEFAULT 'global',
  "scopeId" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44PolicyValue_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44PolicyValue_key_scope_scopeId_key" ON "A44PolicyValue"("key", "scope", "scopeId");

CREATE TABLE "A44MetaField" (
  "id" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'text',
  "options" JSONB NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44MetaField_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44MetaField_entity_key_key" ON "A44MetaField"("entity", "key");

CREATE TABLE "A44MetaValue" (
  "id" TEXT NOT NULL,
  "fieldId" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44MetaValue_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44MetaValue_fieldId_entityId_key" ON "A44MetaValue"("fieldId", "entityId");

CREATE TABLE "A44NotifTemplate" (
  "id" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "locale" TEXT NOT NULL DEFAULT 'en',
  "subject" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44NotifTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44NotifTemplate_event_locale_key" ON "A44NotifTemplate"("event", "locale");

CREATE TABLE "A44Locale" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "rtl" BOOLEAN NOT NULL DEFAULT false,
  "decimal" TEXT NOT NULL DEFAULT '.',
  "currency" TEXT NOT NULL DEFAULT 'KES',
  "dateFormat" TEXT NOT NULL DEFAULT 'dd/MM/yyyy',
  "status" TEXT NOT NULL DEFAULT 'planned',
  "coverage" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44Locale_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44Locale_code_key" ON "A44Locale"("code");

CREATE TABLE "A44Sandbox" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "keyHash" TEXT NOT NULL,
  "seed" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44Sandbox_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44Sandbox_ownerId_idx" ON "A44Sandbox"("ownerId");

CREATE TABLE "A44ErrorEvent" (
  "id" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "route" TEXT,
  "stack" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "count" INTEGER NOT NULL DEFAULT 1,
  "firstSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44ErrorEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44ErrorEvent_fingerprint_key" ON "A44ErrorEvent"("fingerprint");
CREATE INDEX "A44ErrorEvent_status_lastSeen_idx" ON "A44ErrorEvent"("status", "lastSeen");

CREATE TABLE "A44Release" (
  "id" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "commit" TEXT,
  "notes" JSONB NOT NULL,
  "migrations" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'live',
  "deployedById" TEXT,
  "deployedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "rolledBackAt" TIMESTAMP(3),
  "rollbackReason" TEXT,
  CONSTRAINT "A44Release_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44Release_deployedAt_idx" ON "A44Release"("deployedAt");

CREATE TABLE "A44ApiHour" (
  "id" TEXT NOT NULL,
  "route" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "hour" TEXT NOT NULL,
  "calls" INTEGER NOT NULL DEFAULT 0,
  "errors" INTEGER NOT NULL DEFAULT 0,
  "slow" INTEGER NOT NULL DEFAULT 0,
  "totalMs" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "A44ApiHour_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44ApiHour_route_method_hour_key" ON "A44ApiHour"("route", "method", "hour");
CREATE INDEX "A44ApiHour_hour_idx" ON "A44ApiHour"("hour");

CREATE TABLE "A44MobileDevice" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "appVersion" TEXT,
  "integrityFlags" JSONB NOT NULL,
  "trusted" BOOLEAN NOT NULL DEFAULT true,
  "kdfSalt" TEXT NOT NULL,
  "lockTimeoutSec" INTEGER NOT NULL DEFAULT 300,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "wipeRequestedAt" TIMESTAMP(3),
  "wipeConfirmedAt" TIMESTAMP(3),
  CONSTRAINT "A44MobileDevice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44MobileDevice_userId_deviceId_key" ON "A44MobileDevice"("userId", "deviceId");
CREATE INDEX "A44MobileDevice_userId_idx" ON "A44MobileDevice"("userId");

CREATE TABLE "A44ClientProbe" (
  "id" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "browser" TEXT NOT NULL,
  "browserMajor" INTEGER NOT NULL,
  "features" JSONB NOT NULL,
  "verdict" TEXT NOT NULL,
  "missing" JSONB NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "A44ClientProbe_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "A44ClientProbe_verdict_at_idx" ON "A44ClientProbe"("verdict", "at");

CREATE TABLE "A44MobileDay" (
  "id" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "bucket" TEXT NOT NULL DEFAULT 'all',
  "count" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "A44MobileDay_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "A44MobileDay_day_event_platform_bucket_key" ON "A44MobileDay"("day", "event", "platform", "bucket");

