-- A19 — user access review (ADM031). More additive changes for this batch are appended below.
-- Additive only: new tables are empty, new columns are nullable or defaulted.

CREATE TABLE "AccessReviewDecision" (
  "id" TEXT NOT NULL,
  "subjectUserId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "roleAtReview" TEXT NOT NULL,
  "daysInactive" INTEGER NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessReviewDecision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AccessReviewDecision_subjectUserId_createdAt_idx" ON "AccessReviewDecision"("subjectUserId", "createdAt");
CREATE INDEX "AccessReviewDecision_reviewerId_createdAt_idx" ON "AccessReviewDecision"("reviewerId", "createdAt");
