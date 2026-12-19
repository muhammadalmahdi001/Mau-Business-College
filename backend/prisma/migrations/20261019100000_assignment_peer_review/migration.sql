-- A10 STU036 / ASN033 — peer review switched on per assignment: how many classmates' submissions each student is asked to review (0 = off).
-- Additive; every existing assignment keeps 0, so nothing changes until a trainer turns it on.
ALTER TABLE "Assignment" ADD COLUMN "peerReviewsPerStudent" INTEGER NOT NULL DEFAULT 0;

-- A10 STU033 — practical evidence can carry uploaded files (photos, video, documents), not only a link. Additive; existing rows get an empty list.
ALTER TABLE "CompetencyEvidence" ADD COLUMN "fileAssetIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
