// A41 GAM004 — optional learning challenges. A trainer (for a course) or coordinator (institution-wide) sets a time-boxed challenge: do N lessons / hand in N assignments / post N times / earn N points / do N revision sessions. Learners opt in; progress is counted from real activity inside the challenge window; finishing pays the reward points once. Nobody is enrolled automatically. The sweep closes ended challenges.
import { prisma } from "./prisma.js";
import { challengeDone, challengeProblem, challengeState, METRICS } from "./a41-gam-rules.js";
import { effective } from "./gamification-configuration-service.js";
import { audit, fail, mustBeStudent, notify, scopeOf, type Actor } from "./a41-kit.js";
import { canTeachCourse } from "./course-access.js";
export const metrics = () => METRICS;
export async function create(
  actor: Actor,
  o: {
    courseId?: string;
    title: string;
    description: string;
    metric: string;
    target: number;
    rewardPoints: number;
    startsAt: string;
    endsAt: string;
  },
  now = new Date(),
) {
  const startsAt = new Date(o.startsAt),
    endsAt = new Date(o.endsAt),
    bad = challengeProblem({ ...o, startsAt, endsAt }, now);
  if (bad) return fail(400, bad);
  if (
    o.courseId
      ? !(await canTeachCourse(actor, o.courseId)) &&
        !["SUPER_ADMIN", "PROGRAMME_COORDINATOR"].includes(actor.role)
      : !["SUPER_ADMIN", "PROGRAMME_COORDINATOR"].includes(actor.role)
  )
    return fail(
      403,
      o.courseId
        ? "You don't teach this course."
        : "Only coordinators make institution-wide challenges.",
    );
  if (!(await effective(o.courseId)).challengesEnabled)
    return fail(409, "Challenges are switched off here.");
  const row = await prisma.learningChallenge.create({
    data: {
      courseId: o.courseId ?? null,
      title: o.title.trim(),
      description: o.description.trim(),
      metric: o.metric,
      target: o.target,
      rewardPoints: o.rewardPoints,
      startsAt,
      endsAt,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "CHALLENGE_CREATED", "LearningChallenge", row.id, {
    courseId: o.courseId ?? null,
  });
  return row;
}
export async function available(actor: Actor, now = new Date()) {
  const st = await mustBeStudent(actor),
    scope = await scopeOf(actor);
  const rows = await prisma.learningChallenge.findMany({
      where: {
        active: true,
        endsAt: { gt: now },
        OR: [{ courseId: null }, { courseId: { in: scope.courseIds } }],
      },
      orderBy: { endsAt: "asc" },
      take: 50,
    }),
    mine = new Map(
      (
        await prisma.challengeParticipation.findMany({
          where: { studentId: st.id, challengeId: { in: rows.map((r) => r.id) } },
        })
      ).map((p) => [p.challengeId, p]),
    );
  return rows.map((c) => ({
    id: c.id,
    title: c.title,
    description: c.description,
    metric: c.metric,
    target: c.target,
    rewardPoints: c.rewardPoints,
    startsAt: c.startsAt,
    endsAt: c.endsAt,
    state: challengeState(c, now),
    joined: mine.has(c.id),
    progress: mine.get(c.id)?.progress ?? 0,
    completed: !!mine.get(c.id)?.completedAt,
  }));
}
export async function join(actor: Actor, id: string, now = new Date()) {
  const st = await mustBeStudent(actor),
    c = await prisma.learningChallenge.findUnique({ where: { id } });
  if (!c) return fail(404, "Challenge not found.");
  if (challengeState(c, now) === "ended" || challengeState(c, now) === "closed")
    return fail(409, "This challenge has ended.");
  const scope = await scopeOf(actor);
  if (c.courseId && !scope.courseIds.includes(c.courseId))
    return fail(403, "That challenge is for another course.");
  const row = await prisma.challengeParticipation.upsert({
    where: { challengeId_studentId: { challengeId: id, studentId: st.id } },
    create: { challengeId: id, studentId: st.id },
    update: {},
  });
  await progressFor(st, c.courseId, now);
  return row;
}
export async function leave(actor: Actor, id: string) {
  const st = await mustBeStudent(actor);
  const r = await prisma.challengeParticipation.deleteMany({
    where: { challengeId: id, studentId: st.id, completedAt: null },
  });
  return { left: r.count > 0 };
}
async function count(
  metric: string,
  st: { id: string; userId: string },
  courseId: string | null,
  from: Date,
  to: Date,
) {
  const cw = courseId ? { courseId } : {};
  switch (metric) {
    case "lessons_completed":
      return prisma.pointEvent.count({
        where: {
          studentId: st.id,
          source: "lesson_complete",
          createdAt: { gte: from, lte: to },
          ...cw,
        },
      });
    case "assignments_submitted":
      return prisma.pointEvent.count({
        where: {
          studentId: st.id,
          source: "assignment_submit",
          createdAt: { gte: from, lte: to },
          ...cw,
        },
      });
    case "forum_posts":
      return prisma.pointEvent.count({
        where: { studentId: st.id, source: "forum_post", createdAt: { gte: from, lte: to }, ...cw },
      });
    case "revision_sessions":
      return prisma.pointEvent.count({
        where: {
          studentId: st.id,
          source: "revision_session",
          createdAt: { gte: from, lte: to },
          ...cw,
        },
      });
    default:
      return (
        (
          await prisma.pointEvent.aggregate({
            where: {
              studentId: st.id,
              source: { notIn: ["challenge_complete", "milestone"] },
              createdAt: { gte: from, lte: to },
              ...cw,
            },
            _sum: { points: true },
          })
        )._sum.points ?? 0
      );
  }
}
export async function progressFor(
  st: { id: string; userId: string },
  courseId: string | null,
  now = new Date(),
) {
  const parts = await prisma.challengeParticipation.findMany({
    where: { studentId: st.id, completedAt: null },
    take: 50,
  });
  const done: string[] = [];
  for (const p of parts) {
    const c = await prisma.learningChallenge.findUnique({ where: { id: p.challengeId } });
    if (!c || challengeState(c, now) !== "running") continue;
    const n = await count(c.metric, st, c.courseId, c.startsAt, c.endsAt),
      finished = challengeDone(n, c.target);
    await prisma.challengeParticipation.update({
      where: { id: p.id },
      data: { progress: n, ...(finished ? { completedAt: now } : {}) },
    });
    if (finished) {
      done.push(c.title);
      const { record } = await import("./learning-achievement-point-service.js");
      await record(
        st,
        {
          courseId: c.courseId,
          trigger: "challenge_complete",
          sourceRef: c.id,
          reason: `Challenge: ${c.title}`,
        },
        { effects: false, points: c.rewardPoints },
      );
      await (
        await import("./progress-celebration-service.js")
      ).create(st, "challenge", "Challenge complete", `You finished "${c.title}".`, c.courseId);
    }
  }
  return { completed: done };
}
export async function sweep(now = new Date()) {
  const ended = await prisma.learningChallenge.updateMany({
    where: { active: true, endsAt: { lt: now } },
    data: { active: false },
  });
  const soon = await prisma.learningChallenge.findMany({
    where: { active: true, endsAt: { gt: now, lt: new Date(now.getTime() + 86_400_000) } },
    take: 50,
  });
  let reminded = 0;
  for (const c of soon) {
    const open = await prisma.challengeParticipation.findMany({
      where: { challengeId: c.id, completedAt: null },
      take: 200,
    });
    for (const p of open) {
      const u = await prisma.student.findUnique({
        where: { id: p.studentId },
        select: { userId: true },
      });
      if (u) {
        await notify(
          u.userId,
          `Challenge ends soon: ${c.title}`,
          `You are at ${p.progress} of ${c.target}. It closes tomorrow.`,
        );
        reminded++;
      }
    }
  }
  return { closed: ended.count, reminded };
}
export async function results(actor: Actor, id: string) {
  const c = await prisma.learningChallenge.findUnique({ where: { id } });
  if (!c) return fail(404, "Challenge not found.");
  const scope = await scopeOf(actor);
  if (!scope.staff || (c.courseId && !scope.all && !scope.courseIds.includes(c.courseId)))
    return fail(403, "Not allowed.");
  const parts = await prisma.challengeParticipation.findMany({
    where: { challengeId: id },
    take: 2000,
  });
  return {
    title: c.title,
    joined: parts.length,
    completed: parts.filter((p) => p.completedAt).length,
    averageProgress: parts.length
      ? Math.round(parts.reduce((n, p) => n + Math.min(p.progress, c.target), 0) / parts.length)
      : 0,
    target: c.target,
  };
}
