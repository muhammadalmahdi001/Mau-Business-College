// A41 GAM007 — progress celebrations. When a level, challenge, milestone or goal is reached a celebration is queued for the learner; the screen shows unseen ones once and marks them seen. Nothing is queued when celebrations are off for the course, or the learner muted them or hid all game features; reduced-motion learners get a plain message flag.
import { prisma } from "./prisma.js";
import { DEFAULT_PREF, shouldCelebrate } from "./a41-gam-rules.js";
import { effective } from "./gamification-configuration-service.js";
import * as notifier from "./gamification-achievement-notification-service.js";
import { mustBeStudent, type Actor } from "./a41-kit.js";
export async function create(
  student: { id: string; userId: string },
  kind: string,
  title: string,
  message: string,
  courseId: string | null,
) {
  const [cfg, pref] = await Promise.all([
    effective(courseId),
    prisma.gamificationPreference.findUnique({ where: { studentId: student.id } }),
  ]);
  if (
    !shouldCelebrate({ ...DEFAULT_PREF, ...(pref ?? {}) }, cfg.enabled && cfg.celebrationsEnabled)
  )
    return null;
  const recent = await prisma.celebrationEvent.findFirst({
    where: {
      studentId: student.id,
      kind,
      title,
      createdAt: { gte: new Date(Date.now() - 600_000) },
    },
  });
  if (recent) return recent;
  const row = await prisma.celebrationEvent.create({
    data: { studentId: student.id, kind, title, message },
  });
  await notifier.deliver(student, `Achievement: ${title}`, message);
  return row;
}
export async function unseen(actor: Actor) {
  const st = await mustBeStudent(actor),
    pref = await prisma.gamificationPreference.findUnique({ where: { studentId: st.id } });
  if (pref?.hideAll || pref?.muteCelebrations)
    return { items: [], reduceMotion: !!pref?.reduceMotion };
  const rows = await prisma.celebrationEvent.findMany({
    where: { studentId: st.id, seenAt: null },
    orderBy: { createdAt: "asc" },
    take: 5,
  });
  return {
    reduceMotion: !!pref?.reduceMotion,
    items: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      message: r.message,
      at: r.createdAt,
    })),
  };
}
export async function markSeen(actor: Actor, ids: string[]) {
  const st = await mustBeStudent(actor),
    r = await prisma.celebrationEvent.updateMany({
      where: { id: { in: ids.slice(0, 20) }, studentId: st.id, seenAt: null },
      data: { seenAt: new Date() },
    });
  return { seen: r.count };
}
export async function history(actor: Actor) {
  const st = await mustBeStudent(actor);
  return prisma.celebrationEvent.findMany({
    where: { studentId: st.id },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
}
