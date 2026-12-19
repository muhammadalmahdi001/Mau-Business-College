-- A6b (CNT026/CNT027): optional enforced lesson order per course
ALTER TABLE "Course" ADD COLUMN "sequentialLessons" BOOLEAN NOT NULL DEFAULT false;
