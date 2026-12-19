// A35 COM014 — live-class reminders: learners enrolled in a course get a reminder one hour and ten minutes before a live class starts (the nearer one replaces the farther when a sweep is late), in their language, in-app and by email, once per class and offset; cancelled sessions send nothing.
import { prisma } from "./prisma.js";
import { LIVE_OFFSETS, dueLiveOffsets, eventNotice, whenLabel } from "./a35-com-rules.js";
import { deliver } from "./delivery-core.js";

export async function sweepLiveClassReminders(now = new Date()) {
  const horizon = new Date(now.getTime() + (LIVE_OFFSETS[0] + 5) * 60_000);
  const sessions = await prisma.liveClassSession.findMany({
    where: { status: "SCHEDULED", scheduledAt: { gt: now, lte: horizon } },
    select: { id: true, title: true, courseId: true, scheduledAt: true },
    take: 300,
  });
  let reminders = 0;
  for (const s of sessions) {
    const sent: number[] = []; // already-sent offsets are enforced by the pipeline's dedupe key (live:<class>:<offset>)
    const offs = dueLiveOffsets(s.scheduledAt, now, sent);
    if (!offs.length) continue;
    const course = await prisma.course.findUnique({
      where: { id: s.courseId },
      select: { unitId: true },
    });
    if (!course) continue;
    const learners = await prisma.enrollment.findMany({
      where: { unitId: course.unitId, status: "in_progress" },
      select: { student: { select: { userId: true } } },
      take: 2000,
    });
    const ids = learners.map((l) => l.student.userId);
    const langs = new Map(
      (
        await prisma.studentPreference.findMany({
          where: { studentUserId: { in: ids } },
          select: { studentUserId: true, language: true, remindersOn: true },
        })
      ).map((p) => [p.studentUserId, p]),
    );
    for (const uid of ids) {
      const p = langs.get(uid);
      if (p?.remindersOn === false) continue;
      const c = eventNotice("live", p?.language ?? "en", {
        title: s.title,
        when: whenLabel(s.scheduledAt, now),
      });
      for (const off of offs) {
        const r = await deliver({
          userId: uid,
          title: c.title,
          body: c.body,
          category: "live_class",
          channels: ["in_app", "email"],
          ref: `live:${s.id}:${off}`,
          dedupeWindowMin: 3 * 60,
          now,
        });
        if (r.some((x) => x.status === "sent" || x.status === "deferred")) reminders++;
      }
    }
  }
  return { sessions: sessions.length, reminders };
}
let timer: NodeJS.Timeout | null = null;
export function startLiveReminderSweep(): boolean {
  if (timer || process.env.LIVE_REMINDER_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepLiveClassReminders().catch((e) => console.error("[live-reminders]", e)),
    5 * 60_000,
  );
  timer.unref?.();
  return true;
}
export function stopLiveReminderSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
