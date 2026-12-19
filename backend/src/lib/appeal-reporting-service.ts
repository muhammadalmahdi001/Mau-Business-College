// A40 APL018 — appeal reporting. Appeals by type: filed, decided, open, upheld %, average days to decide and how many are still open past the review deadline from the active workflow. Runs through the report hub (permissions, periods, filters, PDF / XLSX / CSV, versions, access log).
import { prisma } from "./prisma.js";
import { appealsTable, totalSlaDays } from "./a40-apl-rules.js";
import { activeStages } from "./appeal-workflow-config-service.js";
import { produce, type Actor, type Opts } from "./report-kit.js";
export const generate = (actor: Actor, opts: Opts = {}) =>
  produce(actor, "appeals", opts, async (range, now) =>
    appealsTable(
      await prisma.appeal.findMany({
        where: { createdAt: { gte: range.from, lte: range.to } },
        select: { type: true, status: true, outcome: true, createdAt: true, decidedAt: true },
        take: 20_000,
      }),
      totalSlaDays(await activeStages()),
      now,
    ),
  );
