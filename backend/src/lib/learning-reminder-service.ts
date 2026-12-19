// A34 STU015 — learning reminders: one-off or repeating (daily/weekly) reminders for goals, study blocks, assignments or anything; delivered as in-app notifications in the learner's language (STU040), not during Nairobi night hours, by an every-minute sweep; respects the learner's reminders switch.
import { prisma } from "./prisma.js";
import {
  dueReminders,
  nextOccurrence,
  quietHours,
  reminderProblem,
  reminderText,
} from "./a34-stu-rules.js";
import { fail } from "./a34-kit.js";

export async function addReminder(
  userId: string,
  input: {
    kind?: string;
    title: string;
    remindAt: Date;
    repeat?: string;
    refType?: string | null;
    refId?: string | null;
  },
  quiet = false,
) {
  const active = await prisma.learningReminder.count({
    where: { studentUserId: userId, sentAt: null, cancelledAt: null },
  });
  const bad = reminderProblem({
    title: input.title,
    remindAt: input.remindAt,
    repeat: input.repeat ?? "none",
    now: new Date(),
    activeCount: active,
  });
  if (bad) {
    if (quiet) return null;
    fail(400, bad);
  }
  return prisma.learningReminder.create({
    data: {
      studentUserId: userId,
      kind: input.kind ?? "custom",
      title: input.title.trim(),
      remindAt: input.remindAt,
      repeat: input.repeat ?? "none",
      refType: input.refType ?? null,
      refId: input.refId ?? null,
    },
  });
}
export const myReminders = (userId: string) =>
  prisma.learningReminder.findMany({
    where: {
      studentUserId: userId,
      cancelledAt: null,
      OR: [{ sentAt: null }, { repeat: { not: "none" } }],
    },
    orderBy: { remindAt: "asc" },
    take: 100,
  });
export async function cancelReminder(userId: string, id: string) {
  const r = await prisma.learningReminder.findUnique({ where: { id } });
  if (!r || r.studentUserId !== userId || r.cancelledAt) return fail(404, "Reminder not found.");
  return prisma.learningReminder.update({ where: { id }, data: { cancelledAt: new Date() } });
}
export async function sweepReminders(now = new Date()) {
  if (quietHours(now)) return { due: 0, sent: 0, quiet: true };
  const pending = await prisma.learningReminder.findMany({
    where: { sentAt: null, cancelledAt: null, remindAt: { lte: now } },
    orderBy: { remindAt: "asc" },
    take: 500,
  });
  const due = dueReminders(pending, now);
  let sent = 0,
    skipped = 0;
  for (const r of due) {
    const pref = await prisma.studentPreference.findUnique({
      where: { studentUserId: r.studentUserId },
      select: { language: true, remindersOn: true },
    });
    if (pref && !pref.remindersOn) {
      await prisma.learningReminder.update({ where: { id: r.id }, data: { sentAt: now } });
      skipped++;
      continue;
    }
    const txt = reminderText(pref?.language ?? "en", r.kind, r.title);
    await prisma.notification.create({
      data: {
        userId: r.studentUserId,
        channel: "in_app",
        title: txt.title,
        body: txt.body,
        sentAt: now,
      },
    });
    sent++;
    const next = nextOccurrence(r.remindAt, r.repeat, now);
    if (next)
      await prisma.learningReminder.update({ where: { id: r.id }, data: { remindAt: next } });
    else await prisma.learningReminder.update({ where: { id: r.id }, data: { sentAt: now } });
  }
  return { due: due.length, sent, skipped, quiet: false };
}
let timer: NodeJS.Timeout | null = null;
export function startReminderSweep(): boolean {
  if (timer || process.env.REMINDER_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepReminders().catch((e) => console.error("[reminder-sweep]", e)),
    60_000,
  );
  timer.unref?.();
  return true;
}
export function stopReminderSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
