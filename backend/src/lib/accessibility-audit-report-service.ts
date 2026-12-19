// A40 RPT021 — accessibility audit report: compliance items by area and standard — open, critical/high, overdue, share resolved and average days to resolve — for items raised in the period.
import { prisma } from "./prisma.js";
import { accessibilityAudit } from "./a40-rpt-rules.js";
import { produce, type Actor, type Opts } from "./report-kit.js";
export const generate = (actor: Actor, opts: Opts = {}) =>
  produce(actor, "accessibility-audit", opts, async (range, now) =>
    accessibilityAudit(
      await prisma.accessibilityComplianceItem.findMany({
        where: {
          createdAt: { lte: range.to },
          OR: [{ createdAt: { gte: range.from } }, { status: { not: "resolved" } }],
        },
        select: {
          area: true,
          standard: true,
          severity: true,
          status: true,
          dueAt: true,
          resolvedAt: true,
          createdAt: true,
        },
        take: 10_000,
      }),
      now,
    ),
  );
