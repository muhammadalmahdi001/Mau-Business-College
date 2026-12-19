CREATE TABLE "FileMeta" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "title" TEXT,
  "description" TEXT,
  "category" TEXT NOT NULL DEFAULT 'other',
  "tags" JSONB,
  "sensitivity" TEXT NOT NULL DEFAULT 'normal',
  "folderId" TEXT,
  "retentionKey" TEXT,
  "retainUntil" TIMESTAMP(3),
  "scanStatus" TEXT NOT NULL DEFAULT 'pending',
  "archivedAt" TIMESTAMP(3),
  "deletedAt" TIMESTAMP(3),
  "deletedById" TEXT,
  "purgeAfter" TIMESTAMP(3),
  "versionNo" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileMeta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FileMeta_assetId_key" ON "FileMeta"("assetId");
CREATE INDEX "FileMeta_folderId_idx" ON "FileMeta"("folderId");
CREATE INDEX "FileMeta_category_idx" ON "FileMeta"("category");
CREATE INDEX "FileMeta_deletedAt_idx" ON "FileMeta"("deletedAt");

CREATE TABLE "FileFolder" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "parentId" TEXT,
  "ownerUserId" TEXT NOT NULL,
  "courseId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileFolder_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FileFolder_parentId_idx" ON "FileFolder"("parentId");
CREATE INDEX "FileFolder_ownerUserId_idx" ON "FileFolder"("ownerUserId");

CREATE TABLE "FileVersion" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "versionNo" INTEGER NOT NULL,
  "storageKey" TEXT NOT NULL,
  "sha256" TEXT,
  "sizeBytes" INTEGER NOT NULL,
  "originalName" TEXT NOT NULL,
  "reason" TEXT,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FileVersion_assetId_versionNo_key" ON "FileVersion"("assetId", "versionNo");
CREATE INDEX "FileVersion_assetId_idx" ON "FileVersion"("assetId");

CREATE TABLE "FileQuotaRule" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "scopeId" TEXT,
  "maxMb" INTEGER NOT NULL,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileQuotaRule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FileQuotaRule_scope_scopeId_idx" ON "FileQuotaRule"("scope", "scopeId");

CREATE TABLE "FileScan" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "engine" TEXT NOT NULL,
  "verdict" TEXT NOT NULL,
  "signature" TEXT,
  "detail" TEXT,
  "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileScan_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FileScan_assetId_idx" ON "FileScan"("assetId");
CREATE INDEX "FileScan_verdict_idx" ON "FileScan"("verdict");

CREATE TABLE "FileDeletionRequest" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileDeletionRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FileDeletionRequest_assetId_idx" ON "FileDeletionRequest"("assetId");
CREATE INDEX "FileDeletionRequest_status_createdAt_idx" ON "FileDeletionRequest"("status", "createdAt");

CREATE TABLE "FileAccessLog" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "userId" TEXT,
  "action" TEXT NOT NULL,
  "allowed" BOOLEAN NOT NULL DEFAULT true,
  "reason" TEXT,
  "ip" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileAccessLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FileAccessLog_assetId_createdAt_idx" ON "FileAccessLog"("assetId", "createdAt");
CREATE INDEX "FileAccessLog_userId_createdAt_idx" ON "FileAccessLog"("userId", "createdAt");

CREATE TABLE "FileIntegrityCheck" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "expectedSha" TEXT NOT NULL,
  "actualSha" TEXT,
  "ok" BOOLEAN NOT NULL,
  "detail" TEXT,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileIntegrityCheck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FileIntegrityCheck_assetId_checkedAt_idx" ON "FileIntegrityCheck"("assetId", "checkedAt");
CREATE INDEX "FileIntegrityCheck_ok_idx" ON "FileIntegrityCheck"("ok");

CREATE TABLE "FileRetentionPolicy" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "category" TEXT,
  "retainDays" INTEGER NOT NULL,
  "action" TEXT NOT NULL DEFAULT 'archive',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileRetentionPolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FileRetentionPolicy_key_key" ON "FileRetentionPolicy"("key");

CREATE TABLE "LibraryResourceMeta" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "edition" TEXT,
  "publicationDate" TIMESTAMP(3),
  "isbn" TEXT,
  "doi" TEXT,
  "handle" TEXT,
  "availability" TEXT NOT NULL DEFAULT 'unknown',
  "lastCheckedAt" TIMESTAMP(3),
  "lastStatusCode" INTEGER,
  "approvalStatus" TEXT NOT NULL DEFAULT 'approved',
  "qaReviewId" TEXT,
  "downloadPolicy" TEXT NOT NULL DEFAULT 'allowed',
  "licenceHolder" TEXT,
  "licenceNotice" TEXT,
  "licenceExpiresAt" TIMESTAMP(3),
  "versionNo" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryResourceMeta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LibraryResourceMeta_resourceId_key" ON "LibraryResourceMeta"("resourceId");
CREATE INDEX "LibraryResourceMeta_isbn_idx" ON "LibraryResourceMeta"("isbn");
CREATE INDEX "LibraryResourceMeta_doi_idx" ON "LibraryResourceMeta"("doi");
CREATE INDEX "LibraryResourceMeta_approvalStatus_idx" ON "LibraryResourceMeta"("approvalStatus");

CREATE TABLE "LibraryCitationConfig" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "scopeId" TEXT,
  "style" TEXT NOT NULL,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryCitationConfig_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LibraryCitationConfig_scope_scopeId_idx" ON "LibraryCitationConfig"("scope", "scopeId");

CREATE TABLE "CourseReadingList" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseReadingList_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CourseReadingList_courseId_idx" ON "CourseReadingList"("courseId");

CREATE TABLE "CourseReadingItem" (
  "id" TEXT NOT NULL,
  "listId" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'recommended',
  "weekNo" INTEGER,
  "note" TEXT,
  "recommendedById" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseReadingItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CourseReadingItem_listId_resourceId_key" ON "CourseReadingItem"("listId", "resourceId");
CREATE INDEX "CourseReadingItem_listId_idx" ON "CourseReadingItem"("listId");
CREATE INDEX "CourseReadingItem_resourceId_idx" ON "CourseReadingItem"("resourceId");

CREATE TABLE "ReadingProgress" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "percent" INTEGER NOT NULL DEFAULT 0,
  "lastPage" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'not_started',
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReadingProgress_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReadingProgress_userId_resourceId_key" ON "ReadingProgress"("userId", "resourceId");
CREATE INDEX "ReadingProgress_resourceId_idx" ON "ReadingProgress"("resourceId");

CREATE TABLE "LibraryGrantExpiry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT,
  "grantedById" TEXT NOT NULL,
  "warnedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryGrantExpiry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LibraryGrantExpiry_expiresAt_idx" ON "LibraryGrantExpiry"("expiresAt");
CREATE INDEX "LibraryGrantExpiry_userId_resourceId_idx" ON "LibraryGrantExpiry"("userId", "resourceId");

CREATE TABLE "LibraryAlternative" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "language" TEXT,
  "url" TEXT,
  "mediaAssetId" TEXT,
  "note" TEXT,
  "addedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryAlternative_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LibraryAlternative_resourceId_idx" ON "LibraryAlternative"("resourceId");

CREATE TABLE "LibraryResourceVersion" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "versionNo" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "note" TEXT,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryResourceVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LibraryResourceVersion_resourceId_versionNo_key" ON "LibraryResourceVersion"("resourceId", "versionNo");

CREATE TABLE "LibrarySubscription" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "resourceId" TEXT,
  "subject" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibrarySubscription_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LibrarySubscription_userId_idx" ON "LibrarySubscription"("userId");
CREATE INDEX "LibrarySubscription_resourceId_idx" ON "LibrarySubscription"("resourceId");
CREATE INDEX "LibrarySubscription_subject_idx" ON "LibrarySubscription"("subject");

CREATE TABLE "ResourceOutcomeMap" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "outcomeId" TEXT NOT NULL,
  "strength" TEXT NOT NULL DEFAULT 'supporting',
  "mappedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ResourceOutcomeMap_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ResourceOutcomeMap_resourceId_outcomeId_key" ON "ResourceOutcomeMap"("resourceId", "outcomeId");
CREATE INDEX "ResourceOutcomeMap_outcomeId_idx" ON "ResourceOutcomeMap"("outcomeId");

CREATE TABLE "LibraryProvider" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "baseUrl" TEXT NOT NULL,
  "secretEnv" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "lastSyncAt" TIMESTAMP(3),
  "lastStatus" TEXT,
  "updatedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryProvider_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LibraryProvider_kind_idx" ON "LibraryProvider"("kind");

CREATE TABLE "UserSession" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "deviceLabel" TEXT,
  "ip" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "revokedReason" TEXT,
  CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "UserSession_userId_revokedAt_idx" ON "UserSession"("userId", "revokedAt");

CREATE TABLE "EmailVerification" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailVerification_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EmailVerification_tokenHash_key" ON "EmailVerification"("tokenHash");
CREATE INDEX "EmailVerification_userId_idx" ON "EmailVerification"("userId");

CREATE TABLE "PhoneVerification" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PhoneVerification_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PhoneVerification_userId_createdAt_idx" ON "PhoneVerification"("userId", "createdAt");

CREATE TABLE "UserMfa" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "secretEnc" TEXT NOT NULL,
  "confirmedAt" TIMESTAMP(3),
  "recoveryHashes" JSONB NOT NULL,
  "lastStep" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserMfa_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserMfa_userId_key" ON "UserMfa"("userId");

CREATE TABLE "MfaChallenge" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MfaChallenge_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MfaChallenge_tokenHash_key" ON "MfaChallenge"("tokenHash");
CREATE INDEX "MfaChallenge_userId_idx" ON "MfaChallenge"("userId");

CREATE TABLE "TempAccount" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "extensions" INTEGER NOT NULL DEFAULT 0,
  "warnedAt" TIMESTAMP(3),
  "expiredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TempAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TempAccount_userId_key" ON "TempAccount"("userId");
CREATE INDEX "TempAccount_expiresAt_idx" ON "TempAccount"("expiresAt");

CREATE TABLE "LoginNotificationSetting" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "onNewDevice" BOOLEAN NOT NULL DEFAULT true,
  "onEveryLogin" BOOLEAN NOT NULL DEFAULT false,
  "onFailedAttempts" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoginNotificationSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LoginNotificationSetting_userId_key" ON "LoginNotificationSetting"("userId");

CREATE TABLE "ProfileVisibility" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "level" TEXT NOT NULL DEFAULT 'my_courses',
  "showEmail" BOOLEAN NOT NULL DEFAULT false,
  "showPhone" BOOLEAN NOT NULL DEFAULT false,
  "showPhoto" BOOLEAN NOT NULL DEFAULT true,
  "showLastSeen" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProfileVisibility_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProfileVisibility_userId_key" ON "ProfileVisibility"("userId");

CREATE TABLE "AccountArchive" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "archivedById" TEXT NOT NULL,
  "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "restoredAt" TIMESTAMP(3),
  "restoredById" TEXT,
  CONSTRAINT "AccountArchive_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AccountArchive_userId_idx" ON "AccountArchive"("userId");

CREATE TABLE "AdminDelegation" (
  "id" TEXT NOT NULL,
  "delegatorId" TEXT NOT NULL,
  "delegateId" TEXT NOT NULL,
  "actions" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminDelegation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AdminDelegation_delegateId_revokedAt_idx" ON "AdminDelegation"("delegateId", "revokedAt");
CREATE INDEX "AdminDelegation_delegatorId_idx" ON "AdminDelegation"("delegatorId");

CREATE TABLE "RecoveryRequest" (
  "id" TEXT NOT NULL,
  "targetUserId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "checks" JSONB NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "approvedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecoveryRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RecoveryRequest_targetUserId_idx" ON "RecoveryRequest"("targetUserId");
CREATE INDEX "RecoveryRequest_status_idx" ON "RecoveryRequest"("status");

CREATE TABLE "KeyRegisterEntry" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "rotateEveryDays" INTEGER NOT NULL DEFAULT 90,
  "lastRotatedAt" TIMESTAMP(3) NOT NULL,
  "nextDueAt" TIMESTAMP(3) NOT NULL,
  "ownerId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "dueAlertedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "KeyRegisterEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "KeyRegisterEntry_name_key" ON "KeyRegisterEntry"("name");
CREATE INDEX "KeyRegisterEntry_nextDueAt_idx" ON "KeyRegisterEntry"("nextDueAt");

CREATE TABLE "ScanReport" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "tool" TEXT NOT NULL,
  "reportHash" TEXT NOT NULL,
  "findingsTotal" INTEGER NOT NULL DEFAULT 0,
  "newFindings" INTEGER NOT NULL DEFAULT 0,
  "skipped" INTEGER NOT NULL DEFAULT 0,
  "importedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ScanReport_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ScanReport_reportHash_key" ON "ScanReport"("reportHash");
CREATE INDEX "ScanReport_kind_createdAt_idx" ON "ScanReport"("kind", "createdAt");

CREATE TABLE "PenTestEngagement" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "vendor" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "startsOn" TIMESTAMP(3) NOT NULL,
  "endsOn" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'planned',
  "summary" TEXT,
  "findingsCount" INTEGER NOT NULL DEFAULT 0,
  "retestDueAt" TIMESTAMP(3),
  "retestedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PenTestEngagement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PenTestEngagement_status_idx" ON "PenTestEngagement"("status");

CREATE TABLE "BackupRecord" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "takenAt" TIMESTAMP(3) NOT NULL,
  "location" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL DEFAULT 0,
  "sha256" TEXT NOT NULL,
  "encrypted" BOOLEAN NOT NULL DEFAULT false,
  "offsite" BOOLEAN NOT NULL DEFAULT false,
  "verifiedAt" TIMESTAMP(3),
  "verifiedChecksum" BOOLEAN,
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BackupRecord_takenAt_idx" ON "BackupRecord"("takenAt");

CREATE TABLE "PrivacyAssessment" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "systemName" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "dataCategories" JSONB NOT NULL,
  "specialCategory" BOOLEAN NOT NULL DEFAULT false,
  "risks" JSONB NOT NULL,
  "score" INTEGER NOT NULL DEFAULT 0,
  "level" TEXT NOT NULL DEFAULT 'low',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "submittedById" TEXT NOT NULL,
  "decidedById" TEXT,
  "decisionNote" TEXT,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrivacyAssessment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PrivacyAssessment_status_idx" ON "PrivacyAssessment"("status");

CREATE TABLE "BreachNotification" (
  "id" TEXT NOT NULL,
  "incidentId" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "recipients" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "draftedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BreachNotification_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BreachNotification_incidentId_idx" ON "BreachNotification"("incidentId");

CREATE TABLE "ProcessorRecord" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "service" TEXT NOT NULL,
  "dataCategories" JSONB NOT NULL,
  "country" TEXT NOT NULL,
  "contactEmail" TEXT,
  "dpaSignedOn" TIMESTAMP(3),
  "dpaExpiresOn" TIMESTAMP(3),
  "riskTier" TEXT NOT NULL DEFAULT 'medium',
  "status" TEXT NOT NULL DEFAULT 'active',
  "lastReviewedAt" TIMESTAMP(3),
  "reviewEveryDays" INTEGER NOT NULL DEFAULT 365,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcessorRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProcessorRecord_name_key" ON "ProcessorRecord"("name");

CREATE TABLE "TransferReview" (
  "id" TEXT NOT NULL,
  "processorId" TEXT NOT NULL,
  "country" TEXT NOT NULL,
  "mechanism" TEXT NOT NULL,
  "safeguards" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedById" TEXT NOT NULL,
  "reviewerId" TEXT,
  "decisionNote" TEXT,
  "decidedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TransferReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TransferReview_processorId_idx" ON "TransferReview"("processorId");
CREATE INDEX "TransferReview_status_idx" ON "TransferReview"("status");

CREATE TABLE "RecoveryObjective" (
  "id" TEXT NOT NULL,
  "systemName" TEXT NOT NULL,
  "tier" TEXT NOT NULL DEFAULT 'standard',
  "rpoMinutes" INTEGER NOT NULL,
  "rtoMinutes" INTEGER NOT NULL,
  "ownerId" TEXT NOT NULL,
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecoveryObjective_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RecoveryObjective_systemName_key" ON "RecoveryObjective"("systemName");

