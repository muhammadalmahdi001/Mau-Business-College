-- A5: curriculum version history (CMP020)
CREATE TABLE "CurriculumSnapshot" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "action" TEXT NOT NULL,
  "changedById" TEXT,
  "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CurriculumSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CurriculumSnapshot_programmeId_version_key" ON "CurriculumSnapshot"("programmeId", "version");
ALTER TABLE "CurriculumSnapshot" ADD CONSTRAINT "CurriculumSnapshot_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "Programme"("id") ON DELETE CASCADE ON UPDATE CASCADE;
