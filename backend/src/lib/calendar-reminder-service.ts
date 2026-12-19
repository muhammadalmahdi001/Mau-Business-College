// A40 CAL018 — personal reminders. A learner sets "remind me N minutes before" on a study / revision session; the sweep sends one in-app notification when the moment arrives and stamps it so it is never sent twice.
import { prisma } from "./prisma.js";
import { fail, notify } from "./a35-kit.js";
import { reminderDue, reminderProblem, reminderText } from "./a40-cal-rules.js";
export async function setReminder(userId: string, id: string, minutes: number | null) {
  const bad = reminderProblem(minutes);
  if (bad) return fail(400, bad);
  const e = await prisma.studyEvent.findFirst({ where: { id, userId } });
  if (!e) return fail(404, "Event not found.");
  return prisma.studyEvent.update({
    where: { id },
    data: { reminderMinutes: minutes, remindedAt: null },
  });
}
export async function sweep(now = new Date()) {
  const rows = await prisma.studyEvent.findMany({
    where: { reminderMinutes: { not: null }, remindedAt: null, startsAt: { gt: now } },
    take: 500,
  });
  let sent = 0;
  for (const e of rows)
    if (reminderDue(e, now)) {
      const claim = await prisma.studyEvent.updateMany({
        where: { id: e.id, remindedAt: null },
        data: { remindedAt: now },
      });
      if (claim.count) {
        await notify(e.userId, "Reminder", reminderText(e.title, e.startsAt));
        sent++;
      }
    }
  return { checked: rows.length, sent };
}
export const upcoming = (userId: string, now = new Date()) =>
  prisma.studyEvent.findMany({
    where: { userId, reminderMinutes: { not: null }, startsAt: { gt: now } },
    orderBy: { startsAt: "asc" },
    take: 50,
  });
