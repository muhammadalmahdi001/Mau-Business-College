-- A30 (CMP032) — RPL evidence. Additive: one nullable unique column and one new table.
ALTER TABLE "RplApplication" ADD COLUMN "trackingCode" TEXT;
CREATE UNIQUE INDEX "RplApplication_trackingCode_key" ON "RplApplication"("trackingCode");
CREATE TABLE "RplEvidence" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "competencyId" TEXT,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "evidenceUrl" TEXT,
  "fileAssetId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RplEvidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RplEvidence_applicationId_status_idx" ON "RplEvidence"("applicationId", "status");
ALTER TABLE "RplEvidence" ADD CONSTRAINT "RplEvidence_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "RplApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;
