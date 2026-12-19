// A41 GAM005/GAM006 — shared milestone plumbing: define, list with the learner's progress, and award newly reached ones once (reward points, celebration).
import { prisma } from "./prisma.js";
import { milestoneProblem } from "./a41-gam-rules.js";
import { audit, fail, mustBeStudent, scopeOf, type Actor } from "./a41-kit.js";
import { canTeachCourse } from "./course-access.js";
export async function define(
  actor: Actor,
  kind: "revision" | "competency",
  o: { courseId?: string; title: string; threshold: number; rewardPoints: number },
) {
  const bad = milestoneProblem({ kind, ...o }, kind);
  if (bad) return fail(400, bad);
  if (
    o.courseId
      ? !(await canTeachCourse(actor, o.courseId)) &&
        !["SUPER_ADMIN", "PROGRAMME_COORDINATOR"].includes(actor.role)
      : !["SUPER_ADMIN", "PROGRAMME_COORDINATOR"].includes(actor.role)
  )
    return fail(403, "You can set milestones only for courses you teach.");
  const dup = await prisma.achievementMilestone.findFirst({
    where: { kind, courseId: o.courseId ?? null, threshold: o.threshold, active: true },
  });
  if (dup) return fail(409, "There is already a milestone at that number.");
  const row = await prisma.achievementMilestone.create({
    data: {
      kind,
      courseId: o.courseId ?? null,
      title: o.title.trim(),
      threshold: o.threshold,
      rewardPoints: o.rewardPoints,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "MILESTONE_DEFINED", "AchievementMilestone", row.id, { kind });
  return row;
}
export async function listWithProgress(
  actor: Actor,
  kind: string,
  count: (courseId: string | null, studentId: string, userId: string) => Promise<number>,
) {
  const st = await mustBeStudent(actor),
    scope = await scopeOf(actor),
    ms = await prisma.achievementMilestone.findMany({
      where: {
        kind,
        active: true,
        OR: [{ courseId: null }, { courseId: { in: scope.courseIds } }],
      },
      orderBy: [{ courseId: "asc" }, { threshold: "asc" }],
      take: 100,
    }),
    got = new Map(
      (
        await prisma.milestoneReached.findMany({
          where: { studentId: st.id, milestoneId: { in: ms.map((m) => m.id) } },
        })
      ).map((r) => [r.milestoneId, r.reachedAt]),
    );
  const out = [];
  for (const m of ms) {
    const n = await count(m.courseId, st.id, st.userId);
    out.push({
      id: m.id,
      title: m.title,
      courseId: m.courseId,
      threshold: m.threshold,
      rewardPoints: m.rewardPoints,
      current: Math.min(n, m.threshold),
      reached: got.has(m.id),
      reachedAt: got.get(m.id) ?? null,
    });
  }
  return out;
}
export async function award(
  student: { id: string; userId: string },
  kind: string,
  courseId: string | null,
  count: (courseId: string | null) => Promise<number>,
) {
  const ms = await prisma.achievementMilestone.findMany({
      where: { kind, active: true, OR: [{ courseId: null }, ...(courseId ? [{ courseId }] : [])] },
      take: 100,
    }),
    reached = new Set(
      (
        await prisma.milestoneReached.findMany({
          where: { studentId: student.id, milestoneId: { in: ms.map((m) => m.id) } },
          select: { milestoneId: true },
        })
      ).map((r) => r.milestoneId),
    ),
    newly: string[] = [];
  const cache = new Map<string | null, number>(),
    n = async (c: string | null) => {
      if (!cache.has(c)) cache.set(c, await count(c));
      return cache.get(c) as number;
    };
  for (const m of ms) {
    if (reached.has(m.id) || (await n(m.courseId)) < m.threshold) continue;
    try {
      await prisma.milestoneReached.create({ data: { milestoneId: m.id, studentId: student.id } });
    } catch {
      continue;
    }
    newly.push(m.title);
    const { record } = await import("./learning-achievement-point-service.js");
    await record(
      student,
      {
        courseId: ms.find((x) => x.id === m.id)?.courseId ?? courseId,
        trigger: "milestone",
        sourceRef: m.id,
        reason: `Milestone: ${m.title}`,
      },
      { effects: false, points: ms.find((x) => x.id === m.id)?.rewardPoints ?? 0 },
    );
    await (
      await import("./progress-celebration-service.js")
    ).create(student, "milestone", "Milestone reached", m.title, courseId);
  }
  return newly;
}
