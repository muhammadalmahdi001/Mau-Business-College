-- A21 (ASN054) — appeals can point at a graded assignment. Additive: one nullable column and one index.
ALTER TABLE "Appeal" ADD COLUMN "assignmentId" TEXT;
CREATE INDEX "Appeal_assignmentId_idx" ON "Appeal"("assignmentId");
