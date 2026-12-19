// A41 ANA028 — intervention outcome tracking: for support interventions opened in a window, how many ended well, how long they took, which are still open too long, and whether learners completed more lessons after than before. Course-scoped for trainers.
import { prisma } from "./prisma.js";
import { interventionOutcomes, outcomeOf, type Interv } from "./a41-ana-rules.js";
import { courseIdsFor, table } from "./analytics-report-kit.js";
import { type Actor } from "./a41-kit.js";
const W = 14 * 86_400_000;
export async function items(
  actor: Actor,
  o: { courseId?: string; days?: number } = {},
  now = new Date(),
): Promise<{ items: Interv[]; users: Map<string, string> }> {
  const ids = await courseIdsFor(actor, o.courseId),
    rows = await prisma.supportIntervention.findMany({
      where: {
        ...(ids ? { courseId: { in: ids } } : {}),
        createdAt: {
          gte: new Date(now.getTime() - Math.min(Math.max(o.days ?? 180, 7), 1095) * 86_400_000),
        },
      },
      take: 3000,
      orderBy: { createdAt: "desc" },
    });
  const stu = await prisma.student.findMany({
      where: { userId: { in: rows.map((r) => r.studentUserId) } },
      select: { id: true, userId: true, fullName: true },
    }),
    byUser = new Map(stu.map((s) => [s.userId, s]));
  const prog = await prisma.lessonProgress.findMany({
      where: { studentId: { in: stu.map((s) => s.id) } },
      select: { studentId: true, completedAt: true },
      take: 200000,
    }),
    by = new Map<string, Date[]>();
  for (const p of prog)
    (by.get(p.studentId) ?? by.set(p.studentId, []).get(p.studentId)!).push(p.completedAt);
  const count = (sid: string | undefined, from: Date, to: Date) =>
    sid ? (by.get(sid) ?? []).filter((d) => d >= from && d <= to).length : 0;
  return {
    items: rows.map((r) => {
      const sid = byUser.get(r.studentUserId)?.id;
      return {
        id: r.id,
        courseId: r.courseId,
        status: r.status,
        reason: r.reason,
        outcome: r.outcome,
        createdAt: r.createdAt,
        closedAt: r.closedAt,
        lessonsBefore: count(sid, new Date(r.createdAt.getTime() - W), r.createdAt),
        lessonsAfter: r.closedAt ? count(sid, r.closedAt, new Date(r.closedAt.getTime() + W)) : 0,
      };
    }),
    users: new Map(stu.map((s) => [s.userId, s.fullName])),
  };
}
export async function report(
  actor: Actor,
  o: { courseId?: string; days?: number } = {},
  now = new Date(),
) {
  const { items: list } = await items(actor, o, now);
  return { courseId: o.courseId ?? null, ...interventionOutcomes(list, now) };
}
export async function asTable(actor: Actor, o: { courseId?: string; days?: number } = {}) {
  const { items: list } = await items(actor, o);
  return table(
    "intervention-outcomes",
    "Intervention outcomes",
    [
      { key: "reason", label: "Reason" },
      { key: "status", label: "Status" },
      { key: "outcome", label: "Outcome" },
      { key: "result", label: "Result" },
      { key: "createdAt", label: "Opened" },
      { key: "closedAt", label: "Closed" },
      { key: "lessonsBefore", label: "Lessons before" },
      { key: "lessonsAfter", label: "Lessons after" },
    ],
    list.map((i) => ({ ...i, result: outcomeOf(i) })),
    "Learner names are left out; open the intervention to see who it is for.",
  );
}
