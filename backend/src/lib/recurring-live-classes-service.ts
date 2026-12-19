// A43 LIVE028 — recurring live classes: a series (daily, weekly on chosen days, monthly) with an end date or count and skipped dates; creates the individual sessions ahead of time and can change or cancel the rest of the series.
import { prisma } from "./prisma.js";
import { expandRecurrence, recurrenceProblems, type Recurrence } from "./a43-live-rules.js";
import { mustHost, enrolledUserIds, notify } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
import { randomBytes } from "node:crypto";
const HORIZON_DAYS = 120;
export async function createSeries(
  actor: Actor,
  templateSessionId: string,
  r: {
    freq: "daily" | "weekly" | "monthly";
    intervalN?: number;
    byDay?: number[];
    untilAt?: Date | null;
    countN?: number | null;
    exceptions?: string[];
  },
) {
  const t = await mustHost(actor, templateSessionId);
  if (await prisma.a43LiveRecurrence.findUnique({ where: { templateSessionId } }))
    fail(409, "This class already repeats.");
  const rule: Recurrence = {
    freq: r.freq,
    intervalN: r.intervalN ?? 1,
    byDay: r.byDay ?? [],
    untilAt: r.untilAt ?? null,
    countN: r.countN ?? null,
    exceptions: r.exceptions ?? [],
  };
  const pr = recurrenceProblems(rule);
  if (pr.length) fail(400, pr.join(" "));
  await prisma.a43LiveRecurrence.create({
    data: {
      templateSessionId,
      freq: rule.freq,
      intervalN: rule.intervalN,
      byDay: rule.byDay,
      untilAt: rule.untilAt,
      countN: rule.countN,
      exceptions: rule.exceptions,
      createdById: actor.id,
    },
  });
  void t;
  return materialise(actor, templateSessionId);
}
export async function materialise(actor: Actor, templateSessionId: string, now = new Date()) {
  const t = await mustHost(actor, templateSessionId);
  const rec = await prisma.a43LiveRecurrence.findUnique({ where: { templateSessionId } });
  if (!rec) return fail(404, "This class does not repeat.");
  const rule: Recurrence = {
    freq: rec.freq as Recurrence["freq"],
    intervalN: rec.intervalN,
    byDay: rec.byDay as number[],
    untilAt: rec.untilAt,
    countN: rec.countN,
    exceptions: rec.exceptions as string[],
  };
  const to = new Date(now.getTime() + HORIZON_DAYS * 86_400_000);
  const dates = expandRecurrence(rule, t.scheduledAt, new Date(t.scheduledAt.getTime() + 1000), to);
  const existing = await prisma.liveClassSession.findMany({
    where: {
      courseId: t.courseId,
      title: t.title,
      hostUserId: t.hostUserId,
      scheduledAt: { in: dates },
    },
    select: { scheduledAt: true },
  });
  const have = new Set(existing.map((e) => e.scheduledAt.getTime()));
  const full = await prisma.liveClassSession.findUnique({ where: { id: templateSessionId } });
  if (!full) return fail(404, "Session not found.");
  let made = 0;
  for (const d of dates) {
    if (have.has(d.getTime())) continue;
    await prisma.liveClassSession.create({
      data: {
        courseId: full.courseId,
        title: full.title,
        hostUserId: full.hostUserId,
        meetingId: `${full.meetingId}-${d.getTime().toString(36)}-${randomBytes(2).toString("hex")}`,
        moderatorPassword: randomBytes(6).toString("hex"),
        attendeePassword: randomBytes(6).toString("hex"),
        scheduledAt: d,
        durationMinutes: full.durationMinutes,
        provider: full.provider,
        externalUrl: full.externalUrl,
        description: full.description,
        recordRequested: full.recordRequested,
      },
    });
    made++;
  }
  await prisma.a43LiveRecurrence.update({ where: { id: rec.id }, data: { generatedUntil: to } });
  return { templateSessionId, planned: dates.length, created: made, next: dates.slice(0, 5) };
}
export async function skipDate(actor: Actor, templateSessionId: string, day: string) {
  await mustHost(actor, templateSessionId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) fail(400, "Give the date as YYYY-MM-DD.");
  const rec = await prisma.a43LiveRecurrence.findUnique({ where: { templateSessionId } });
  if (!rec) return fail(404, "This class does not repeat.");
  const ex = [...new Set([...(rec.exceptions as string[]), day])];
  await prisma.a43LiveRecurrence.update({ where: { id: rec.id }, data: { exceptions: ex } });
  const t = await mustHost(actor, templateSessionId);
  const doomed = await prisma.liveClassSession.findMany({
    where: {
      courseId: t.courseId,
      title: t.title,
      hostUserId: t.hostUserId,
      status: "SCHEDULED",
      scheduledAt: {
        gte: new Date(day + "T00:00:00Z"),
        lt: new Date(new Date(day + "T00:00:00Z").getTime() + 86_400_000),
      },
      id: { not: templateSessionId },
    },
  });
  for (const d of doomed) {
    await prisma.liveClassSession.update({ where: { id: d.id }, data: { status: "CANCELLED" } });
    for (const u of await enrolledUserIds(d.courseId))
      await notify(u, `Skipped: ${d.title}`, `The class on ${day} will not run.`);
  }
  return { skipped: day, cancelled: doomed.length };
}
export async function endSeries(actor: Actor, templateSessionId: string, from = new Date()) {
  const t = await mustHost(actor, templateSessionId);
  const rec = await prisma.a43LiveRecurrence.findUnique({ where: { templateSessionId } });
  if (!rec) return fail(404, "This class does not repeat.");
  await prisma.a43LiveRecurrence.update({ where: { id: rec.id }, data: { untilAt: from } });
  const r = await prisma.liveClassSession.updateMany({
    where: {
      courseId: t.courseId,
      title: t.title,
      hostUserId: t.hostUserId,
      status: "SCHEDULED",
      scheduledAt: { gt: from },
      id: { not: templateSessionId },
    },
    data: { status: "CANCELLED" },
  });
  return { ended: true, cancelled: r.count };
}
export async function sweep(now = new Date()) {
  const recs = await prisma.a43LiveRecurrence.findMany({ take: 500 });
  let created = 0;
  for (const r of recs) {
    if (r.untilAt && r.untilAt < now) continue;
    const t = await prisma.liveClassSession.findUnique({
      where: { id: r.templateSessionId },
      select: { hostUserId: true },
    });
    if (!t) continue;
    try {
      const out = await materialise(
        { id: t.hostUserId, role: "TRAINER" },
        r.templateSessionId,
        now,
      );
      created += out.created;
    } catch {
      /* host lost access: skip */
    }
  }
  return { created };
}
