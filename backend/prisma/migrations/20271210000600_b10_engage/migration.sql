-- Batch B10 registration slips and event RSVPs (additive only).
CREATE TABLE "B10RegistrationSlip" ("id" TEXT NOT NULL,"studentId" TEXT NOT NULL,"termId" TEXT NOT NULL,"version" INTEGER NOT NULL,"reference" TEXT NOT NULL,"snapshot" JSONB NOT NULL,"status" TEXT NOT NULL DEFAULT 'current',"issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "B10RegistrationSlip_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "B10RegistrationSlip_reference_key" ON "B10RegistrationSlip"("reference");
CREATE UNIQUE INDEX "B10RegistrationSlip_studentId_termId_version_key" ON "B10RegistrationSlip"("studentId","termId","version");
CREATE TABLE "B10EventRsvp" ("id" TEXT NOT NULL,"eventId" TEXT NOT NULL,"userId" TEXT NOT NULL,"status" TEXT NOT NULL,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "B10EventRsvp_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "B10EventRsvp_eventId_userId_key" ON "B10EventRsvp"("eventId","userId");
