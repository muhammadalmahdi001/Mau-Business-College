CREATE TABLE "SettingChange" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "changedById" TEXT,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SettingChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SettingChange_key_createdAt_idx" ON "SettingChange"("key", "createdAt");

CREATE TABLE "FeatureFlag" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "percent" INTEGER NOT NULL DEFAULT 0,
  "roles" JSONB NOT NULL,
  "userIds" JSONB NOT NULL,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeatureFlag_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FeatureFlag_key_key" ON "FeatureFlag"("key");

CREATE TABLE "Campus" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "address" TEXT,
  "timeZone" TEXT NOT NULL DEFAULT 'Africa/Nairobi',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Campus_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Campus_code_key" ON "Campus"("code");

CREATE TABLE "CampusMember" (
  "id" TEXT NOT NULL,
  "campusId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  CONSTRAINT "CampusMember_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CampusMember_campusId_kind_idx" ON "CampusMember"("campusId", "kind");
CREATE INDEX "CampusMember_userId_endedAt_idx" ON "CampusMember"("userId", "endedAt");

CREATE TABLE "CampusProgramme" (
  "id" TEXT NOT NULL,
  "campusId" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CampusProgramme_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CampusProgramme_campusId_programmeId_key" ON "CampusProgramme"("campusId", "programmeId");

CREATE TABLE "LocaleConfig" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "rtl" BOOLEAN NOT NULL DEFAULT false,
  "dateFormat" TEXT NOT NULL DEFAULT 'dd/MM/yyyy',
  "timeFormat" TEXT NOT NULL DEFAULT '24h',
  "currency" TEXT NOT NULL DEFAULT 'KES',
  "currencyDisplay" TEXT NOT NULL DEFAULT 'symbol',
  "decimalSeparator" TEXT NOT NULL DEFAULT '.',
  "thousandSeparator" TEXT NOT NULL DEFAULT ',',
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LocaleConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LocaleConfig_code_key" ON "LocaleConfig"("code");

CREATE TABLE "TerminologyEntry" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "locale" TEXT NOT NULL DEFAULT 'en',
  "label" TEXT NOT NULL,
  "plural" TEXT,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TerminologyEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TerminologyEntry_key_locale_key" ON "TerminologyEntry"("key", "locale");

CREATE TABLE "UserLocaleSetting" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "locale" TEXT,
  "timeZone" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserLocaleSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserLocaleSetting_userId_key" ON "UserLocaleSetting"("userId");

CREATE TABLE "DeploymentRecord" (
  "id" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "commitSha" TEXT,
  "environment" TEXT NOT NULL,
  "nodeVersion" TEXT NOT NULL,
  "note" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeploymentRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DeploymentRecord_startedAt_idx" ON "DeploymentRecord"("startedAt");

CREATE TABLE "DependencyRecord" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "current" TEXT NOT NULL,
  "latest" TEXT,
  "policy" TEXT NOT NULL DEFAULT 'allow',
  "note" TEXT,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DependencyRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DependencyRecord_name_key" ON "DependencyRecord"("name");

CREATE TABLE "BackupRun" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "location" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL,
  "checksum" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "reportedBy" TEXT NOT NULL,
  CONSTRAINT "BackupRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BackupRun_startedAt_idx" ON "BackupRun"("startedAt");

CREATE TABLE "DisasterRecoveryPlan" (
  "id" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "rtoMinutes" INTEGER NOT NULL,
  "rpoMinutes" INTEGER NOT NULL,
  "steps" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DisasterRecoveryPlan_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DisasterRecoveryPlan_version_idx" ON "DisasterRecoveryPlan"("version");

CREATE TABLE "PerfRollup" (
  "id" TEXT NOT NULL,
  "bucket" TIMESTAMP(3) NOT NULL,
  "route" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "errors" INTEGER NOT NULL DEFAULT 0,
  "totalMs" INTEGER NOT NULL DEFAULT 0,
  "maxMs" INTEGER NOT NULL DEFAULT 0,
  "histogram" JSONB NOT NULL,
  CONSTRAINT "PerfRollup_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PerfRollup_bucket_idx" ON "PerfRollup"("bucket");
CREATE INDEX "PerfRollup_route_bucket_idx" ON "PerfRollup"("route", "bucket");

CREATE TABLE "ApiVersionPolicy" (
  "id" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'current',
  "sunsetAt" TIMESTAMP(3),
  "note" TEXT,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApiVersionPolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ApiVersionPolicy_version_key" ON "ApiVersionPolicy"("version");

CREATE TABLE "LearningPolicy" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "note" TEXT,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningPolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LearningPolicy_key_key" ON "LearningPolicy"("key");

CREATE TABLE "SavedListView" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "query" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SavedListView_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SavedListView_userId_scope_name_key" ON "SavedListView"("userId", "scope", "name");

CREATE TABLE "AccessibilityPreference" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "fontScale" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "highContrast" BOOLEAN NOT NULL DEFAULT false,
  "reducedMotion" BOOLEAN NOT NULL DEFAULT false,
  "underlineLinks" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessibilityPreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AccessibilityPreference_userId_key" ON "AccessibilityPreference"("userId");

CREATE TABLE "MaintenanceWindow" (
  "id" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "message" TEXT NOT NULL,
  "allowRoles" JSONB NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MaintenanceWindow_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MaintenanceWindow_active_startsAt_idx" ON "MaintenanceWindow"("active", "startsAt");

CREATE TABLE "CollectionNotice" (
  "id" TEXT NOT NULL,
  "formKey" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "fields" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "publishedAt" TIMESTAMP(3),
  "updatedById" TEXT NOT NULL,
  CONSTRAINT "CollectionNotice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CollectionNotice_formKey_key" ON "CollectionNotice"("formKey");

CREATE TABLE "StudentPrivacySetting" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "showInDirectory" BOOLEAN NOT NULL DEFAULT true,
  "shareWithGuardian" BOOLEAN NOT NULL DEFAULT false,
  "shareWithEmployers" BOOLEAN NOT NULL DEFAULT false,
  "allowAnalytics" BOOLEAN NOT NULL DEFAULT true,
  "allowMarketing" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentPrivacySetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StudentPrivacySetting_userId_key" ON "StudentPrivacySetting"("userId");

CREATE TABLE "DataSharingGrant" (
  "id" TEXT NOT NULL,
  "subjectUserId" TEXT NOT NULL,
  "recipientType" TEXT NOT NULL,
  "recipientRef" TEXT NOT NULL,
  "categories" JSONB NOT NULL,
  "purpose" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "DataSharingGrant_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DataSharingGrant_subjectUserId_status_idx" ON "DataSharingGrant"("subjectUserId", "status");
CREATE INDEX "DataSharingGrant_recipientRef_idx" ON "DataSharingGrant"("recipientRef");

CREATE TABLE "RecordArchive" (
  "id" TEXT NOT NULL,
  "recordClass" TEXT NOT NULL,
  "recordId" TEXT NOT NULL,
  "payload" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "archivedById" TEXT NOT NULL,
  "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "purgeAfter" TIMESTAMP(3),
  CONSTRAINT "RecordArchive_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RecordArchive_recordClass_recordId_idx" ON "RecordArchive"("recordClass", "recordId");

CREATE TABLE "DeletionRequest" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "executedAt" TIMESTAMP(3),
  "result" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeletionRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DeletionRequest_status_createdAt_idx" ON "DeletionRequest"("status", "createdAt");
CREATE INDEX "DeletionRequest_userId_idx" ON "DeletionRequest"("userId");

CREATE TABLE "ConsentWithdrawal" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "effects" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsentWithdrawal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ConsentWithdrawal_userId_idx" ON "ConsentWithdrawal"("userId");

CREATE TABLE "ProcessingActivity" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "legalBasis" TEXT NOT NULL,
  "dataCategories" JSONB NOT NULL,
  "dataSubjects" JSONB NOT NULL,
  "recipients" JSONB NOT NULL,
  "retention" TEXT NOT NULL,
  "transfers" TEXT,
  "ownerId" TEXT NOT NULL,
  "reviewedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcessingActivity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProcessingActivity_name_key" ON "ProcessingActivity"("name");

CREATE TABLE "PrivacyIncident" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "discoveredAt" TIMESTAMP(3) NOT NULL,
  "reportedById" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "affectedCount" INTEGER NOT NULL DEFAULT 0,
  "dataCategories" JSONB NOT NULL,
  "containment" TEXT,
  "timeline" JSONB NOT NULL,
  "escalatedAt" TIMESTAMP(3),
  "regulatorDeadline" TIMESTAMP(3),
  "notificationId" TEXT,
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrivacyIncident_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PrivacyIncident_status_createdAt_idx" ON "PrivacyIncident"("status", "createdAt");

CREATE TABLE "FeaturePrivacyReview" (
  "id" TEXT NOT NULL,
  "featureCode" TEXT NOT NULL,
  "collectsPersonalData" BOOLEAN NOT NULL,
  "summary" TEXT NOT NULL,
  "assessmentId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "reviewerId" TEXT,
  "decisionNote" TEXT,
  "requestedById" TEXT NOT NULL,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeaturePrivacyReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FeaturePrivacyReview_featureCode_key" ON "FeaturePrivacyReview"("featureCode");

CREATE TABLE "AiDisclosure" (
  "id" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "dataSent" JSONB NOT NULL,
  "retention" TEXT NOT NULL,
  "optOutAllowed" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "publishedAt" TIMESTAMP(3),
  "updatedById" TEXT NOT NULL,
  CONSTRAINT "AiDisclosure_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AiDisclosure_feature_key" ON "AiDisclosure"("feature");

CREATE TABLE "AiOptOut" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "feature" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiOptOut_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AiOptOut_userId_feature_key" ON "AiOptOut"("userId", "feature");

CREATE TABLE "GuardianLink" (
  "id" TEXT NOT NULL,
  "studentUserId" TEXT NOT NULL,
  "guardianUserId" TEXT NOT NULL,
  "relationship" TEXT NOT NULL,
  "scopes" JSONB NOT NULL,
  "verifiedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GuardianLink_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GuardianLink_studentUserId_idx" ON "GuardianLink"("studentUserId");
CREATE INDEX "GuardianLink_guardianUserId_idx" ON "GuardianLink"("guardianUserId");

CREATE TABLE "ExaminerAccessRestriction" (
  "id" TEXT NOT NULL,
  "examinerUserId" TEXT NOT NULL,
  "courseId" TEXT,
  "categories" JSONB NOT NULL,
  "anonymise" BOOLEAN NOT NULL DEFAULT true,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "setById" TEXT NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExaminerAccessRestriction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExaminerAccessRestriction_examinerUserId_idx" ON "ExaminerAccessRestriction"("examinerUserId");

CREATE TABLE "PrivacyTrainingModule" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "requiredRoles" JSONB NOT NULL,
  "dueDays" INTEGER NOT NULL DEFAULT 30,
  "active" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "PrivacyTrainingModule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrivacyTrainingModule_code_key" ON "PrivacyTrainingModule"("code");

CREATE TABLE "PrivacyTrainingAck" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "moduleCode" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "acknowledgedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrivacyTrainingAck_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrivacyTrainingAck_userId_moduleCode_version_key" ON "PrivacyTrainingAck"("userId", "moduleCode", "version");

CREATE TABLE "PrivacyAuditReport" (
  "id" TEXT NOT NULL,
  "periodDays" INTEGER NOT NULL,
  "summary" JSONB NOT NULL,
  "score" INTEGER NOT NULL,
  "generatedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrivacyAuditReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PrivacyAuditReport_createdAt_idx" ON "PrivacyAuditReport"("createdAt");

CREATE TABLE "DataAsset" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "domain" TEXT NOT NULL,
  "classification" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "system" TEXT NOT NULL DEFAULT 'internal',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DataAsset_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DataAsset_name_key" ON "DataAsset"("name");

CREATE TABLE "DataOwnership" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "assignedById" TEXT NOT NULL,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  CONSTRAINT "DataOwnership_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DataOwnership_assetId_kind_idx" ON "DataOwnership"("assetId", "kind");
CREATE INDEX "DataOwnership_userId_endedAt_idx" ON "DataOwnership"("userId", "endedAt");

CREATE TABLE "DataQualityRule" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "field" TEXT,
  "kind" TEXT NOT NULL,
  "params" JSONB NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'warning',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  CONSTRAINT "DataQualityRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DataQualityRule_code_key" ON "DataQualityRule"("code");

CREATE TABLE "DataValidationReport" (
  "id" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "rowsChecked" INTEGER NOT NULL,
  "failures" INTEGER NOT NULL,
  "sample" JSONB NOT NULL,
  "runById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DataValidationReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DataValidationReport_entity_createdAt_idx" ON "DataValidationReport"("entity", "createdAt");

CREATE TABLE "DataLineageEdge" (
  "id" TEXT NOT NULL,
  "fromAsset" TEXT NOT NULL,
  "toAsset" TEXT NOT NULL,
  "via" TEXT NOT NULL,
  "transformation" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DataLineageEdge_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DataLineageEdge_fromAsset_toAsset_key" ON "DataLineageEdge"("fromAsset", "toAsset");

CREATE TABLE "ArchivalWorkflow" (
  "id" TEXT NOT NULL,
  "recordClass" TEXT NOT NULL,
  "criteria" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "archivedCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "ArchivalWorkflow_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ArchivalWorkflow_status_idx" ON "ArchivalWorkflow"("status");

CREATE TABLE "RecordLegalHold" (
  "id" TEXT NOT NULL,
  "recordClass" TEXT NOT NULL,
  "recordId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "placedById" TEXT NOT NULL,
  "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "releasedAt" TIMESTAMP(3),
  "releasedById" TEXT,
  CONSTRAINT "RecordLegalHold_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RecordLegalHold_recordClass_recordId_releasedAt_idx" ON "RecordLegalHold"("recordClass", "recordId", "releasedAt");

CREATE TABLE "DisposalCertificate" (
  "id" TEXT NOT NULL,
  "certificateNo" TEXT NOT NULL,
  "recordClass" TEXT NOT NULL,
  "count" INTEGER NOT NULL,
  "method" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "witnessId" TEXT,
  "sha256" TEXT,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "disposedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DisposalCertificate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DisposalCertificate_certificateNo_key" ON "DisposalCertificate"("certificateNo");

CREATE TABLE "ExportAuthorization" (
  "id" TEXT NOT NULL,
  "dataset" TEXT NOT NULL,
  "filters" JSONB NOT NULL,
  "purpose" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "expiresAt" TIMESTAMP(3),
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExportAuthorization_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExportAuthorization_status_idx" ON "ExportAuthorization"("status");

CREATE TABLE "DataSharingApproval" (
  "id" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "dataset" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "basis" TEXT NOT NULL,
  "agreementRef" TEXT,
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DataSharingApproval_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DataSharingApproval_status_idx" ON "DataSharingApproval"("status");

CREATE TABLE "ProcessorAssetLink" (
  "id" TEXT NOT NULL,
  "processorId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcessorAssetLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProcessorAssetLink_processorId_assetId_key" ON "ProcessorAssetLink"("processorId", "assetId");

CREATE TABLE "DataReconciliationRun" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "leftCount" INTEGER NOT NULL,
  "rightCount" INTEGER NOT NULL,
  "mismatches" JSONB NOT NULL,
  "status" TEXT NOT NULL,
  "runById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DataReconciliationRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DataReconciliationRun_kind_createdAt_idx" ON "DataReconciliationRun"("kind", "createdAt");

CREATE TABLE "OwnershipTransfer" (
  "id" TEXT NOT NULL,
  "fromUserId" TEXT NOT NULL,
  "toUserId" TEXT NOT NULL,
  "classes" JSONB NOT NULL,
  "moved" JSONB NOT NULL,
  "reason" TEXT NOT NULL,
  "approvedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OwnershipTransfer_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OwnershipTransfer_fromUserId_idx" ON "OwnershipTransfer"("fromUserId");

CREATE TABLE "ProgrammeOutcome" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "statement" TEXT NOT NULL,
  "level" TEXT NOT NULL DEFAULT 'understand',
  "createdById" TEXT NOT NULL,
  CONSTRAINT "ProgrammeOutcome_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProgrammeOutcome_programmeId_code_key" ON "ProgrammeOutcome"("programmeId", "code");

CREATE TABLE "ProgrammeOutcomeMap" (
  "id" TEXT NOT NULL,
  "outcomeId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "competencyId" TEXT,
  "weight" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "ProgrammeOutcomeMap_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProgrammeOutcomeMap_outcomeId_unitId_key" ON "ProgrammeOutcomeMap"("outcomeId", "unitId");

CREATE TABLE "LessonOutcomeMap" (
  "id" TEXT NOT NULL,
  "lessonId" TEXT NOT NULL,
  "learningOutcomeId" TEXT NOT NULL,
  "coverage" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LessonOutcomeMap_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LessonOutcomeMap_lessonId_learningOutcomeId_key" ON "LessonOutcomeMap"("lessonId", "learningOutcomeId");

CREATE TABLE "ActivityOutcomeMap" (
  "id" TEXT NOT NULL,
  "activityType" TEXT NOT NULL,
  "activityId" TEXT NOT NULL,
  "learningOutcomeId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivityOutcomeMap_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ActivityOutcomeMap_activityType_activityId_learningOutcomeId_key" ON "ActivityOutcomeMap"("activityType", "activityId", "learningOutcomeId");

CREATE TABLE "CompetencyPrerequisite" (
  "id" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "requiresId" TEXT NOT NULL,
  "minLevel" TEXT NOT NULL DEFAULT 'competent',
  "createdById" TEXT NOT NULL,
  CONSTRAINT "CompetencyPrerequisite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CompetencyPrerequisite_competencyId_requiresId_key" ON "CompetencyPrerequisite"("competencyId", "requiresId");

CREATE TABLE "CompetencyReassessment" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "attempt" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "reason" TEXT NOT NULL,
  "decidedById" TEXT,
  "scheduledFor" TIMESTAMP(3),
  "outcomeLevel" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompetencyReassessment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CompetencyReassessment_studentId_competencyId_idx" ON "CompetencyReassessment"("studentId", "competencyId");

CREATE TABLE "CurriculumDocument" (
  "id" TEXT NOT NULL,
  "scopeType" TEXT NOT NULL,
  "scopeId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "uploadedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CurriculumDocument_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CurriculumDocument_scopeType_scopeId_idx" ON "CurriculumDocument"("scopeType", "scopeId");

CREATE TABLE "CompetencyModeration" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "competencyId" TEXT NOT NULL,
  "proposedLevel" TEXT NOT NULL,
  "assessorId" TEXT NOT NULL,
  "moderatorId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "finalLevel" TEXT,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "CompetencyModeration_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CompetencyModeration_status_idx" ON "CompetencyModeration"("status");

CREATE TABLE "CompetencyScale" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "levels" JSONB NOT NULL,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  CONSTRAINT "CompetencyScale_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CompetencyScale_code_key" ON "CompetencyScale"("code");

CREATE TABLE "CourseSharedFile" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "folder" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "visibility" TEXT NOT NULL DEFAULT 'students',
  "sharedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseSharedFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CourseSharedFile_courseId_folder_idx" ON "CourseSharedFile"("courseId", "folder");

CREATE TABLE "ContentDeliveryLog" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "redeemedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContentDeliveryLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ContentDeliveryLog_assetId_idx" ON "ContentDeliveryLog"("assetId");
CREATE INDEX "ContentDeliveryLog_userId_createdAt_idx" ON "ContentDeliveryLog"("userId", "createdAt");

CREATE TABLE "MediaJob" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "params" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "output" JSONB,
  "error" TEXT,
  "requestedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "MediaJob_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MediaJob_status_kind_idx" ON "MediaJob"("status", "kind");

CREATE TABLE "LibraryGuide" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "steps" JSONB NOT NULL,
  "url" TEXT,
  "published" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryGuide_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LibraryGuide_slug_key" ON "LibraryGuide"("slug");
CREATE INDEX "LibraryGuide_kind_idx" ON "LibraryGuide"("kind");

CREATE TABLE "LibraryGuideProgress" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "guideId" TEXT NOT NULL,
  "stepsDone" JSONB NOT NULL,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "LibraryGuideProgress_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LibraryGuideProgress_userId_guideId_key" ON "LibraryGuideProgress"("userId", "guideId");

CREATE TABLE "PublicDomainItem" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "creator" TEXT NOT NULL,
  "licence" TEXT NOT NULL,
  "sourceUrl" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "year" INTEGER,
  "addedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PublicDomainItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PublicDomainItem_sourceUrl_key" ON "PublicDomainItem"("sourceUrl");

CREATE TABLE "QuestionTranslation" (
  "id" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "prompt" TEXT NOT NULL,
  "options" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "translatedById" TEXT NOT NULL,
  "reviewedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuestionTranslation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuestionTranslation_questionId_locale_key" ON "QuestionTranslation"("questionId", "locale");

