// A42 PATH012-014 — shared performance facts for recommendations: per-unit averages and per-outcome results from graded work, and the lessons that cover each outcome.
import { prisma } from "./prisma.js";
import { unitScores } from "./a42-path-core.js";
import type { UnitPerf } from "./a42-path-rules.js";
export async function unitPerformance(userId: string, unitIds: string[]): Promise<UnitPerf[]> {
  const [best, resp, units, last] = await Promise.all([
    unitScores(userId, unitIds),
    prisma.questionResponse.findMany({
      where: {
        submission: { studentUserId: userId },
        question: { unitId: { in: unitIds }, learningOutcomeId: { not: null } },
        marksAwarded: { not: null },
      },
      select: {
        marksAwarded: true,
        question: {
          select: {
            unitId: true,
            marks: true,
            learningOutcome: { select: { code: true, description: true } },
          },
        },
      },
      take: 8000,
    }),
    prisma.unit.findMany({ where: { id: { in: unitIds } }, select: { id: true, title: true } }),
    prisma.lessonProgress.findMany({
      where: { student: { userId }, lesson: { module: { course: { unitId: { in: unitIds } } } } },
      select: {
        completedAt: true,
        lesson: { select: { module: { select: { course: { select: { unitId: true } } } } } },
      },
      orderBy: { completedAt: "desc" },
      take: 500,
    }),
  ]);
  const by = new Map<string, Map<string, { got: number; max: number; label: string }>>();
  for (const r of resp) {
    const u = r.question.unitId,
      o = r.question.learningOutcome;
    if (!o || !r.question.marks) continue;
    const m = by.get(u) ?? new Map();
    const e = m.get(o.code) ?? { got: 0, max: 0, label: `${o.code} ${o.description}`.slice(0, 90) };
    e.got += r.marksAwarded ?? 0;
    e.max += r.question.marks;
    m.set(o.code, e);
    by.set(u, m);
  }
  const lastAct: Record<string, Date> = {};
  for (const l of last) {
    const u = l.lesson.module.course.unitId;
    if (!lastAct[u]) lastAct[u] = l.completedAt;
  }
  return units
    .filter((u) => best[u.id] != null || by.has(u.id))
    .map((u) => ({
      unitId: u.id,
      title: u.title,
      avgPct: best[u.id] ?? 0,
      results: by.get(u.id)?.size ?? 0,
      outcomes: [...(by.get(u.id)?.values() ?? [])].map((e) => ({
        outcome: e.label,
        pct: e.max ? (e.got / e.max) * 100 : 0,
      })),
      lastActivityDays: lastAct[u.id]
        ? Math.floor((Date.now() - lastAct[u.id].getTime()) / 86_400_000)
        : null,
    }));
}
export const lessonsForUnit = (unitId: string) =>
  prisma.lesson.findMany({
    where: { isPublished: true, module: { course: { unitId } } },
    select: { id: true, title: true, contentType: true, outcomesCovered: true },
    orderBy: { order: "asc" },
    take: 60,
  });
export async function replaceOpen(
  studentId: string,
  kind: string,
  items: {
    unitId?: string | null;
    outcome?: string | null;
    title: string;
    reason: string;
    resourceRef?: string | null;
    rank: number;
  }[],
) {
  await prisma.pathRecommendation.deleteMany({ where: { studentId, kind, status: "open" } });
  if (items.length)
    await prisma.pathRecommendation.createMany({
      data: items.map((i) => ({
        studentId,
        kind,
        unitId: i.unitId ?? null,
        outcome: i.outcome ?? null,
        title: i.title.slice(0, 200),
        reason: i.reason.slice(0, 400),
        resourceRef: i.resourceRef ?? null,
        rank: i.rank,
      })),
    });
  return prisma.pathRecommendation.findMany({
    where: { studentId, kind, status: "open" },
    orderBy: { rank: "asc" },
  });
}
