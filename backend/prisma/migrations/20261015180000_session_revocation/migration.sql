-- A4: IAM012/IAM020 — session revocation. Tokens issued before User.sessionsValidFrom stop working.
ALTER TABLE "User" ADD COLUMN "sessionsValidFrom" TIMESTAMP(3);
