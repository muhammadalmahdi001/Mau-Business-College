-- A6b (CRS041): per-course evaluation settings (window, on/off, trainer question, comments, minimum responses before results show)
CREATE TABLE "CourseEvaluationSetting" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "opensAt" TIMESTAMP(3),
  "closesAt" TIMESTAMP(3),
  "askTrainerRating" BOOLEAN NOT NULL DEFAULT true,
  "allowComments" BOOLEAN NOT NULL DEFAULT true,
  "minResponses" INTEGER NOT NULL DEFAULT 3,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CourseEvaluationSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CourseEvaluationSetting_courseId_key" ON "CourseEvaluationSetting"("courseId");
ALTER TABLE "CourseEvaluationSetting" ADD CONSTRAINT "CourseEvaluationSetting_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
