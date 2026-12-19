-- A14 (LIVE017) — a BBB live class can be created with server-side recording on, so its recording can be fetched
-- instead of pasted. Additive; existing sessions keep false.
ALTER TABLE "LiveClassSession" ADD COLUMN "recordRequested" BOOLEAN NOT NULL DEFAULT false;
