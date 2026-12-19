-- A12 (EXM034) — an examination/grade appeal now points at the assessment and submission it is about, and records its outcome.
-- Additive; every existing appeal keeps null links and no outcome.
ALTER TABLE "Appeal" ADD COLUMN "assessmentId" TEXT;
ALTER TABLE "Appeal" ADD COLUMN "submissionId" TEXT;
ALTER TABLE "Appeal" ADD COLUMN "outcome" TEXT;
ALTER TABLE "Appeal" ADD COLUMN "amendmentRequestId" TEXT;
CREATE INDEX "Appeal_assessmentId_idx" ON "Appeal"("assessmentId");
CREATE INDEX "Appeal_submissionId_idx" ON "Appeal"("submissionId");

-- A12 (QBN031-034) — blueprint distribution controls beyond the Bloom-level counts: per-topic, per-outcome and per-difficulty question counts.
ALTER TABLE "ExamBlueprint" ADD COLUMN "topicWeights" JSONB;
ALTER TABLE "ExamBlueprint" ADD COLUMN "outcomeWeights" JSONB;
ALTER TABLE "ExamBlueprint" ADD COLUMN "difficultyMix" JSONB;

-- A12 (QBN013) — retiring a question records who retired it and why (archivedAt already existed).
ALTER TABLE "Question" ADD COLUMN "archivedReason" TEXT;
ALTER TABLE "Question" ADD COLUMN "archivedById" TEXT;

-- A12 — incident handling: who resolved an incident and what was decided.
ALTER TABLE "ExamIncident" ADD COLUMN "resolution" TEXT;
ALTER TABLE "ExamIncident" ADD COLUMN "resolvedById" TEXT;
ALTER TABLE "ExamIncident" ADD COLUMN "resolvedAt" TIMESTAMP(3);
