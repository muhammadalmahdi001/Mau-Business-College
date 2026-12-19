// B6 ATT-008 logbook review list: every running placement with missing and unsigned weeks, and a rate-limited chase to the trainee and supervisors.
import { prisma } from "./prisma.js";
import { audit, fail, notify, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import { ATT_READ, ATT_WORK } from "./b6-agr-service.js";
import * as R from "./b6-lgr-rules.js";

export async function list(actor: Actor, state?: string) {
  may(ATT_READ, actor, "The logbook review list is for the attachment office and senior staff.");
  const now = new Date();
  const pls = await prisma.attachmentPlacement.findMany({
    where: { status: "active" },
    include: {
      student: {
        select: { fullName: true, studentNumber: true, programme: { select: { name: true } } },
      },
      employer: { select: { name: true } },
      logbookEntries: { select: { weekNumber: true, submittedAt: true, supervisorSignOff: true } },
    },
    orderBy: { startDate: "asc" },
    take: 400,
  });
  const chases = await prisma.auditLog.findMany({
    where: { action: "B2_GOV_LOGBOOK_CHASED", entityId: { in: pls.map((p) => p.id) } },
    orderBy: { createdAt: "desc" },
    select: { entityId: true, createdAt: true },
  });
  const last = new Map<string, Date>();
  for (const c of chases) if (!last.has(c.entityId)) last.set(c.entityId, c.createdAt);
  const all = pls.map((p) => {
    const r = R.review(p.startDate, p.endDate, p.logbookEntries, now, p.status);
    return {
      placementId: p.id,
      trainee: p.student.fullName,
      studentNumber: p.student.studentNumber,
      programme: p.student.programme.name,
      employer: p.employer.name,
      supervisor: p.supervisorName,
      startDate: p.startDate,
      endDate: p.endDate,
      totalWeeks: R.totalWeeks(p.startDate, p.endDate),
      ...r,
      lastChase: last.get(p.id) ?? null,
      canChase: !R.chaseProblem(last.get(p.id) ?? null, now, r.state),
    };
  });
  const items = state ? all.filter((i) => i.state === state) : all;
  const order = { stalled: 0, behind: 1, on_track: 2, not_started: 3, complete: 4 } as const;
  items.sort(
    (a, b) =>
      order[a.state] - order[b.state] ||
      b.missingWeeks.length + b.unsigned - (a.missingWeeks.length + a.unsigned),
  );
  return {
    items,
    canWork: ATT_WORK.includes(actor.role as never),
    tally: {
      running: all.length,
      stalled: all.filter((i) => i.state === "stalled").length,
      behind: all.filter((i) => i.state === "behind").length,
      onTrack: all.filter((i) => i.state === "on_track").length,
      unsigned: all.reduce((a, i) => a + i.unsigned, 0),
      overdueSignoff: all.reduce((a, i) => a + i.overdueSignoff, 0),
    },
  };
}
export async function chase(actor: Actor, placementId: string) {
  may(ATT_WORK, actor, "Only the attachment office sends logbook reminders.");
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    include: {
      student: { select: { userId: true, fullName: true } },
      logbookEntries: { select: { weekNumber: true, submittedAt: true, supervisorSignOff: true } },
    },
  });
  if (!p) fail(404, "That placement does not exist.");
  if (p.status !== "active") fail(409, "Only a running placement is chased.");
  const now = new Date();
  const r = R.review(p.startDate, p.endDate, p.logbookEntries, now, p.status);
  const lastAudit = await prisma.auditLog.findFirst({
    where: { action: "B2_GOV_LOGBOOK_CHASED", entityId: placementId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  const bad = R.chaseProblem(lastAudit?.createdAt ?? null, now, r.state);
  if (bad) fail(409, bad);
  const text = R.chaseText(r, p.student.fullName);
  const sups = await prisma.b6SupervisorAssignment.findMany({
    where: { placementId, endedAt: null },
    select: { userId: true },
  });
  const toStudent = r.missingWeeks.length > 0 ? [p.student.userId] : [];
  const toSup = r.unsigned > 0 ? sups.map((s) => s.userId) : [];
  const legacy =
    r.unsigned > 0 && !toSup.length
      ? (
          await prisma.employerProfile.findMany({
            where: { employerId: p.employerId },
            select: { userId: true },
          })
        ).map((x) => x.userId)
      : [];
  await notify([...toStudent, ...toSup, ...legacy], "Logbook reminder", text);
  await audit(actor, "LOGBOOK_CHASED", "AttachmentPlacement", placementId, {
    missing: r.missingWeeks.length,
    unsigned: r.unsigned,
  });
  return { notified: new Set([...toStudent, ...toSup, ...legacy]).size, text };
}
export async function chaseAll(actor: Actor) {
  may(ATT_WORK, actor, "Only the attachment office sends logbook reminders.");
  const l = await list(actor);
  let sent = 0,
    skipped = 0;
  for (const i of l.items.filter((x) => x.state === "stalled" || x.state === "behind")) {
    if (!i.canChase) {
      skipped++;
      continue;
    }
    await chase(actor, i.placementId);
    sent++;
  }
  return { sent, skipped };
}
