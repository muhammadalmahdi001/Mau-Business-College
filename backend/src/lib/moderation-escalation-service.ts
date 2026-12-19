// A44 COL029 — moderation escalation: reports climb a four-level ladder (trainer, department, principal office, administrators) when they are not handled in time; senior staff can also escalate by hand.
import { prisma } from "./prisma.js";
import { LADDER, escalationDue, mayHandle, reportTransition } from "./a44-col-rules.js";
import { fail, audit, notify, activeUsersWithRole, type Actor } from "./a44-kit.js";

async function tell(level: number, text: string) {
  for (const role of LADDER[level].roles)
    for (const u of await activeUsersWithRole(role, 5))
      await notify(u, "Moderation escalation", text);
}
export async function escalate(actor: Actor, reportId: string, note: string) {
  const r = await prisma.a44CaseReport.findUnique({ where: { id: reportId } });
  if (!r) return fail(404, "Report not found.");
  if (!mayHandle(r.escalationLevel, actor.role) && actor.role !== "TRAINER")
    fail(403, "You can't escalate this report.");
  if (!reportTransition(r.status, "escalated")) fail(409, "Closed reports can't be escalated.");
  if (r.escalationLevel >= 3) fail(409, "Already at the highest level.");
  if (note.trim().length < 5) fail(400, "Say why you are escalating.");
  const u = await prisma.a44CaseReport.update({
    where: { id: r.id },
    data: { status: "escalated", escalationLevel: r.escalationLevel + 1, escalatedAt: new Date() },
  });
  await tell(
    u.escalationLevel,
    `A ${r.severity} ${r.category} report was escalated: ${note.slice(0, 120)}`,
  );
  await audit(actor.id, "col.report.escalate", "A44CaseReport", r.id, {
    to: u.escalationLevel,
    note,
  });
  return {
    id: u.id,
    level: u.escalationLevel,
    handledBy: LADDER[u.escalationLevel].roles,
    respondWithinHours: LADDER[u.escalationLevel].hours,
  };
}
/** Scheduled job: escalates every report whose level target time has passed. */
export async function sweepDue(now = new Date()) {
  const open = await prisma.a44CaseReport.findMany({
    where: { status: { in: ["open", "in_review", "escalated"] }, escalationLevel: { lt: 3 } },
    take: 500,
  });
  let moved = 0;
  for (const r of open) {
    const d = escalationDue(
      {
        severity: r.severity,
        status: r.status,
        createdAt: r.createdAt,
        escalatedAt: r.escalatedAt,
        level: r.escalationLevel,
      },
      now,
    );
    if (d.due) {
      await prisma.a44CaseReport.update({
        where: { id: r.id },
        data: { status: "escalated", escalationLevel: d.nextLevel, escalatedAt: now },
      });
      await tell(
        d.nextLevel,
        `A ${r.severity} ${r.category} report passed its ${LADDER[r.escalationLevel].hours}h target and moved up.`,
      );
      await audit(null, "col.report.auto_escalate", "A44CaseReport", r.id, { to: d.nextLevel });
      moved++;
    }
  }
  return { checked: open.length, escalated: moved };
}
export async function queue(actor: Actor, now = new Date()) {
  const rows = await prisma.a44CaseReport.findMany({
    where: { status: { in: ["open", "in_review", "escalated"] } },
    orderBy: [{ escalationLevel: "desc" }, { createdAt: "asc" }],
    take: 200,
  });
  return rows
    .filter((r) => mayHandle(r.escalationLevel, actor.role))
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      category: r.category,
      severity: r.severity,
      level: r.escalationLevel,
      status: r.status,
      overdueHours: escalationDue(
        {
          severity: r.severity,
          status: r.status,
          createdAt: r.createdAt,
          escalatedAt: r.escalatedAt,
          level: r.escalationLevel,
        },
        now,
      ).overdueHours,
      createdAt: r.createdAt,
    }));
}
export async function claim(actor: Actor, reportId: string) {
  const r = await prisma.a44CaseReport.findUnique({ where: { id: reportId } });
  if (!r) return fail(404, "Report not found.");
  if (!mayHandle(r.escalationLevel, actor.role)) fail(403, "This report is above your level.");
  if (!reportTransition(r.status, "in_review") && r.status !== "in_review")
    fail(409, "This report can't be taken now.");
  return prisma.a44CaseReport.update({
    where: { id: r.id },
    data: { assigneeId: actor.id, status: "in_review" },
  });
}
export const ladder = () => LADDER;
