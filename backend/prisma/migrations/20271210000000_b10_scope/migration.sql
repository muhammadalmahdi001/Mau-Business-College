-- Batch B10 department / programme desks (additive only).
CREATE TABLE "B10ProgrammeCoordinator" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "programmeId" TEXT NOT NULL, "assignedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "B10ProgrammeCoordinator_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "B10ProgrammeCoordinator_userId_programmeId_key" ON "B10ProgrammeCoordinator"("userId","programmeId");
CREATE INDEX "B10ProgrammeCoordinator_userId_idx" ON "B10ProgrammeCoordinator"("userId");
CREATE TABLE "B10Followup" (
  "id" TEXT NOT NULL, "correctiveActionId" TEXT NOT NULL, "authorId" TEXT NOT NULL, "department" TEXT NOT NULL, "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "B10Followup_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "B10Followup_correctiveActionId_idx" ON "B10Followup"("correctiveActionId");
CREATE TABLE "B10AttachmentVisit" (
  "id" TEXT NOT NULL, "placementId" TEXT NOT NULL, "visitedOn" TIMESTAMP(3) NOT NULL, "kind" TEXT NOT NULL, "outcome" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '', "byId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "B10AttachmentVisit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "B10AttachmentVisit_placementId_idx" ON "B10AttachmentVisit"("placementId");
