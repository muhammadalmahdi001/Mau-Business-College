// A35 SEC029 — security incident response workflows: reported → triaged → contained → eradicated → recovered → closed, each step needing a note, triage needing an owner, closing needing root cause and lessons (and, where personal data was involved, a record that the regulator was told). Every step lands on the incident timeline. A sweep alerts the team when a critical or high incident has not been triaged within its response time (1 h / 4 h) and when a regulator deadline is within 12 hours.
import { prisma } from "./prisma.js";
import { incidentOverdue, transitionProblem } from "./a35-sec-rules.js";
import { RESPONSE_TEAM } from "./security-incident-report-service.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
const need = (a: Actor) => {
  if (!RESPONSE_TEAM.includes(a.role)) fail(403, "Only the response team can work an incident.");
};
async function incident(id: string) {
  return (
    (await prisma.securityIncident.findUnique({ where: { id } })) ??
    fail(404, "Incident not found.")
  );
}
export async function assignIncident(actor: Actor, id: string, assigneeId: string) {
  need(actor);
  const i = await incident(id);
  if (i.status === "closed") fail(409, "This incident is closed.");
  const u = await prisma.user.findUnique({
    where: { id: assigneeId },
    select: { id: true, role: true, isActive: true },
  });
  if (!u || !u.isActive || !RESPONSE_TEAM.includes(u.role))
    fail(400, "Choose an active member of the response team.");
  await prisma.securityIncident.update({ where: { id }, data: { assigneeId } });
  await prisma.securityIncidentEvent.create({
    data: {
      incidentId: id,
      actorId: actor.id,
      kind: "assigned",
      note: `Assigned to ${assigneeId}.`,
    },
  });
  await notify(assigneeId, `You own security incident ${i.ref}`, i.title);
  return { assigned: true };
}
export async function advanceIncident(
  actor: Actor,
  id: string,
  to: string,
  note: string,
  extra: { rootCause?: string; lessons?: string; regulatorNotified?: boolean } = {},
) {
  need(actor);
  const i = await incident(id);
  const regulatorNotified = !!i.regulatorNotifiedAt || extra.regulatorNotified === true;
  const bad = transitionProblem(i.status, to, {
    note,
    hasAssignee: !!i.assigneeId,
    rootCause: extra.rootCause ?? i.rootCause,
    lessons: extra.lessons ?? i.lessons,
    personalData: i.affectsPersonalData,
    regulatorNotified,
  });
  if (bad) fail(409, bad);
  const now = new Date();
  const stamp: Record<string, object> = {
    triaged: { triagedAt: now },
    contained: { containedAt: now },
    recovered: { recoveredAt: now },
    closed: { closedAt: now },
  };
  const res = await prisma.securityIncident.updateMany({
    where: { id, status: i.status },
    data: {
      status: to,
      ...(stamp[to] ?? {}),
      ...(extra.rootCause ? { rootCause: extra.rootCause.trim() } : {}),
      ...(extra.lessons ? { lessons: extra.lessons.trim() } : {}),
      ...(extra.regulatorNotified && !i.regulatorNotifiedAt ? { regulatorNotifiedAt: now } : {}),
    },
  });
  if (!res.count) fail(409, "Someone else just moved this incident. Reload and try again.");
  await prisma.securityIncidentEvent.create({
    data: { incidentId: id, actorId: actor.id, kind: to, note: note.trim() },
  });
  if (to === "closed")
    await notify(
      i.reportedById,
      `Security incident ${i.ref} is closed`,
      "Thank you for reporting it.",
    );
  await audit(actor.id, "SECURITY_INCIDENT_ADVANCED", "SecurityIncident", id, {
    from: i.status,
    to,
  });
  return incident(id);
}
export async function recordRegulatorNotified(actor: Actor, id: string, note: string) {
  need(actor);
  const i = await incident(id);
  if (!i.affectsPersonalData) fail(409, "This incident isn't marked as involving personal data.");
  if (i.regulatorNotifiedAt) fail(409, "Already recorded.");
  if (note.trim().length < 10) fail(400, "Say who was told and how (at least 10 characters).");
  const now = new Date();
  await prisma.securityIncident.update({ where: { id }, data: { regulatorNotifiedAt: now } });
  await prisma.securityIncidentEvent.create({
    data: { incidentId: id, actorId: actor.id, kind: "regulator_notified", note: note.trim() },
  });
  return {
    regulatorNotifiedAt: now,
    withinDeadline: !i.notifyRegulatorBy || now <= i.notifyRegulatorBy,
  };
}
export async function incidentTimeline(actor: Actor, id: string) {
  if (![...RESPONSE_TEAM, "AUDITOR"].includes(actor.role)) {
    const i = await incident(id);
    if (i.reportedById !== actor.id) return fail(404, "Incident not found.");
    return { incident: { ref: i.ref, title: i.title, status: i.status }, events: [] as unknown[] };
  }
  const i = await incident(id);
  return {
    incident: i,
    events: await prisma.securityIncidentEvent.findMany({
      where: { incidentId: id },
      orderBy: { createdAt: "asc" },
      take: 500,
    }),
  };
}
export async function sweepIncidentSla(now = new Date()) {
  const open = await prisma.securityIncident.findMany({
    where: { status: { not: "closed" } },
    take: 500,
  });
  const team = await activeUsersWithRole("ICT_ADMIN", 10);
  let late = 0,
    deadlines = 0;
  for (const i of open) {
    if (
      incidentOverdue(i.severity, i.status, i.createdAt, now) &&
      !(await prisma.securityIncidentEvent.count({
        where: { incidentId: i.id, kind: "sla_alert" },
      }))
    ) {
      for (const u of new Set([...team, ...(i.assigneeId ? [i.assigneeId] : [])]))
        await notify(
          u,
          `Incident ${i.ref} has not been triaged`,
          `${i.severity} incidents need a response within ${i.severity === "critical" ? "1 hour" : i.severity === "high" ? "4 hours" : "the response time"}.`,
        );
      await prisma.securityIncidentEvent.create({
        data: { incidentId: i.id, kind: "sla_alert", note: "Response time passed without triage." },
      });
      late++;
    }
    if (
      i.notifyRegulatorBy &&
      !i.regulatorNotifiedAt &&
      i.notifyRegulatorBy.getTime() - now.getTime() < 12 * 3_600_000 &&
      !(await prisma.securityIncidentEvent.count({
        where: { incidentId: i.id, kind: "deadline_alert" },
      }))
    ) {
      for (const u of new Set([...team, ...(await activeUsersWithRole("PRINCIPAL", 2))]))
        await notify(
          u,
          `Regulator deadline for ${i.ref}`,
          `Notify by ${i.notifyRegulatorBy.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
        );
      await prisma.securityIncidentEvent.create({
        data: {
          incidentId: i.id,
          kind: "deadline_alert",
          note: "Regulator deadline within 12 hours.",
        },
      });
      deadlines++;
    }
  }
  return { checked: open.length, late, deadlines };
}
let timer: NodeJS.Timeout | null = null;
export function startIncidentSlaSweep(): boolean {
  if (timer || process.env.INCIDENT_SLA_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepIncidentSla().catch((e) => console.error("[incident-sla]", e)),
    900_000,
  );
  timer.unref?.();
  return true;
}
export function stopIncidentSlaSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
