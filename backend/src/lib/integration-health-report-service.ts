// A40 RPT019 — integration health report: delivery success, failures, stuck events and processing time per direction (inbound / outbound) over the chosen period, from the integration event log.
import { prisma } from "./prisma.js";
import { integrationHealth } from "./a40-rpt-rules.js";
import { produce, type Actor, type Opts } from "./report-kit.js";
export const generate = (actor: Actor, opts: Opts = {}) =>
  produce(actor, "integration-health", opts, async (range, now) =>
    integrationHealth(
      (await prisma.integrationEvent.findMany({
        where: { createdAt: { gte: range.from, lte: range.to } },
        select: {
          direction: true,
          status: true,
          attempts: true,
          createdAt: true,
          processedAt: true,
          lastError: true,
        },
        take: 20_000,
      })) as never,
      now,
    ),
  );
