-- A30 (COL024) — peer review editing, reporting and moderation. Additive.
ALTER TABLE "PeerReview" ADD COLUMN "editedAt" TIMESTAMP(3), ADD COLUMN "flaggedAt" TIMESTAMP(3), ADD COLUMN "flagReason" TEXT,
  ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "moderatedById" TEXT, ADD COLUMN "moderationNote" TEXT;
CREATE INDEX "PeerReview_flaggedAt_idx" ON "PeerReview"("flaggedAt");
