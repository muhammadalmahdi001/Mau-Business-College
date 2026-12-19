// A40 DASH004 — academic coordinator dashboard: course approvals waiting, improvement actions open or overdue, courses with no trainer, integrity cases under review, recent board ratifications.
import { prisma } from "./prisma.js";
import { block, gate, safe, type Actor } from "./role-dashboard-kit.js";
export async function summary(actor: Actor, now = new Date()) {
  gate("academic-coordinator", actor);
  const [approvals, actions, noTrainer, integrity, ratified] = await Promise.all([
    safe(
      prisma.courseApproval.findMany({
        where: { status: "pending" },
        include: { course: { select: { title: true } } },
        orderBy: { createdAt: "asc" },
        take: 30,
      }),
      [],
    ),
    safe(
      prisma.courseImprovementAction.findMany({
        where: { status: { in: ["OPEN", "IN_PROGRESS"] } },
        include: { course: { select: { title: true } } },
        orderBy: { createdAt: "asc" },
        take: 60,
      }),
      [],
    ),
    safe(
      prisma.course.findMany({
        where: { trainerId: null, archivedAt: null, isTemplate: false, publishedAt: { not: null } },
        select: { id: true, title: true, publishedAt: true },
        take: 30,
      } as never),
      [] as { id: string; title: string; publishedAt: Date | null }[],
    ),
    safe(prisma.integrityCase.count({ where: { status: "under_review" } }), 0),
    safe(
      prisma.examBoardRatification.count({
        where: { ratifiedAt: { gte: new Date(now.getTime() - 90 * 86_400_000) } },
      }),
      0,
    ),
  ]);
  const overdue = actions.filter((a) => a.dueDate && a.dueDate < now);
  return {
    role: "academic-coordinator",
    generatedAt: now,
    blocks: [
      block(
        "Course approvals waiting",
        approvals.length,
        approvals.map((a) => ({ id: a.id, title: a.course.title, at: a.createdAt })),
        now,
      ),
      block(
        "Improvement actions open",
        actions.length,
        actions.map((a) => ({ id: a.id, title: `${a.course.title}: ${a.title}`, at: a.createdAt })),
        now,
      ),
      block(
        "Improvement actions overdue",
        overdue.length,
        overdue.map((a) => ({
          id: a.id,
          title: `${a.course.title}: ${a.title}`,
          at: a.dueDate as Date,
        })),
        now,
      ),
      block(
        "Published courses without a trainer",
        noTrainer.length,
        noTrainer.map((c) => ({ id: c.id, title: c.title, at: c.publishedAt ?? now })),
        now,
      ),
      block("Integrity cases under review", integrity),
      block("Board ratifications (90 days)", ratified),
    ],
  };
}
