-- A14 (ATT006/ATT007) — attendance gains four statuses (PRESENT, LATE, ABSENT, EXCUSED), a note and minutes-late.
-- Additive. `present` stays (true for PRESENT and LATE). Existing rows: present -> PRESENT, absent -> ABSENT.
ALTER TABLE "AttendanceRecord" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'PRESENT';
ALTER TABLE "AttendanceRecord" ADD COLUMN "note" TEXT;
ALTER TABLE "AttendanceRecord" ADD COLUMN "minutesLate" INTEGER;
UPDATE "AttendanceRecord" SET "status" = 'ABSENT' WHERE "present" = false;
CREATE INDEX "AttendanceRecord_courseId_sessionDate_idx" ON "AttendanceRecord"("courseId", "sessionDate");
