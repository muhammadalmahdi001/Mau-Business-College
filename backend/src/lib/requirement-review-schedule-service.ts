// A37 REG012 — compliance review dates. Every requirement has a next-review date: set from its category's cadence (180–365 days, never longer than 180 for mandatory requirements) when it is reviewed,
// or set by hand (not in the past, not beyond three years). The schedule groups requirements into never reviewed / overdue / due in 7 days / due in 30 days. Owners get reminders at 30, 7 and 0 days
// (once each) and the principal is told when something is more than 14 days overdue. A calendar file (.ics) lets the quality office put the dates in their own diary.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import {
  escalateOverdue,
  icsEvent,
  nextReviewFrom,
  reminderFor,
  reviewBucket,
  reviewDateProblem,
} from "./a37-reg-rules.js";
import { mayRead, mayWrite, requirementOrFail } from "./reg-core-37.js";
export async function setNext(
  actor: { id: string; role: string },
  requirementId: string,
  next: Date,
  now = new Date(),
) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  await requirementOrFail(requirementId);
  const bad = reviewDateProblem(next, now);
  if (bad) return fail(400, bad);
  await prisma.complianceRequirement.update({
    where: { id: requirementId },
    data: { nextReviewDue: next },
  });
  await audit(actor.id, "REQUIREMENT_REVIEW_DATE_SET", "ComplianceRequirement", requirementId, {
    next,
  });
  return { requirementId, nextReviewDue: next };
}
export async function suggest(actor: { role: string }, requirementId: string, from = new Date()) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const r = await requirementOrFail(requirementId);
  return {
    nextReviewDue: nextReviewFrom(r.category, from, r.mandatory),
    basis: `${r.mandatory ? "mandatory, so at most 180 days" : "cadence for " + r.category}`,
  };
}
export async function schedule(actor: { role: string }, now = new Date()) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const rs = await prisma.complianceRequirement.findMany({
    select: {
      id: true,
      regulator: true,
      requirement: true,
      mandatory: true,
      nextReviewDue: true,
      lastReviewedAt: true,
    },
    take: 3000,
  });
  const g: Record<string, typeof rs> = { never: [], overdue: [], due_7: [], due_30: [], later: [] };
  for (const r of rs) g[reviewBucket(r.nextReviewDue, now)].push(r);
  for (const k of Object.keys(g))
    g[k].sort((a, b) => (a.nextReviewDue?.getTime() ?? 0) - (b.nextReviewDue?.getTime() ?? 0));
  return {
    counts: Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.length])),
    ...Object.fromEntries(
      Object.entries(g)
        .filter(([k]) => k !== "later")
        .map(([k, v]) => [k, v.slice(0, 100)]),
    ),
  };
}
export async function sendReminders(now = new Date()) {
  let sent = 0,
    escalated = 0;
  const rs = await prisma.complianceRequirement.findMany({
    where: { nextReviewDue: { not: null, lt: new Date(now.getTime() + 31 * 86_400_000) } },
    select: { id: true, requirement: true, nextReviewDue: true },
    take: 2000,
  });
  for (const r of rs) {
    const due = r.nextReviewDue!,
      already = (
        await prisma.requirementReminder.findMany({
          where: { requirementId: r.id, dueAt: due },
          select: { daysBefore: true },
        })
      ).map((x) => x.daysBefore),
      d = reminderFor(due, now, already);
    if (d === null) continue;
    const c = await prisma.requirementReminder.createMany({
      data: [{ requirementId: r.id, daysBefore: d, dueAt: due }],
      skipDuplicates: true,
    });
    if (!c.count) continue;
    const owners = await prisma.requirementOwner.findMany({
        where: { requirementId: r.id, endedAt: null, kind: { in: ["owner", "backup"] } },
        select: { userId: true },
      }),
      who = owners.length
        ? owners.map((o) => o.userId)
        : await activeUsersWithRole("QA_OFFICER", 3);
    for (const u of who)
      await notify(
        u,
        d === 0 ? "Compliance review due today" : `Compliance review due in ${d} days`,
        r.requirement.slice(0, 140),
      );
    sent++;
    if (escalateOverdue(due, now)) {
      for (const p of await activeUsersWithRole("PRINCIPAL", 2))
        await notify(p, "Compliance review more than 14 days overdue", r.requirement.slice(0, 140));
      escalated++;
    }
  }
  return { sent, escalated };
}
export async function ics(actor: { role: string }) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const rs = await prisma.complianceRequirement.findMany({
    where: { nextReviewDue: { not: null } },
    select: { id: true, requirement: true, nextReviewDue: true },
    orderBy: { nextReviewDue: "asc" },
    take: 1000,
  });
  return (
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//MEASUR//Compliance reviews//EN",
      ...rs.map((r) =>
        icsEvent({ id: r.id, title: `Review: ${r.requirement}`, due: r.nextReviewDue! }),
      ),
      "END:VCALENDAR",
    ].join("\r\n") + "\r\n"
  );
}
let timer: NodeJS.Timeout | null = null;
export const startReviewReminders = () => {
  if (timer) return;
  timer = setInterval(() => {
    if (new Date().getUTCHours() === 5) void sendReminders().catch(() => undefined);
  }, 3_600_000);
  timer.unref();
};
export const stopReviewReminders = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
