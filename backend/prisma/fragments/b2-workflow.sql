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
