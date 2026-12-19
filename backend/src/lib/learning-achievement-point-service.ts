// A41 GAM001 — learning achievement points. A ledger (`PointEvent`) with one row per learning action; the unique key (student, source, sourceRef) makes every award idempotent. `record` applies the course's rule (or default), the daily cap and the anti-abuse guard, and respects the course/institution switch; `sync` back-fills from real activity (lessons completed, assignments handed in on time, quizzes passed, forum posts, attendance) over the last 60 days; `summary` gives total, level and recent events. Effects (streak, challenges, milestones, celebration, notification) run after a grant.
import { prisma } from "./prisma.js";
import { MIN_FORUM_CHARS, capFor, grantable, levelOf, pointsFor } from "./a41-gam-rules.js";
import { effective } from "./gamification-configuration-service.js";
import { ruleFor } from "./trainer-achievement-rule-service.js";
import * as abuse from "./gamification-anti-abuse-service.js";
import { addDays, mustBeStudent, scopeOf, type Actor } from "./a41-kit.js";
export type Grant = {
  courseId: string | null;
  trigger: string;
  sourceRef: string;
  reason?: string;
  at?: Date;
};
export async function record(
  student: { id: string; userId: string },
  g: Grant,
  o: { effects?: boolean; points?: number } = {},
) {
  const cfg = await effective(g.courseId);
  if (!cfg.enabled || !cfg.pointsEnabled) return { granted: 0, status: "off" as const };
  const exists = await prisma.pointEvent.findUnique({
    where: {
      studentId_source_sourceRef: {
        studentId: student.id,
        source: g.trigger,
        sourceRef: g.sourceRef,
      },
    },
    select: { id: true },
  });
  if (exists) return { granted: 0, status: "duplicate" as const };
  const guard = await abuse.check(student.id, g.at);
  if (guard.blocked) return { granted: 0, status: "held_for_review" as const };
  const rule = await ruleFor(g.courseId, g.trigger),
    base = o.points ?? pointsFor(g.trigger, rule),
    startOfDay = new Date(
      Date.UTC(
        (g.at ?? new Date()).getUTCFullYear(),
        (g.at ?? new Date()).getUTCMonth(),
        (g.at ?? new Date()).getUTCDate(),
      ),
    );
  const today =
    (
      await prisma.pointEvent.aggregate({
        where: {
          studentId: student.id,
          source: g.trigger,
          createdAt: { gte: startOfDay },
          ...(g.courseId ? { courseId: g.courseId } : {}),
        },
        _sum: { points: true },
      })
    )._sum.points ?? 0;
  const pts = o.points !== undefined ? o.points : grantable(base, today, capFor(g.trigger, rule));
  if (pts <= 0 && o.points === undefined)
    return { granted: 0, status: base <= 0 ? ("no_points" as const) : ("daily_cap" as const) };
  try {
    await prisma.pointEvent.create({
      data: {
        studentId: student.id,
        courseId: g.courseId,
        source: g.trigger,
        sourceRef: g.sourceRef,
        points: pts,
        reason: g.reason ?? g.trigger.replace(/_/g, " "),
        createdAt: g.at ?? new Date(),
      },
    });
  } catch {
    return { granted: 0, status: "duplicate" as const };
  }
  if (o.effects !== false) await afterGrant(student, g, pts);
  return { granted: pts, status: "granted" as const };
}
async function afterGrant(student: { id: string; userId: string }, g: Grant, pts: number) {
  const run = async (f: () => Promise<unknown>) => {
    try {
      await f();
    } catch {
      /* an effect failing never undoes the award */
    }
  };
  await run(async () => (await import("./learning-streak-service.js")).refresh(student.id));
  await run(async () =>
    (await import("./optional-learning-challenge-service.js")).progressFor(student, g.courseId),
  );
  await run(async () =>
    (await import("./revision-milestone-service.js")).check(student, g.courseId),
  );
  await run(async () =>
    (await import("./competency-milestone-service.js")).check(student, g.courseId),
  );
  await run(async () => {
    const lv = levelOf(
        (
          await prisma.pointEvent.aggregate({
            where: { studentId: student.id },
            _sum: { points: true },
          })
        )._sum.points ?? 0,
      ),
      before = levelOf(
        ((
          await prisma.pointEvent.aggregate({
            where: { studentId: student.id },
            _sum: { points: true },
          })
        )._sum.points ?? 0) - pts,
      );
    if (lv.level > before.level)
      await (
        await import("./progress-celebration-service.js")
      ).create(
        student,
        "level_up",
        `Level ${lv.level} reached`,
        `You moved up to level ${lv.level}. Keep going at your own pace.`,
        g.courseId,
      );
  });
}
export async function sync(actor: Actor, now = new Date()) {
  const st = await mustBeStudent(actor),
    since = addDays(now, -60),
    scope = await scopeOf(actor);
  let granted = 0;
  const lp = await prisma.lessonProgress.findMany({
    where: { studentId: st.id, completedAt: { gte: since } },
    select: {
      id: true,
      completedAt: true,
      lesson: { select: { module: { select: { courseId: true } } } },
    },
    take: 500,
  });
  for (const r of lp)
    granted += (
      await record(
        st,
        {
          courseId: r.lesson.module.courseId,
          trigger: "lesson_complete",
          sourceRef: r.id,
          at: r.completedAt,
        },
        { effects: false },
      )
    ).granted;
  const subs = await prisma.submission.findMany({
    where: { studentUserId: st.userId, isDraft: false, submittedAt: { gte: since } },
    select: {
      id: true,
      submittedAt: true,
      score: true,
      assignment: { select: { courseId: true, dueAt: true } },
      assessment: { select: { courseId: true, totalMarks: true } },
    },
    take: 500,
  });
  for (const s of subs) {
    if (s.assignment) {
      granted += (
        await record(
          st,
          {
            courseId: s.assignment.courseId,
            trigger: "assignment_submit",
            sourceRef: s.id,
            at: s.submittedAt,
          },
          { effects: false },
        )
      ).granted;
      if (s.submittedAt <= s.assignment.dueAt)
        granted += (
          await record(
            st,
            {
              courseId: s.assignment.courseId,
              trigger: "assignment_on_time",
              sourceRef: s.id,
              at: s.submittedAt,
            },
            { effects: false },
          )
        ).granted;
    } else if (s.assessment && s.score !== null && s.score >= s.assessment.totalMarks * 0.5)
      granted += (
        await record(
          st,
          {
            courseId: s.assessment.courseId,
            trigger: "quiz_pass",
            sourceRef: s.id,
            at: s.submittedAt,
          },
          { effects: false },
        )
      ).granted;
  }
  const posts = await prisma.forumPost.findMany({
    where: { authorId: st.userId, createdAt: { gte: since } },
    select: { id: true, body: true, createdAt: true, forum: { select: { courseId: true } } },
    take: 300,
  });
  for (const p of posts)
    if (p.body.trim().length >= MIN_FORUM_CHARS)
      granted += (
        await record(
          st,
          { courseId: p.forum.courseId, trigger: "forum_post", sourceRef: p.id, at: p.createdAt },
          { effects: false },
        )
      ).granted;
  const att = await prisma.attendanceRecord.findMany({
    where: { studentId: st.id, present: true, sessionDate: { gte: since } },
    select: { id: true, courseId: true, sessionDate: true },
    take: 300,
  });
  for (const a of att)
    granted += (
      await record(
        st,
        { courseId: a.courseId, trigger: "attendance_present", sourceRef: a.id, at: a.sessionDate },
        { effects: false },
      )
    ).granted;
  const rev = await prisma.studyEvent.findMany({
    where: { userId: st.userId, kind: "revision", endsAt: { gte: since, lte: now } },
    select: { id: true, courseId: true, endsAt: true },
    take: 200,
  });
  for (const r of rev)
    granted += (
      await record(
        st,
        { courseId: r.courseId, trigger: "revision_session", sourceRef: r.id, at: r.endsAt },
        { effects: false },
      )
    ).granted;
  if (granted > 0)
    await afterGrant(
      st,
      { courseId: scope.courseIds[0] ?? null, trigger: "sync", sourceRef: "sync" },
      granted,
    );
  return { granted };
}
export async function summary(actor: Actor, courseId?: string) {
  const st = await mustBeStudent(actor),
    where = { studentId: st.id, ...(courseId ? { courseId } : {}) };
  const [sum, recent, byCourse] = await Promise.all([
    prisma.pointEvent.aggregate({ where, _sum: { points: true } }),
    prisma.pointEvent.findMany({
      where: { ...where, points: { gt: 0 } },
      orderBy: { createdAt: "desc" },
      take: 15,
      select: { source: true, points: true, reason: true, createdAt: true },
    }),
    prisma.pointEvent.groupBy({
      by: ["courseId"],
      where: { studentId: st.id },
      _sum: { points: true },
    }),
  ]);
  const total = sum._sum.points ?? 0;
  return {
    total,
    ...levelOf(total),
    recent,
    byCourse: byCourse.map((c) => ({ courseId: c.courseId, points: c._sum.points ?? 0 })),
  };
}
