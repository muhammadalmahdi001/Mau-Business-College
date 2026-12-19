-- A21 (INTG050) — rotation with a grace period. Additive: one nullable column.
ALTER TABLE "IntegrationCredential" ADD COLUMN "expiresAt" TIMESTAMP(3);
