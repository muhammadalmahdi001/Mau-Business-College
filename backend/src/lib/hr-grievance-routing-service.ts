// B3 HRM-027 — decide who may handle a grievance, suggest the least-loaded eligible person, and log the routing.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, fail, nameOf, people, type Actor } from "./hr-common.js";
import { assign } from "./hr-grievance-service.js";
import { leastLoaded, routeGrievance, type Party } from "./hr-grievance-routing-rules.js";

const CATEGORIES = ["workload", "conduct", "pay", "safety", "discrimination", "other"];

async function party(id: string | null | undefined): Promise<Party> {
  if (!id) return null;
  const u = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true } });
  return u ? { id: u.id, role: u.role } : null;
}

async function suggestion(roles: string[], exclude: string[]) {
  const users = await prisma.user.findMany({
    where: { role: { in: roles as never[] }, isActive: true },
    select: { id: true },
    take: 50,
  });
  if (!users.length) return { id: null as string | null, name: "", candidates: 0 };
  const load = await prisma.hrGrievance.groupBy({
    by: ["assignedToId"],
    where: {
      assignedToId: { in: users.map((u) => u.id) },
      status: { in: ["received", "investigating", "escalated"] },
    },
    _count: { _all: true },
  });
  const open = new Map(load.map((l) => [l.assignedToId as string, l._count._all]));
  const id = leastLoaded(
    users.map((u) => ({ id: u.id, open: open.get(u.id) ?? 0 })),
    exclude,
  );
  const who = await people([id]);
  return { id, name: nameOf(who, id), candidates: users.length };
}

export async function rules(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_grievance");
  return CATEGORIES.map((category) => ({
    category,
    raisedByStaff: routeGrievance({ id: "a", role: "TRAINER" }, null, category),
    hrOfficerInvolved: routeGrievance({ id: "a", role: "HR_OFFICER" }, null, category),
    principalNamed: routeGrievance(
      { id: "a", role: "TRAINER" },
      { id: "b", role: "PRINCIPAL" },
      category,
    ),
  }));
}

export async function testCase(
  actor: Actor,
  i: { raisedById: string; againstUserId?: string | null; category: string },
) {
  await assertBusinessRecordAccess(actor, "hr_grievance");
  if (!CATEGORIES.includes(i.category)) fail(400, "Choose a grievance category.");
  const raiser = await party(i.raisedById);
  if (!raiser) fail(404, "The person raising the grievance could not be found.");
  const subject = await party(i.againstUserId);
  if (i.againstUserId && !subject) fail(404, "The person named could not be found.");
  const route = routeGrievance(raiser, subject, i.category);
  const s = await suggestion(route.handlerRoles, [raiser.id, subject?.id ?? ""]);
  return { ...route, suggestedId: s.id, suggestedName: s.name, eligiblePeople: s.candidates };
}

export async function routeCase(actor: Actor, grievanceId: string, assignNow: boolean) {
  await assertBusinessRecordAccess(actor, "hr_grievance", { write: true });
  const g = await prisma.hrGrievance.findUnique({ where: { id: grievanceId } });
  if (!g) fail(404, "Grievance not found.");
  const route = routeGrievance(await party(g.raisedById), await party(g.againstUserId), g.category);
  const s = await suggestion(route.handlerRoles, [g.raisedById, g.againstUserId ?? ""]);
  await prisma.hrGrievanceRouteLog.create({
    data: {
      grievanceId,
      handlerRoles: route.handlerRoles,
      suggestedId: s.id,
      conflicts: route.conflicts,
      actorId: actor.id,
    },
  });
  await audit(actor, "GRIEVANCE_ROUTED", "HrGrievance", grievanceId, {
    roles: route.handlerRoles,
    conflicts: route.conflicts.length,
  });
  if (assignNow) {
    if (!s.id)
      fail(409, "No eligible person is available. Ask the system administrator to add one.");
    await assign(actor, grievanceId, s.id);
  }
  return { ...route, suggestedId: s.id, suggestedName: s.name, assigned: assignNow };
}

export async function unrouted(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_grievance");
  const rows = await prisma.hrGrievance.findMany({
    where: { status: "received", assignedToId: null },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  const who = await people(rows.flatMap((r) => [r.raisedById, r.againstUserId]));
  return rows.map((g) => ({
    id: g.id,
    caseNumber: g.caseNumber,
    category: g.category,
    raisedBy: g.confidential ? "Confidential" : nameOf(who, g.raisedById),
    against: nameOf(who, g.againstUserId),
    at: g.createdAt.toISOString(),
  }));
}

export async function routingLog(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_grievance");
  const rows = await prisma.hrGrievanceRouteLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const gs = await prisma.hrGrievance.findMany({
    where: { id: { in: rows.map((r) => r.grievanceId) } },
    select: { id: true, caseNumber: true },
  });
  const who = await people(rows.flatMap((r) => [r.actorId, r.suggestedId]));
  const num = new Map(gs.map((g) => [g.id, g.caseNumber]));
  return rows.map((r) => ({
    id: r.id,
    caseNumber: num.get(r.grievanceId) ?? "",
    roles: r.handlerRoles,
    conflicts: r.conflicts,
    suggested: nameOf(who, r.suggestedId),
    by: nameOf(who, r.actorId),
    at: r.createdAt.toISOString(),
  }));
}
