// A34 CAL010 — assessment event reminders: every 15 minutes, learners who haven't taken an assessment get an in-app reminder 24 hours and 1 hour before it opens or closes (the nearest one only), in their language (STU040); each is created once.
import { prisma } from "./prisma.js";
import { assessmentEvents, dueEventReminders, REMINDER_OFFSETS } from "./a34-cal-rules.js";
import { reminderText } from "./a34-stu-rules.js";
import { deliverExamReminder } from "./exam-reminder-service.js"; // A35 COM012

export async function sweepAssessmentReminders(now = new Date()) {
  const horizon = new Date(now.getTime() + (REMINDER_OFFSETS[0] + 5) * 60_000);
  const as = await prisma.assessment.findMany({
    where: {
      isDraft: false,
      OR: [
        { opensAt: { gt: now, lte: horizon } },
        { scheduledAt: { gt: now, lte: horizon } },
        { closesAt: { gt: now, lte: horizon } },
      ],
    },
    select: {
      id: true,
      title: true,
      type: true,
      courseId: true,
      scheduledAt: true,
      opensAt: true,
      closesAt: true,
    },
    take: 500,
  });
  const events = assessmentEvents(as, now);
  if (!events.length) return { assessments: 0, created: 0 };
  let created = 0;
  const courses = await prisma.course.findMany({
    where: { id: { in: as.map((a) => a.courseId) } },
    select: { id: true, unitId: true },
  });
  const unitOf = new Map(courses.map((c) => [c.id, c.unitId]));
  const courseOf = new Map(as.map((a) => [a.id, a.courseId]));
  for (const ev of events) {
    const unitId = unitOf.get(courseOf.get(ev.assessmentId)!);
    if (!unitId) continue;
    const learners = await prisma.enrollment.findMany({
      where: { unitId, status: "in_progress" },
      select: { student: { select: { userId: true } } },
      take: 2000,
    });
    const userIds = learners.map((l) => l.student.userId);
    const have = await prisma.assessmentEventReminder.findMany({
      where: { assessmentId: ev.assessmentId, userId: { in: userIds }, kind: ev.kind },
      select: { userId: true, kind: true, offsetMinutes: true },
    });
    const byUser = new Map<string, Set<string>>();
    for (const h of have)
      byUser.set(
        h.userId,
        (byUser.get(h.userId) ?? new Set()).add(`${ev.assessmentId}:${h.kind}:${h.offsetMinutes}`),
      );
    const taken = new Set(
      (
        await prisma.submission.findMany({
          where: { assessmentId: ev.assessmentId, studentUserId: { in: userIds } },
          select: { studentUserId: true },
        })
      ).map((s) => s.studentUserId),
    );
    const prefs = new Map(
      (
        await prisma.studentPreference.findMany({
          where: { studentUserId: { in: userIds } },
          select: { studentUserId: true, language: true, remindersOn: true },
        })
      ).map((p) => [p.studentUserId, p]),
    );
    for (const uid of userIds) {
      if (ev.kind === "closes" && taken.has(uid)) continue;
      if (prefs.get(uid)?.remindersOn === false) continue;
      const due = dueEventReminders([ev], now, byUser.get(uid) ?? new Set());
      if (!due.length) continue;
      const d = due[0];
      try {
        await prisma.assessmentEventReminder.create({
          data: {
            userId: uid,
            assessmentId: d.assessmentId,
            kind: d.kind,
            offsetMinutes: d.offsetMinutes,
          },
        });
      } catch {
        continue;
      }
      const txt = reminderText(
        prefs.get(uid)?.language ?? "en",
        "assignment",
        `${d.title} ${d.kind === "opens" ? "opens" : "closes"} in ${d.offsetMinutes >= 1440 ? "24 hours" : "1 hour"}`,
      );
      await deliverExamReminder(uid, txt.title, txt.body, d.assessmentId, d.kind, d.offsetMinutes);
      created++; // A35 COM012: tracked, consent-aware, in-app + email
    }
  }
  return { assessments: as.length, created };
}
let timer: NodeJS.Timeout | null = null;
export function startAssessmentReminderSweep(): boolean {
  if (timer || process.env.ASSESSMENT_REMINDER_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepAssessmentReminders().catch((e) => console.error("[assessment-reminders]", e)),
    15 * 60_000,
  );
  timer.unref?.();
  return true;
}
export function stopAssessmentReminderSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
