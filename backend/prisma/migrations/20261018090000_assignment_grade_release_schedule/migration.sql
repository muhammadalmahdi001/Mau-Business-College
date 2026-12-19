-- A7 ASN047 — scheduled release of held assignment grades. Additive and nullable; existing assignments are unchanged.
ALTER TABLE "Assignment" ADD COLUMN "gradesReleaseAt" TIMESTAMP(3);

-- A7 ASN027 — a resubmission invitation applies to one submission, not to the whole assignment.
ALTER TABLE "Submission" ADD COLUMN "extraAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Submission" ADD COLUMN "resubmitUntil" TIMESTAMP(3);
