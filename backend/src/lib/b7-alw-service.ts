// B7 TVC-017 assessor licence watch: the register of assessors with what needs attention in the next 45 days.
import { prisma } from "./prisma.js";
import { audit, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import { READ, WORK } from "./b7-car-service.js";
import * as R from "./b7-alw-rules.js";

export async function watch(actor: Actor) {
  may(READ, actor, "Assessor records are for assessment staff.");
  const now = new Date();
  const lics = await prisma.b7AssessorRecord.findMany({ orderBy: { expiresAt: "asc" }, take: 500 });
  const sessions = await prisma.b7AssessorAssignment.findMany({
    where: { assessorId: { in: lics.map((l) => l.id) } },
    select: { id: true, assessorId: true, sessionDate: true, status: true },
  });
  const who = await people(lics.map((l) => l.userId));
  const busy = R.busiest(sessions, now);
  const items = lics.map((l) => {
    const state = R.licenceState(l, now);
    const ex = R.exposed(l, sessions, now);
    const load = busy.get(l.id) ?? 0;
    return {
      id: l.id,
      assessor: nameOf(who, l.userId),
      bodyCode: l.bodyCode,
      licenceNo: l.licenceNo,
      expiresAt: l.expiresAt,
      daysLeft: R.daysLeft(l, now),
      state,
      exposedSessions: ex.length,
      nextThirtyDays: load,
      overCap: load > R.SESSIONS_PER_MONTH_CAP,
    };
  });
  return {
    canNotify: (WORK as readonly string[]).includes(actor.role),
    warnDays: R.WARN_DAYS,
    cap: R.SESSIONS_PER_MONTH_CAP,
    summary: {
      lapsed: items.filter((i) => i.state === "lapsed").length,
      expiring: items.filter((i) => i.state === "expiring").length,
      suspended: items.filter((i) => i.state === "suspended").length,
      exposed: items.reduce((n, i) => n + i.exposedSessions, 0),
      overCap: items.filter((i) => i.overCap).length,
    },
    items: items.filter((i) => i.state !== "valid" || i.exposedSessions > 0 || i.overCap),
    all: items.length,
  };
}
export async function remind(actor: Actor) {
  may(WORK, actor, "Only assessment staff send licence reminders.");
  const w = await watch(actor);
  const due = w.items.filter((i) => i.state === "lapsed" || i.state === "expiring");
  const lics = await prisma.b7AssessorRecord.findMany({
    where: { id: { in: due.map((d) => d.id) } },
    select: { id: true, userId: true },
  });
  for (const l of lics) {
    const d = due.find((x) => x.id === l.id)!;
    await notify(
      [l.userId],
      "Your assessor licence",
      d.state === "lapsed"
        ? `Your ${d.bodyCode} licence ${d.licenceNo} has lapsed.`
        : `Your ${d.bodyCode} licence ${d.licenceNo} ends in ${d.daysLeft} days.`,
    );
  }
  await audit(actor, "b7.assessor.licence_reminder", "B7AssessorRecord", "watch", {
    count: lics.length,
  });
  return { reminded: lics.length };
}
