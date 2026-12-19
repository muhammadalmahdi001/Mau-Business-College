-- Batch B10 registry change control (additive only).
CREATE TABLE "B10RecordChangeRequest" ("id" TEXT NOT NULL,"studentId" TEXT NOT NULL,"type" TEXT NOT NULL,"detail" TEXT NOT NULL,"effectiveDate" TIMESTAMP(3) NOT NULL,"reasonCode" TEXT NOT NULL,"reasonNote" TEXT NOT NULL DEFAULT '',"field" TEXT,"newValue" TEXT,"status" TEXT NOT NULL DEFAULT 'pending',"requestedById" TEXT NOT NULL,"decidedById" TEXT,"decidedAt" TIMESTAMP(3),"decisionNote" TEXT NOT NULL DEFAULT '',"changeId" TEXT,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "B10RecordChangeRequest_pkey" PRIMARY KEY ("id"));
CREATE INDEX "B10RecordChangeRequest_status_idx" ON "B10RecordChangeRequest"("status");
CREATE INDEX "B10RecordChangeRequest_studentId_idx" ON "B10RecordChangeRequest"("studentId");
CREATE TABLE "B10RecordVersion" ("id" TEXT NOT NULL,"studentId" TEXT NOT NULL,"version" INTEGER NOT NULL,"snapshot" JSONB NOT NULL,"reasonCode" TEXT NOT NULL,"requestId" TEXT,"createdById" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "B10RecordVersion_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "B10RecordVersion_studentId_version_key" ON "B10RecordVersion"("studentId","version");
-- versions are immutable: no update or delete is ever allowed on them
CREATE OR REPLACE FUNCTION b10_version_immutable() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'B10RecordVersion rows are immutable'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER b10_version_no_change BEFORE UPDATE OR DELETE ON "B10RecordVersion" FOR EACH ROW EXECUTE FUNCTION b10_version_immutable();
CREATE TABLE "B10Reconciliation" ("id" TEXT NOT NULL,"key" TEXT NOT NULL,"kind" TEXT NOT NULL,"studentId" TEXT NOT NULL,"resolution" TEXT NOT NULL,"note" TEXT NOT NULL DEFAULT '',"resolvedById" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "B10Reconciliation_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "B10Reconciliation_key_key" ON "B10Reconciliation"("key");
