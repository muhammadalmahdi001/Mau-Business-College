-- A24 (LIVE026, LIVE027, CAL009, SUP032): students book a fixed-length consultation inside a trainer's published office-hour slot. Additive.
CREATE TABLE "OfficeHourBooking" (
  "id" TEXT NOT NULL,
  "slotId" TEXT NOT NULL,
  "trainerUserId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "topic" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'booked',
  "cancelledById" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OfficeHourBooking_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OfficeHourBooking_trainerUserId_startsAt_idx" ON "OfficeHourBooking"("trainerUserId", "startsAt");
CREATE INDEX "OfficeHourBooking_studentId_startsAt_idx" ON "OfficeHourBooking"("studentId", "startsAt");
-- Two students can never hold the same trainer start time at once, even if two requests race. Cancelled rows do not count.
CREATE UNIQUE INDEX "OfficeHourBooking_active_start_key" ON "OfficeHourBooking"("trainerUserId", "startsAt") WHERE "status" = 'booked';
