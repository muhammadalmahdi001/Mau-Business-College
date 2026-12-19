-- A14 (FDB017) — course improvement action plans. Additive: a new table only.
CREATE TABLE "CourseImprovementAction" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "detail" TEXT,
  "source" TEXT,
  "ownerName" TEXT,
  "dueDate" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "outcomeNote" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "CourseImprovementAction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CourseImprovementAction_courseId_status_idx" ON "CourseImprovementAction"("courseId", "status");
ALTER TABLE "CourseImprovementAction" ADD CONSTRAINT "CourseImprovementAction_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
