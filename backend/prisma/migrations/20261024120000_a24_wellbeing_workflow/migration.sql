-- A24 (WEL001, WEL006, WEL007, WEL011, WEL012): additive only. Existing rows stay valid (all new columns are nullable).
ALTER TABLE "CounsellingRequest" ADD COLUMN "scheduledAt" TIMESTAMP(3);
ALTER TABLE "CounsellingRequest" ADD COLUMN "handledById" TEXT;
ALTER TABLE "CounsellingRequest" ADD COLUMN "referredTo" TEXT;
ALTER TABLE "CounsellingRequest" ADD COLUMN "closedAt" TIMESTAMP(3);
ALTER TABLE "AccommodationRequest" ADD COLUMN "decisionNote" TEXT;
ALTER TABLE "AccommodationRequest" ADD COLUMN "decidedAt" TIMESTAMP(3);
