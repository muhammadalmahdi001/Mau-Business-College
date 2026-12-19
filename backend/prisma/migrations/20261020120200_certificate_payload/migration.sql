-- A14 (CER017) — keep the signed payload and the issuer of each certificate so it can be re-verified and audited.
-- Additive; certificates issued earlier keep NULL and simply report "not checkable".
ALTER TABLE "Certificate" ADD COLUMN "payload" TEXT;
ALTER TABLE "Certificate" ADD COLUMN "issuedById" TEXT;
CREATE INDEX "Certificate_studentId_idx" ON "Certificate"("studentId");
