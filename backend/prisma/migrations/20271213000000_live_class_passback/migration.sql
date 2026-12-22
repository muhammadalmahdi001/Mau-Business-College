CREATE TABLE "LiveClassPassbackBatch" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiveClassPassbackBatch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LiveClassPassbackBatch_eventId_key" ON "LiveClassPassbackBatch"("eventId");
CREATE INDEX "LiveClassPassbackBatch_kind_receivedAt_idx" ON "LiveClassPassbackBatch"("kind", "receivedAt");
