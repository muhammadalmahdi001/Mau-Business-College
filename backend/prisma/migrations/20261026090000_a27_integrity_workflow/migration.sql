-- A27 INT007/INT012/INT013/INT018: case assignment, decision note, event trail, similarity review outcome. Additive only.
ALTER TABLE "IntegrityCase" ADD COLUMN IF NOT EXISTS "assignedToId" TEXT;
ALTER TABLE "IntegrityCase" ADD COLUMN IF NOT EXISTS "assignedAt" TIMESTAMP(3);
ALTER TABLE "IntegrityCase" ADD COLUMN IF NOT EXISTS "decisionNote" TEXT;
ALTER TABLE "SimilarityCheck" ADD COLUMN IF NOT EXISTS "reviewOutcome" TEXT;
ALTER TABLE "SimilarityCheck" ADD COLUMN IF NOT EXISTS "reviewNote" TEXT;
ALTER TABLE "SimilarityCheck" ADD COLUMN IF NOT EXISTS "integrityCaseId" TEXT;
CREATE TABLE IF NOT EXISTS "IntegrityCaseEvent" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IntegrityCaseEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "IntegrityCaseEvent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "IntegrityCase"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "IntegrityCaseEvent_caseId_createdAt_idx" ON "IntegrityCaseEvent"("caseId", "createdAt");
CREATE INDEX IF NOT EXISTS "IntegrityCase_assignedToId_idx" ON "IntegrityCase"("assignedToId");
