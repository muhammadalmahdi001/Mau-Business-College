// A40 RPT022 — data-quality report: the latest validation run per entity with failure rate, change from the previous run (improving / worsening) and a flag when the check is older than 35 days.
import { prisma } from "./prisma.js";
import { dataQuality } from "./a40-rpt-rules.js";
import { produce, type Actor, type Opts } from "./report-kit.js";
export const generate = (actor: Actor, opts: Opts = {}) =>
  produce(actor, "data-quality", opts, async (range, now) =>
    dataQuality(
      await prisma.dataValidationReport.findMany({
        where: { createdAt: { lte: range.to } },
        select: { entity: true, rowsChecked: true, failures: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 2000,
      }),
      now,
    ),
  );
