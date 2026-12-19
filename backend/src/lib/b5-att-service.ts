// B5 ATT-011 / ATT-012 — the attachment officer records workplace visits (the outcome comes from the checks, and a visit schedule keeps each placement covered)
// and reports incidents, which serious and critical ones must escalate to the right senior officer within a deadline.
import { prisma } from "./prisma.js";
import { audit, fail, notify, nameOf, people, type Actor } from "./gov-common.js";
import * as R from "./b5-att-rules.js";

export const OFFICERS = ["ATTACHMENT_OFFICER", "SUPER_ADMIN"] as const;
export const SENIOR = ["REGISTRAR", "DEPUTY_PRINCIPAL", "PRINCIPAL"] as const;
export const READERS = [...OFFICERS, ...SENIOR, "AUDITOR", "QA_OFFICER"] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);
const mayRead = (a: Actor) => {
  if (!isIn(READERS, a.role)) fail(403, "Not available for your role.");
};
const mayLog = (a: Actor) => {
  if (!isIn(OFFICERS, a.role))
    fail(403, "Only the attachment officer can record visits and report incidents.");
};

const placementLabel = async (ids: string[]) => {
  const rows = await prisma.attachmentPlacement.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      status: true,
      supervisorName: true,
      student: { select: { fullName: true, studentNumber: true } },
      employer: { select: { name: true } },
    },
  });
  return new Map(
    rows.map((p) => [
      p.id,
      {
        id: p.id,
        student: p.student.fullName,
        studentNumber: p.student.studentNumber,
        employer: p.employer.name,
        supervisor: p.supervisorName,
        startDate: p.startDate,
        endDate: p.endDate,
        status: p.status,
      },
    ]),
  );
};
export async function options(actor: Actor) {
  mayRead(actor);
  const ps = await prisma.attachmentPlacement.findMany({
    where: { status: { in: ["active", "completed"] } },
    orderBy: { startDate: "desc" },
    take: 300,
    select: { id: true },
  });
  const m = await placementLabel(ps.map((p) => p.id));
  return {
    modes: R.MODES,
    checks: R.CHECKS,
    kinds: R.KINDS,
    severities: R.SEVERITIES,
    escalateHours: R.ESCALATE_WITHIN_HOURS,
    canLog: isIn(OFFICERS, actor.role),
    canResolveSerious: isIn(SENIOR, actor.role) || actor.role === "SUPER_ADMIN",
    placements: ps.map((p) => m.get(p.id)!).filter(Boolean),
  };
}
/** Active placements with their visit schedule status, most overdue first. */
export async function schedule(actor: Actor) {
  mayRead(actor);
  const now = new Date();
  const ps = await prisma.attachmentPlacement.findMany({
    where: { status: "active" },
    take: 500,
    select: { id: true },
  });
  const [m, visits] = await Promise.all([
    placementLabel(ps.map((p) => p.id)),
    prisma.attachmentVisit.findMany({
      where: { placementId: { in: ps.map((p) => p.id) } },
      select: {
        placementId: true,
        visitedAt: true,
        outcome: true,
        followUpBy: true,
        followUpDone: true,
      },
    }),
  ]);
  const rank: Record<string, number> = { overdue: 0, due_soon: 1, on_track: 2, not_required: 3 };
  const items = ps
    .map((p) => {
      const pl = m.get(p.id)!;
      const mine = visits.filter((v) => v.placementId === p.id);
      const clock = R.visitClock(
        pl,
        mine.map((v) => v.visitedAt),
        now,
      );
      return {
        ...pl,
        visits: mine.length,
        clock,
        openFollowUps: mine.filter((v) => v.followUpBy && !v.followUpDone).length,
        lastOutcome:
          mine.sort((a, b) => b.visitedAt.getTime() - a.visitedAt.getTime())[0]?.outcome ?? null,
      };
    })
    .sort(
      (a, b) =>
        rank[a.clock.state] - rank[b.clock.state] ||
        (a.clock.dueBy?.getTime() ?? 0) - (b.clock.dueBy?.getTime() ?? 0),
    );
  return {
    items,
    tally: {
      overdue: items.filter((i) => i.clock.state === "overdue").length,
      dueSoon: items.filter((i) => i.clock.state === "due_soon").length,
      followUps: items.reduce((n, i) => n + i.openFollowUps, 0),
    },
  };
}
export async function listVisits(actor: Actor, placementId: string) {
  mayRead(actor);
  const rows = await prisma.attachmentVisit.findMany({
    where: { placementId },
    orderBy: { visitedAt: "desc" },
    take: 100,
  });
  const who = await people(rows.map((r) => r.visitorId));
  return {
    items: rows.map((v) => ({
      id: v.id,
      visitedAt: v.visitedAt,
      mode: v.mode,
      visitor: nameOf(who, v.visitorId),
      summary: v.summary,
      checks: {
        supervisorMet: v.supervisorMet,
        safetyOk: v.safetyOk,
        tasksMatchPlan: v.tasksMatchPlan,
        logbookReviewed: v.logbookReviewed,
        studentInterviewed: v.studentInterviewed,
      },
      outcome: v.outcome,
      followUpBy: v.followUpBy,
      followUpDone: v.followUpDone,
      followUpNote: v.followUpNote,
    })),
  };
}
export async function recordVisit(actor: Actor, placementId: string, v: R.VisitInput) {
  mayLog(actor);
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    select: { startDate: true, endDate: true, status: true, studentId: true },
  });
  if (!p) fail(404, "That placement does not exist.");
  const bad = R.visitProblem(v, p, new Date());
  if (bad) fail(400, bad);
  const outcome = R.outcomeOf(v.checks);
  const row = await prisma.attachmentVisit.create({
    data: {
      placementId,
      visitedAt: v.visitedAt,
      mode: v.mode,
      visitorId: actor.id,
      summary: v.summary.trim(),
      ...v.checks,
      outcome,
      followUpBy: outcome === "satisfactory" ? null : v.followUpBy,
    },
  });
  await audit(actor, "ATTACHMENT_VISIT_RECORDED", "AttachmentVisit", row.id, {
    placementId,
    outcome,
  });
  if (outcome === "unsafe") {
    const staff = await prisma.user.findMany({
      where: { role: { in: ["PRINCIPAL", "REGISTRAR"] }, isActive: true },
      select: { id: true },
      take: 10,
    });
    await notify(
      staff.map((s) => s.id),
      "Unsafe attachment workplace",
      "A workplace visit found conditions that are not safe for a student. See Attachment visits.",
    );
  }
  return { id: row.id, outcome };
}
export async function completeFollowUp(actor: Actor, visitId: string, note: string) {
  mayLog(actor);
  const v = await prisma.attachmentVisit.findUnique({ where: { id: visitId } });
  if (!v) fail(404, "That visit does not exist.");
  if (!v.followUpBy) fail(409, "That visit has no follow-up.");
  if (v.followUpDone) fail(409, "The follow-up is already done.");
  if (note.trim().length < 20) fail(400, "Say what was done, in at least 20 characters.");
  await prisma.attachmentVisit.update({
    where: { id: visitId },
    data: { followUpDone: true, followUpNote: note.trim() },
  });
  await audit(actor, "ATTACHMENT_FOLLOWUP_DONE", "AttachmentVisit", visitId, {});
  return { ok: true };
}
const shapeInc = (i: any, pl: Map<string, any>, who: Map<string, any>, now: Date) => ({
  id: i.id,
  code: i.code,
  placement: pl.get(i.placementId) ?? null,
  kind: i.kind,
  severity: i.severity,
  description: i.description,
  occurredAt: i.occurredAt,
  status: i.status,
  reportedBy: nameOf(who, i.reportedById),
  clock: R.incClock(i.status, i.escalateDue, now),
  escalateDue: i.escalateDue,
  escalatedToRole: i.escalatedToRole,
  escalatedAt: i.escalatedAt,
  escalatedBy: nameOf(who, i.escalatedById),
  escalationNote: i.escalationNote,
  resolution: i.resolution,
  resolvedBy: nameOf(who, i.resolvedById),
  resolvedAt: i.resolvedAt,
  closedAt: i.closedAt,
  createdAt: i.createdAt,
});
export async function listIncidents(actor: Actor, scope: string) {
  mayRead(actor);
  const now = new Date();
  const where =
    scope === "open"
      ? { status: { in: ["reported", "escalated"] } }
      : scope === "resolved"
        ? { status: "resolved" }
        : {};
  const rows = await prisma.attachmentIncident.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const [pl, who] = await Promise.all([
    placementLabel(rows.map((r) => r.placementId)),
    people(rows.flatMap((r) => [r.reportedById, r.escalatedById, r.resolvedById])),
  ]);
  const items = rows.map((r) => shapeInc(r, pl, who, now));
  return {
    items,
    tally: {
      open: items.filter((i) => ["reported", "escalated"].includes(i.status)).length,
      overdue: items.filter((i) => i.clock.state === "overdue").length,
      awaitingSenior: items.filter((i) => i.status === "escalated").length,
    },
  };
}
export async function reportIncident(
  actor: Actor,
  placementId: string,
  i: { kind: string; severity: string; description: string; occurredAt: Date },
) {
  mayLog(actor);
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    select: { id: true, student: { select: { userId: true } } },
  });
  if (!p) fail(404, "That placement does not exist.");
  const severity = R.floorSeverity(i.kind, i.severity);
  const bad = R.incidentProblem({ ...i, severity }, new Date());
  if (bad) fail(400, bad);
  const now = new Date();
  const n =
    (await prisma.attachmentIncident.count({
      where: { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
    })) + 1;
  const row = await prisma.attachmentIncident.create({
    data: {
      code: R.incidentCode(n, now),
      placementId,
      kind: i.kind,
      severity,
      description: i.description.trim(),
      occurredAt: i.occurredAt,
      reportedById: actor.id,
      escalateDue: R.escalateDue(severity, now),
    },
  });
  await audit(actor, "ATTACHMENT_INCIDENT_REPORTED", "AttachmentIncident", row.id, {
    code: row.code,
    severity,
    kind: i.kind,
  });
  return {
    id: row.id,
    code: row.code,
    severity,
    raisedTo: severity !== i.severity ? severity : undefined,
    escalateWithinHours: R.ESCALATE_WITHIN_HOURS[severity],
  };
}
export async function escalate(actor: Actor, id: string, toRole: string, note: string) {
  mayLog(actor);
  const inc = await prisma.attachmentIncident.findUnique({ where: { id } });
  if (!inc) fail(404, "That incident does not exist.");
  if (!R.canMove(inc.status, "escalated"))
    fail(409, `A ${inc.status} incident cannot be escalated.`);
  const allowed = R.ESCALATE_TO[inc.severity] ?? [...SENIOR];
  if (!allowed.includes(toRole))
    fail(
      400,
      inc.severity === "critical"
        ? "A critical incident goes to the Principal."
        : "Choose the Registrar, Deputy Principal or Principal.",
    );
  if (note.trim().length < 20) fail(400, "Tell them what you need, in at least 20 characters.");
  await prisma.attachmentIncident.update({
    where: { id },
    data: {
      status: "escalated",
      escalatedToRole: toRole,
      escalatedAt: new Date(),
      escalatedById: actor.id,
      escalationNote: note.trim(),
    },
  });
  await audit(actor, "ATTACHMENT_INCIDENT_ESCALATED", "AttachmentIncident", id, {
    toRole,
    late: !!inc.escalateDue && inc.escalateDue < new Date(),
  });
  const to = await prisma.user.findMany({
    where: { role: toRole as never, isActive: true },
    select: { id: true },
    take: 10,
  });
  await notify(
    to.map((u) => u.id),
    `Attachment incident ${inc.code} (${inc.severity})`,
    note.trim(),
  );
  return { ok: true };
}
export async function resolve(actor: Actor, id: string, resolution: string) {
  if (!isIn([...OFFICERS, ...SENIOR], actor.role)) fail(403, "Your role cannot resolve incidents.");
  const inc = await prisma.attachmentIncident.findUnique({ where: { id } });
  if (!inc) fail(404, "That incident does not exist.");
  if (!R.canMove(inc.status, "resolved")) fail(409, `A ${inc.status} incident cannot be resolved.`);
  const bad = R.resolveProblem({
    severity: inc.severity,
    status: inc.status,
    role: actor.role,
    resolution,
  });
  if (bad) fail(inc.status === "reported" && inc.severity !== "minor" ? 409 : 403, bad);
  await prisma.attachmentIncident.update({
    where: { id },
    data: {
      status: "resolved",
      resolution: resolution.trim(),
      resolvedById: actor.id,
      resolvedAt: new Date(),
    },
  });
  await audit(actor, "ATTACHMENT_INCIDENT_RESOLVED", "AttachmentIncident", id, {});
  return { ok: true };
}
export async function close(actor: Actor, id: string) {
  const inc = await prisma.attachmentIncident.findUnique({ where: { id } });
  if (!inc) fail(404, "That incident does not exist.");
  if (!R.mayClose(inc.severity, actor.role))
    fail(
      403,
      inc.severity === "critical"
        ? "Only the Principal can close a critical incident."
        : "Your role cannot close incidents.",
    );
  if (!R.canMove(inc.status, "closed")) fail(409, "Only a resolved incident can be closed.");
  await prisma.attachmentIncident.update({
    where: { id },
    data: { status: "closed", closedById: actor.id, closedAt: new Date() },
  });
  await audit(actor, "ATTACHMENT_INCIDENT_CLOSED", "AttachmentIncident", id, {});
  return { ok: true };
}
