-- A16 — support tickets (category, first reply, resolution, thread, history) and practical checklists
-- (competency link, attempt history). Additive only: new columns with defaults and new tables.

ALTER TABLE "HelpdeskTicket" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'other';
ALTER TABLE "HelpdeskTicket" ADD COLUMN "courseId" TEXT;
ALTER TABLE "HelpdeskTicket" ADD COLUMN "firstResponseAt" TIMESTAMP(3);
ALTER TABLE "HelpdeskTicket" ADD COLUMN "firstResponseById" TEXT;
ALTER TABLE "HelpdeskTicket" ADD COLUMN "resolutionNote" TEXT;
ALTER TABLE "HelpdeskTicket" ADD COLUMN "resolvedById" TEXT;
CREATE INDEX "HelpdeskTicket_status_priority_idx" ON "HelpdeskTicket"("status", "priority");
CREATE INDEX "HelpdeskTicket_assignedToId_idx" ON "HelpdeskTicket"("assignedToId");
CREATE INDEX "HelpdeskTicket_category_idx" ON "HelpdeskTicket"("category");

-- Tickets raised before this migration carried the category as a "[Label] " prefix on the subject.
UPDATE "HelpdeskTicket" SET "category" = 'learning_support' WHERE "subject" LIKE '[Learning support] %';
UPDATE "HelpdeskTicket" SET "category" = 'technical' WHERE "subject" LIKE '[Technical problem] %';
UPDATE "HelpdeskTicket" SET "category" = 'academic_appeal' WHERE "subject" LIKE '[Academic appeal] %';

CREATE TABLE "TicketMessage" (
  "id" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "authorRole" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "internal" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TicketMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TicketMessage_ticketId_createdAt_idx" ON "TicketMessage"("ticketId", "createdAt");
ALTER TABLE "TicketMessage" ADD CONSTRAINT "TicketMessage_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "HelpdeskTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TicketEvent" (
  "id" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "fromValue" TEXT,
  "toValue" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TicketEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TicketEvent_ticketId_createdAt_idx" ON "TicketEvent"("ticketId", "createdAt");
ALTER TABLE "TicketEvent" ADD CONSTRAINT "TicketEvent_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "HelpdeskTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PracticalChecklist" ADD COLUMN "competencyId" TEXT;
ALTER TABLE "PracticalChecklist" ADD COLUMN "instructions" TEXT;
ALTER TABLE "PracticalChecklist" ADD CONSTRAINT "PracticalChecklist_competencyId_fkey" FOREIGN KEY ("competencyId") REFERENCES "Competency"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PracticalChecklistResult" ADD COLUMN "feedback" TEXT;
ALTER TABLE "PracticalChecklistResult" ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "PracticalChecklistAttempt" (
  "id" TEXT NOT NULL,
  "checklistId" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "attemptNo" INTEGER NOT NULL,
  "criteriaCalls" JSONB NOT NULL,
  "overallOutcome" TEXT NOT NULL,
  "feedback" TEXT,
  "evidenceAssetIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "assessedById" TEXT NOT NULL,
  "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PracticalChecklistAttempt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PracticalChecklistAttempt_submissionId_attemptNo_key" ON "PracticalChecklistAttempt"("submissionId", "attemptNo");
CREATE INDEX "PracticalChecklistAttempt_checklistId_idx" ON "PracticalChecklistAttempt"("checklistId");
ALTER TABLE "PracticalChecklistAttempt" ADD CONSTRAINT "PracticalChecklistAttempt_checklistId_fkey" FOREIGN KEY ("checklistId") REFERENCES "PracticalChecklist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing results become attempt 1 so history starts complete.
INSERT INTO "PracticalChecklistAttempt" ("id", "checklistId", "submissionId", "attemptNo", "criteriaCalls", "overallOutcome", "assessedById", "assessedAt")
SELECT 'a16_' || "id", "checklistId", "submissionId", 1, "criteriaCalls", "overallOutcome", "assessedById", "assessedAt" FROM "PracticalChecklistResult";
