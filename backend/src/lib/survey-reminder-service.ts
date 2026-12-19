// A35 FDB012 — survey reminders: nudge the people in a survey's audience who have not answered, every N days while it is open, in their own language (STU040). For anonymous surveys the set of non-responders is worked out in memory from one-way keys and never stored or shown; only a count is returned.
import { prisma } from "./prisma.js";
import { mustManage, secret, surveyOf, type Actor } from "./survey-core.js";
import { REMINDER_INTERVALS, reminderCopy, reminderDue, respondentKey } from "./a35-fdb-rules.js";
import { audit, fail, notify } from "./a35-kit.js";
import { resolveAudience } from "./notification-admin-service.js";

async function nonResponders(surveyId: string): Promise<string[]> {
  const s = await surveyOf(surveyId);
  if (!s.audience) return [];
  const { userIds } = await resolveAudience(s.audience as never);
  const done = new Set(
    (
      await prisma.surveyResponse.findMany({
        where: { surveyId },
        select: { respondentKey: true },
        take: 50_000,
      })
    ).map((r) => r.respondentKey),
  );
  return userIds.filter((u) => !done.has(respondentKey(surveyId, u, secret())));
}
export async function setReminderInterval(surveyId: string, days: number, actor: Actor) {
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  if (!(REMINDER_INTERVALS as readonly number[]).includes(days))
    fail(400, `Reminder interval must be one of ${REMINDER_INTERVALS.join(", ")} days (0 = off).`);
  const row = await prisma.survey.update({
    where: { id: s.id },
    data: { reminderEveryDays: days },
  });
  await audit(actor.id, "SURVEY_REMINDER_SET", "Survey", s.id, { days });
  return row;
}
export async function outstandingCount(surveyId: string, actor: Actor) {
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  const n = await nonResponders(surveyId);
  return {
    surveyId,
    outstanding: n.length,
    anonymous: s.anonymous,
    note: s.anonymous
      ? "Only a count is shown; who has not answered is never listed for an anonymous survey."
      : undefined,
  };
}
async function remind(surveyId: string, now: Date) {
  const s = await surveyOf(surveyId);
  const todo = await nonResponders(surveyId);
  if (!todo.length) return 0;
  const prefs = new Map(
    (
      await prisma.studentPreference.findMany({
        where: { studentUserId: { in: todo } },
        select: { studentUserId: true, language: true, remindersOn: true },
      })
    ).map((p) => [p.studentUserId, p]),
  );
  let sent = 0;
  for (const u of todo) {
    const p = prefs.get(u);
    if (p?.remindersOn === false) continue;
    const c = reminderCopy(p?.language ?? s.language, s.title, s.closesAt);
    await notify(u, c.title, c.body);
    sent++;
  }
  await prisma.survey.update({ where: { id: s.id }, data: { lastReminderAt: now } });
  return sent;
}
export async function remindNow(surveyId: string, actor: Actor) {
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  if (s.status !== "open") fail(409, "Reminders go out only while a survey is open.");
  if (s.lastReminderAt && Date.now() - s.lastReminderAt.getTime() < 6 * 3_600_000)
    fail(429, "A reminder went out less than six hours ago.");
  const sent = await remind(surveyId, new Date());
  await audit(actor.id, "SURVEY_REMINDER_SENT", "Survey", s.id, { sent });
  return { sent };
}
export async function sweepReminders(now = new Date()) {
  const rows = await prisma.survey.findMany({
    where: { isTemplate: false, status: "open", reminderEveryDays: { gt: 0 } },
    take: 500,
  });
  let surveys = 0,
    sent = 0;
  for (const s of rows)
    if (reminderDue(s, now)) {
      sent += await remind(s.id, now);
      surveys++;
    }
  return { examined: rows.length, surveys, sent };
}
let timer: NodeJS.Timeout | null = null;
export function startSurveyReminderSweep(): boolean {
  if (timer || process.env.SURVEY_REMINDER_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepReminders().catch((e) => console.error("[survey-reminders]", e)),
    3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopSurveyReminderSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
