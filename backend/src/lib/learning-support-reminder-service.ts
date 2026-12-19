// A41 WEL017 — learning-support reminders. Staff (or the learner for themselves) schedule a reminder about an appointment, a follow-up, a resource or a check-in; the sweep delivers due ones as in-app notifications exactly once and marks them sent. Learners can see and cancel their own.
import { prisma } from "./prisma.js";
import { reminderProblem, REMINDER_KINDS } from "./a41-wel-rules.js";
import { audit, fail, notify, SUPPORT_ROLES, type Actor } from "./a41-kit.js";
export const kinds = () => REMINDER_KINDS;
export async function schedule(
  actor: Actor,
  o: { studentUserId?: string; kind: string; title: string; message: string; dueAt: string },
  now = new Date(),
) {
  const target = actor.role === "STUDENT" ? actor.id : o.studentUserId;
  if (!target) return fail(400, "Say which learner.");
  if (actor.role !== "STUDENT" && ![...SUPPORT_ROLES, "TRAINER"].includes(actor.role))
    return fail(403, "Not allowed.");
  const dueAt = new Date(o.dueAt),
    bad = reminderProblem({ ...o, dueAt, now });
  if (bad) return fail(400, bad);
  if (!(await prisma.student.findUnique({ where: { userId: target }, select: { id: true } })))
    return fail(404, "Learner not found.");
  const pending = await prisma.supportReminder.count({
    where: { studentUserId: target, sentAt: null, cancelledAt: null },
  });
  if (pending >= 20) return fail(409, "There are already 20 pending reminders.");
  const row = await prisma.supportReminder.create({
    data: {
      studentUserId: target,
      kind: o.kind,
      title: o.title.trim(),
      message: o.message.trim(),
      dueAt,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "SUPPORT_REMINDER_SCHEDULED", "SupportReminder", row.id, { kind: o.kind });
  return row;
}
export const mine = (actor: Actor) =>
  prisma.supportReminder.findMany({
    where: { studentUserId: actor.id },
    orderBy: { dueAt: "asc" },
    take: 50,
  });
export async function cancel(actor: Actor, id: string) {
  const r = await prisma.supportReminder.findUnique({ where: { id } });
  if (!r) return fail(404, "Reminder not found.");
  if (r.studentUserId !== actor.id && r.createdById !== actor.id) return fail(403, "Not yours.");
  if (r.sentAt) return fail(409, "Already sent.");
  await prisma.supportReminder.update({ where: { id }, data: { cancelledAt: new Date() } });
  return { cancelled: true };
}
export async function sweep(now = new Date()) {
  const due = await prisma.supportReminder.findMany({
    where: { dueAt: { lte: now }, sentAt: null, cancelledAt: null },
    take: 200,
  });
  let sent = 0;
  for (const r of due) {
    const claimed = await prisma.supportReminder.updateMany({
      where: { id: r.id, sentAt: null },
      data: { sentAt: now },
    });
    if (!claimed.count) continue;
    await notify(r.studentUserId, r.title, r.message);
    sent++;
  }
  return { due: due.length, sent };
}
