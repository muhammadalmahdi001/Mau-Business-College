-- A26 (REG013) — evidence versions can point at an uploaded file as well as a URL. Additive; nullable.
ALTER TABLE "EvidenceVersion" ADD COLUMN "fileAssetId" TEXT, ADD COLUMN "note" TEXT;
