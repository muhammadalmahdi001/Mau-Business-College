-- LMS003: programmes belong to a department (nullable; existing programmes stay unassigned).
ALTER TABLE "Programme" ADD COLUMN "departmentId" TEXT;
CREATE INDEX "Programme_departmentId_idx" ON "Programme"("departmentId");
ALTER TABLE "Programme" ADD CONSTRAINT "Programme_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;
