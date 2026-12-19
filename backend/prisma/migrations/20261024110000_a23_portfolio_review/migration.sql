-- A23 (PORT003/004/012/016): portfolio sections, evidence files, review workflow, verification records. Additive only.
ALTER TABLE "PortfolioItem" ADD COLUMN "competencyId" TEXT;
ALTER TABLE "PortfolioItem" ADD COLUMN "fileAssetIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "PortfolioItem" ADD COLUMN "reviewStatus" TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE "PortfolioItem" ADD COLUMN "submittedAt" TIMESTAMP(3);
ALTER TABLE "PortfolioItem" ADD COLUMN "reviewedById" TEXT;
ALTER TABLE "PortfolioItem" ADD COLUMN "reviewedAt" TIMESTAMP(3);
ALTER TABLE "PortfolioItem" ADD COLUMN "reviewNote" TEXT;
CREATE INDEX "PortfolioItem_studentId_reviewStatus_idx" ON "PortfolioItem"("studentId", "reviewStatus");

CREATE TABLE "PortfolioVerification" (
  "id" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "verifierId" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioVerification_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PortfolioVerification_itemId_createdAt_idx" ON "PortfolioVerification"("itemId", "createdAt");
ALTER TABLE "PortfolioVerification" ADD CONSTRAINT "PortfolioVerification_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PortfolioItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
