-- A30 (SUP001) — link a ticket to the shared institutional support service. Additive; nullable.
ALTER TABLE "HelpdeskTicket" ADD COLUMN "externalRef" TEXT;
CREATE UNIQUE INDEX "HelpdeskTicket_externalRef_key" ON "HelpdeskTicket"("externalRef");
