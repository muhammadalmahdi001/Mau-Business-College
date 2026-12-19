CREATE TABLE "PathDiagnosticSet" (
  "id" TEXT NOT NULL,
  "pathId" TEXT NOT NULL,
  "questions" JSONB NOT NULL,
  "skipAtPct" DOUBLE PRECISION NOT NULL DEFAULT 80,
  "fastTrackAtPct" DOUBLE PRECISION NOT NULL DEFAULT 50,
  "updatedById" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PathDiagnosticSet_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PathDiagnosticSet_pathId_key" ON "PathDiagnosticSet"("pathId");

CREATE TABLE "PracticeRunnerProvider" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "languages" JSONB NOT NULL,
  "secretRef" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastCheckedAt" TIMESTAMP(3),
  "lastStatus" TEXT,
  CONSTRAINT "PracticeRunnerProvider_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PracticeRunnerProvider_name_key" ON "PracticeRunnerProvider"("name");

