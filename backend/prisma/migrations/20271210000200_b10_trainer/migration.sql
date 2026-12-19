-- Batch B10 trainer desk (additive only).
CREATE TABLE "B10RecordAccess" ("id" TEXT NOT NULL,"actorId" TEXT NOT NULL,"studentId" TEXT NOT NULL,"purpose" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "B10RecordAccess_pkey" PRIMARY KEY ("id"));
CREATE INDEX "B10RecordAccess_actorId_createdAt_idx" ON "B10RecordAccess"("actorId","createdAt");
CREATE INDEX "B10RecordAccess_studentId_idx" ON "B10RecordAccess"("studentId");
