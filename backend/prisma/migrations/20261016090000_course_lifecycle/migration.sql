-- A5: course lifecycle (CRS003/004/005/006/007/011-014/016-021/025/029/030/032-036/040)
ALTER TABLE "Course"
  ADD COLUMN "archivedAt" TIMESTAMP(3),
  ADD COLUMN "archivedById" TEXT,
  ADD COLUMN "archiveReason" TEXT,
  ADD COLUMN "isTemplate" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sourceCourseId" TEXT,
  ADD COLUMN "category" TEXT,
  ADD COLUMN "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "deliveryMode" TEXT,
  ADD COLUMN "workloadHours" INTEGER,
  ADD COLUMN "capacity" INTEGER,
  ADD COLUMN "enrolmentOpensAt" TIMESTAMP(3),
  ADD COLUMN "enrolmentClosesAt" TIMESTAMP(3),
  ADD COLUMN "startDate" TIMESTAMP(3),
  ADD COLUMN "endDate" TIMESTAMP(3),
  ADD COLUMN "language" TEXT,
  ADD COLUMN "policies" TEXT,
  ADD COLUMN "managerUserId" TEXT,
  ADD COLUMN "corequisiteCourseIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1;
CREATE INDEX "Course_archivedAt_idx" ON "Course"("archivedAt");

CREATE TABLE "CourseTrainer" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "trainerId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'CO_TRAINER',
  "addedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseTrainer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CourseTrainer_courseId_trainerId_key" ON "CourseTrainer"("courseId", "trainerId");
CREATE INDEX "CourseTrainer_trainerId_idx" ON "CourseTrainer"("trainerId");
ALTER TABLE "CourseTrainer" ADD CONSTRAINT "CourseTrainer_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseTrainer" ADD CONSTRAINT "CourseTrainer_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "Trainer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CourseRevision" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "action" TEXT NOT NULL,
  "changedById" TEXT,
  "changes" JSONB NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseRevision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CourseRevision_courseId_revision_idx" ON "CourseRevision"("courseId", "revision");
ALTER TABLE "CourseRevision" ADD CONSTRAINT "CourseRevision_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
