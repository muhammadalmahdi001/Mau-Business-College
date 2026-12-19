// A37 SIM013 — simulation deadlines. A trainer sets when a lab lesson opens, is due and (optionally) accepts late work for up to 14 days. The learner sees open / due soon / late / closed with the
// hours left; an individual extension (max 14 days, two per task, reason required) overrides the due date for that learner. Launches are refused before opening and after the late window. Reminders go
// out 72, 24 and 2 hours before the effective due date, once each, to learners who have not yet returned from the lab with a completed visit.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import {
  deadlineProblem,
  deadlineState,
  extensionProblem,
  reminderDue,
  type DeadlineState,
} from "./a37-sim-rules.js";
const SETTERS = ["TRAINER", "PROGRAMME_COORDINATOR", "SUPER_ADMIN", "REGISTRAR", "ICT_ADMIN"];
async function unitOfLesson(lessonId: string) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      title: true,
      module: {
        select: {
          course: { select: { id: true, unitId: true, trainer: { select: { userId: true } } } },
        },
      },
    },
  });
  return l
    ? {
        title: l.title,
        unitId: l.module.course.unitId,
        trainerUserId: l.module.course.trainer?.userId ?? null,
      }
    : null;
}
export async function stateFor(
  lessonId: string,
  studentId: string,
  now = new Date(),
): Promise<DeadlineState | null> {
  const d = await prisma.labDeadline.findUnique({ where: { lessonId } });
  if (!d) return null;
  const ext = await prisma.labDeadlineExtension.findFirst({
    where: { deadlineId: d.id, studentId },
    orderBy: { newDueAt: "desc" },
  });
  return deadlineState(
    { opensAt: d.opensAt, dueAt: d.dueAt, lateUntil: d.lateUntil },
    ext?.newDueAt ?? null,
    now,
  );
}
export async function setDeadline(
  actor: { id: string; role: string },
  lessonId: string,
  d: { title?: string; opensAt?: Date; dueAt: Date; lateUntil?: Date },
  now = new Date(),
) {
  if (!SETTERS.includes(actor.role)) return fail(403, "Not allowed.");
  const u = (await unitOfLesson(lessonId)) ?? fail(404, "Lesson not found.");
  if (actor.role === "TRAINER" && u.trainerUserId !== actor.id)
    return fail(403, "You can only set deadlines for courses you teach.");
  const title = d.title ?? u.title,
    bad = deadlineProblem(
      { title, opensAt: d.opensAt ?? null, dueAt: d.dueAt, lateUntil: d.lateUntil ?? null },
      now,
    );
  if (bad) return fail(400, bad);
  const data = {
    unitId: u.unitId,
    title,
    opensAt: d.opensAt ?? null,
    dueAt: d.dueAt,
    lateUntil: d.lateUntil ?? null,
  };
  const row = await prisma.labDeadline.upsert({
    where: { lessonId },
    create: { ...data, lessonId, createdById: actor.id },
    update: data,
  });
  await audit(actor.id, "LAB_DEADLINE_SET", "LabDeadline", row.id, { lessonId, dueAt: d.dueAt });
  return row;
}
export async function extend(
  actor: { id: string; role: string },
  lessonId: string,
  studentId: string,
  newDue: Date,
  reason: string,
  now = new Date(),
) {
  if (!SETTERS.includes(actor.role)) return fail(403, "Not allowed.");
  const d =
    (await prisma.labDeadline.findUnique({ where: { lessonId } })) ??
    fail(404, "This lesson has no deadline.");
  const u = await unitOfLesson(lessonId);
  if (actor.role === "TRAINER" && u?.trainerUserId !== actor.id)
    return fail(403, "You can only extend deadlines for courses you teach.");
  const cur = (await stateFor(lessonId, studentId, now))!.effectiveDue,
    bad = extensionProblem(
      {
        currentDue: cur,
        newDue,
        reason,
        existing: await prisma.labDeadlineExtension.count({
          where: { deadlineId: d.id, studentId },
        }),
      },
      now,
    );
  if (bad) return fail(400, bad);
  const row = await prisma.labDeadlineExtension.create({
    data: {
      deadlineId: d.id,
      studentId,
      newDueAt: newDue,
      reason: reason.trim(),
      grantedById: actor.id,
    },
  });
  const st = await prisma.student.findUnique({
    where: { id: studentId },
    select: { userId: true },
  });
  if (st)
    await notify(
      st.userId,
      "Lab deadline extended",
      `Your lab task "${d.title}" is now due ${newDue.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
    );
  await audit(actor.id, "LAB_DEADLINE_EXTENDED", "LabDeadline", d.id, { studentId, newDue });
  return row;
}
export async function listForUnit(actor: { id: string; role: string }, unitId: string) {
  if (!SETTERS.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.labDeadline.findMany({ where: { unitId }, orderBy: { dueAt: "asc" }, take: 100 });
}
export async function sendReminders(now = new Date()) {
  let sent = 0;
  for (const d of await prisma.labDeadline.findMany({
    where: { dueAt: { gt: now, lt: new Date(now.getTime() + 4 * 86_400_000) } },
    take: 500,
  })) {
    if (!d.lessonId) continue;
    const ens = await prisma.enrollment.findMany({
      where: { unitId: d.unitId, status: "in_progress" },
      select: { studentId: true, student: { select: { userId: true } } },
      take: 2000,
    });
    for (const e of ens) {
      const st = await stateFor(d.lessonId, e.studentId, now);
      if (!st) continue;
      const done = await prisma.labLaunch.count({
        where: { studentId: e.studentId, lessonId: d.lessonId, returnStatus: "completed" },
      });
      if (done) continue;
      const already = (
          await prisma.labReminderSent.findMany({
            where: { deadlineId: d.id, studentId: e.studentId },
            select: { hoursBefore: true },
          })
        ).map((r) => r.hoursBefore),
        h = reminderDue(st.effectiveDue, now, already);
      if (h === null) continue;
      const r = await prisma.labReminderSent.createMany({
        data: [{ deadlineId: d.id, studentId: e.studentId, hoursBefore: h }],
        skipDuplicates: true,
      });
      if (r.count) {
        await notify(
          e.student.userId,
          "Lab task due soon",
          `"${d.title}" is due in about ${h} hours.`,
        );
        sent++;
      }
    }
  }
  return { sent };
}
let timer: NodeJS.Timeout | null = null;
export const startLabReminders = () => {
  if (timer) return;
  timer = setInterval(() => void sendReminders().catch(() => undefined), 30 * 60_000);
  timer.unref();
};
export const stopLabReminders = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
