// A40 RPT026 — quality-improvement report: course improvement actions grouped by where they came from (student feedback, external examiner, audit…) with completion rate, overdue, average days to complete and the number of courses touched.
import { prisma } from "./prisma.js";
import { qualityImprovement } from "./a40-rpt-rules.js";
import { produce, type Actor, type Opts } from "./report-kit.js";
export const generate = (actor: Actor, opts: Opts = {}) =>
  produce(actor, "quality-improvement", opts, async (range, now) =>
    qualityImprovement(
      (
        await prisma.courseImprovementAction.findMany({
          where: { createdAt: { gte: range.from, lte: range.to } },
          select: {
            source: true,
            status: true,
            dueDate: true,
            createdAt: true,
            completedAt: true,
            course: { select: { title: true } },
          },
          take: 10_000,
        })
      ).map((a) => ({
        course: a.course.title,
        source: a.source,
        status: a.status,
        dueDate: a.dueDate,
        createdAt: a.createdAt,
        completedAt: a.completedAt,
      })),
      now,
    ),
  );
