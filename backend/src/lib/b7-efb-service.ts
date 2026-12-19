// B7 ATT-010 employer feedback scheduling: which placements owe a mid-way or final supervisor report, and a rate-limited reminder.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";

const DAY = 86_400_000;
export const WORK = [
  "ATTACHMENT_OFFICER",
  "CAREER_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const REMIND_GAP_DAYS = 5;

export type Stage = "mid" | "final";
/** A report is owed from the point a stage opens: mid after 50% of the placement, final 14 days before the end. */
export function stagesOwed(
  start: Date,
  end: Date,
  now: Date,
  ends: Date[],
): { stage: Stage; opens: Date; due: Date; received: boolean }[] {
  const len = end.getTime() - start.getTime();
  const mid = {
    opens: new Date(start.getTime() + len * 0.5),
    due: new Date(start.getTime() + len * 0.5 + 14 * DAY),
  };
  const fin = { opens: new Date(end.getTime() - 14 * DAY), due: new Date(end.getTime() + 7 * DAY) };
  const got = (opens: Date, due: Date) =>
    ends.some(
      (e) => e.getTime() >= opens.getTime() - 3 * DAY && e.getTime() <= due.getTime() + 30 * DAY,
    );
  const out: { stage: Stage; opens: Date; due: Date; received: boolean }[] = [];
  if (now >= mid.opens)
    out.push({
      stage: "mid",
      ...mid,
      received: got(mid.opens, fin.opens) && ends.some((e) => e < fin.opens),
    });
  if (now >= fin.opens)
    out.push({
      stage: "final",
      ...fin,
      received: ends.some((e) => e.getTime() >= fin.opens.getTime() - 3 * DAY),
    });
  return out;
}
export async function board(actor: Actor) {
  may(WORK, actor, "Feedback follow-up is for attachment staff.");
  const now = new Date();
  const ps = await prisma.attachmentPlacement.findMany({
    where: { status: "active" },
    include: { employer: { select: { name: true } }, student: { select: { fullName: true } } },
    take: 400,
  });
  const fbs = await prisma.b6SupervisorFeedback.findMany({
    where: { placementId: { in: ps.map((p) => p.id) } },
    select: { placementId: true, periodEnd: true, ratings: true },
  });
  const chases = await prisma.b7FeedbackChase.findMany({
    where: { placementId: { in: ps.map((p) => p.id) } },
    orderBy: { sentAt: "desc" },
  });
  const items = ps.flatMap((p) => {
    const mine = fbs.filter((f) => f.placementId === p.id);
    return stagesOwed(
      p.startDate,
      p.endDate,
      now,
      mine.map((m) => m.periodEnd),
    )
      .filter((s) => !s.received)
      .map((s) => {
        const last = chases.find((c) => c.placementId === p.id && c.stage === s.stage);
        const late = s.due < now;
        const nextOk = !last || now.getTime() - last.sentAt.getTime() >= REMIND_GAP_DAYS * DAY;
        return {
          placementId: p.id,
          stage: s.stage,
          student: p.student.fullName,
          employer: p.employer.name,
          opens: s.opens,
          due: s.due,
          late,
          daysLate: late ? Math.floor((now.getTime() - s.due.getTime()) / DAY) : 0,
          lastReminded: last?.sentAt ?? null,
          reminders: chases.filter((c) => c.placementId === p.id && c.stage === s.stage).length,
          canRemind: nextOk,
        };
      });
  });
  const lowScores = fbs.filter((f) =>
    Object.values(f.ratings as Record<string, number>).some((v) => v <= 2),
  ).length;
  return {
    items: items.sort((a, b) => b.daysLate - a.daysLate),
    tally: {
      owed: items.length,
      late: items.filter((i) => i.late).length,
      lowScores,
      received: fbs.length,
    },
  };
}
export async function remind(actor: Actor, placementId: string, stage: Stage) {
  may(WORK, actor, "Only attachment staff send reminders.");
  const p = await prisma.attachmentPlacement.findUnique({ where: { id: placementId } });
  if (!p || p.status !== "active") fail(404, "Active placement not found.");
  const last = await prisma.b7FeedbackChase.findFirst({
    where: { placementId, stage },
    orderBy: { sentAt: "desc" },
  });
  if (last && Date.now() - last.sentAt.getTime() < REMIND_GAP_DAYS * DAY)
    fail(
      429,
      `A reminder went out ${Math.floor((Date.now() - last.sentAt.getTime()) / DAY)} day(s) ago. Wait ${REMIND_GAP_DAYS} days between reminders.`,
    );
  const sup = await prisma.b6SupervisorAssignment.findMany({
    where: { placementId, endedAt: null },
    select: { userId: true },
  });
  if (!sup.length) fail(409, "No employer supervisor is assigned to this placement yet.");
  await prisma.b7FeedbackChase.create({ data: { placementId, stage, sentById: actor.id } });
  await notify(
    sup.map((s) => s.userId),
    "Supervisor feedback requested",
    `Please submit your ${stage === "mid" ? "mid-placement" : "final"} feedback on the learner.`,
  );
  await audit(actor, "EFB_REMIND", "AttachmentPlacement", placementId, { stage });
  return { reminded: sup.length };
}
export async function remindAll(actor: Actor) {
  may(WORK, actor, "Only attachment staff send reminders.");
  const b = await board(actor);
  let sent = 0;
  for (const i of b.items.filter((x) => x.late && x.canRemind)) {
    try {
      await remind(actor, i.placementId, i.stage);
      sent++;
    } catch {
      /* skip placements without a supervisor */
    }
  }
  return { sent };
}
export async function summary(actor: Actor) {
  may(WORK, actor, "Feedback follow-up is for attachment staff.");
  const fbs = await prisma.b6SupervisorFeedback.findMany({
    select: { placementId: true, ratings: true },
  });
  const ps = await prisma.attachmentPlacement.findMany({
    where: { id: { in: fbs.map((f) => f.placementId) } },
    select: { id: true, employerId: true, employer: { select: { name: true } } },
  });
  const by = new Map<string, { name: string; sum: number; n: number; low: number }>();
  for (const f of fbs) {
    const p = ps.find((x) => x.id === f.placementId);
    if (!p) continue;
    const v = Object.values(f.ratings as Record<string, number>);
    const e = by.get(p.employerId) ?? { name: p.employer.name, sum: 0, n: 0, low: 0 };
    e.sum += v.reduce((a, b) => a + b, 0) / (v.length || 1);
    e.n++;
    if (v.some((x) => x <= 2)) e.low++;
    by.set(p.employerId, e);
  }
  const who = await people([]);
  void who;
  void nameOf;
  return {
    employers: [...by.values()]
      .map((e) => ({
        name: e.name,
        reports: e.n,
        average: Math.round((e.sum / e.n) * 10) / 10,
        withLowScores: e.low,
      }))
      .sort((a, b) => a.average - b.average),
  };
}
