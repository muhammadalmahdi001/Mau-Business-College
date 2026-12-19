// A41 GAM003 — learning streak indicators. The streak is rebuilt from the learner's real activity days (lessons completed, work handed in, forum posts, attendance); one missed day is forgiven by a "freeze" (one in stock, one more earned for each 7-day run, never more than 2). The indicator says current, longest, freezes left and whether today still needs activity. Respects the institution/course streak switch and the learner's "hide game features" choice.
import { prisma } from "./prisma.js";
import { replayStreak } from "./a41-gam-rules.js";
import { effective } from "./gamification-configuration-service.js";
import { addDays, dayKey, mustBeStudent, type Actor } from "./a41-kit.js";
export async function activityDays(studentId: string, userId: string, now = new Date()) {
  const since = addDays(now, -150),
    [lp, subs, posts, att] = await Promise.all([
      prisma.lessonProgress.findMany({
        where: { studentId, completedAt: { gte: since } },
        select: { completedAt: true },
        take: 3000,
      }),
      prisma.submission.findMany({
        where: { studentUserId: userId, isDraft: false, submittedAt: { gte: since } },
        select: { submittedAt: true },
        take: 3000,
      }),
      prisma.forumPost.findMany({
        where: { authorId: userId, createdAt: { gte: since } },
        select: { createdAt: true },
        take: 3000,
      }),
      prisma.attendanceRecord.findMany({
        where: { studentId, present: true, sessionDate: { gte: since } },
        select: { sessionDate: true },
        take: 3000,
      }),
    ]);
  return [
    ...lp.map((x) => dayKey(x.completedAt)),
    ...subs.map((x) => dayKey(x.submittedAt)),
    ...posts.map((x) => dayKey(x.createdAt)),
    ...att.map((x) => dayKey(x.sessionDate)),
  ];
}
export async function refresh(studentId: string, now = new Date()) {
  const st = await prisma.student.findUnique({
    where: { id: studentId },
    select: { userId: true },
  });
  if (!st) return null;
  const r = replayStreak(await activityDays(studentId, st.userId, now), dayKey(now));
  await prisma.learningStreak.upsert({
    where: { studentId },
    create: {
      studentId,
      current: r.current,
      longest: r.longest,
      lastActiveDay: r.lastActiveDay,
      freezesLeft: r.freezesLeft,
    },
    update: {
      current: r.current,
      longest: r.longest,
      lastActiveDay: r.lastActiveDay,
      freezesLeft: r.freezesLeft,
      updatedAt: new Date(),
    },
  });
  return r;
}
export async function mine(actor: Actor, now = new Date()) {
  const st = await mustBeStudent(actor),
    [cfg, pref] = await Promise.all([
      effective(null),
      prisma.gamificationPreference.findUnique({ where: { studentId: st.id } }),
    ]);
  if (!cfg.enabled || !cfg.streaksEnabled || pref?.hideAll) return { enabled: false };
  const r = await refresh(st.id, now);
  return {
    enabled: true,
    ...r,
    message:
      !r || r.current === 0
        ? "Start a new streak with any learning activity today."
        : r.activeToday
          ? `${r.current}-day streak. Today is done.`
          : r.atRisk
            ? `${r.current}-day streak. Do something today to keep it.`
            : `${r.current}-day streak.`,
  };
}
