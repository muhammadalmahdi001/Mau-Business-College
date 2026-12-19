// A43 LIVE035 — session incident reporting: anyone in a class can report a technical, abuse, disruption, privacy, safety or integrity incident; it is routed to the right office with a response deadline, tracked to resolution and listed for QA.
import { prisma } from "./prisma.js";
import { incidentRouting, INCIDENT_CATEGORIES } from "./a43-live-rules.js";
import { mustJoin, sessionCtx, notify } from "./a43-live-support.js";
import { fail, audit, isOversight, type Actor } from "./a43-kit.js";
export const categories = () => INCIDENT_CATEGORIES;
export async function report(
  actor: Actor,
  sessionId: string,
  i: {
    category: (typeof INCIDENT_CATEGORIES)[number];
    severity: "low" | "medium" | "high" | "critical";
    detail: string;
  },
) {
  const s = await mustJoin(actor, sessionId);
  if (i.detail.trim().length < 10) fail(400, "Describe what happened (at least a sentence).");
  const route = incidentRouting(i.category, i.severity);
  const row = await prisma.a43LiveIncident.create({
    data: {
      sessionId,
      reporterId: actor.id,
      category: i.category,
      severity: i.severity,
      detail: i.detail.trim().slice(0, 3000),
    },
  });
  let told = 0;
  for (const role of route.notifyRoles) {
    const users = await prisma.user.findMany({
      where: { role: role as never, isActive: true },
      select: { id: true },
      take: 10,
    });
    for (const u of users) {
      await notify(
        u.id,
        `Live class incident (${i.severity})`,
        `${s.title}: ${i.category}. Respond within ${route.slaHours}h.`,
      );
      told++;
    }
  }
  if (s.hostUserId !== actor.id)
    await notify(
      s.hostUserId,
      "Incident reported in your class",
      `A ${i.category} incident was reported in "${s.title}".`,
    );
  await audit(actor.id, "live.incident", "LiveClassSession", sessionId, {
    id: row.id,
    category: i.category,
    severity: i.severity,
  });
  return { id: row.id, respondWithinHours: route.slaHours, told };
}
export async function mine(actor: Actor) {
  return prisma.a43LiveIncident.findMany({
    where: { reporterId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      sessionId: true,
      category: true,
      severity: true,
      status: true,
      createdAt: true,
      resolutionNote: true,
    },
  });
}
export async function queue(actor: Actor, filter: { status?: string; sessionId?: string } = {}) {
  if (!isOversight(actor.role) && actor.role !== "TRAINER") fail(403, "For staff.");
  const rows = await prisma.a43LiveIncident.findMany({
    where: {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.sessionId ? { sessionId: filter.sessionId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const now = Date.now();
  return rows.map((r) => {
    const sla = incidentRouting(r.category, r.severity).slaHours;
    return {
      ...r,
      dueAt: new Date(r.createdAt.getTime() + sla * 3_600_000),
      overdue: r.status !== "resolved" && now > r.createdAt.getTime() + sla * 3_600_000,
    };
  });
}
export async function resolve(actor: Actor, id: string, note: string) {
  if (!isOversight(actor.role)) fail(403, "Only office roles resolve incidents.");
  const r = await prisma.a43LiveIncident.findUnique({ where: { id } });
  if (!r) return fail(404, "Incident not found.");
  if (note.trim().length < 5) fail(400, "Say what was done.");
  await prisma.a43LiveIncident.update({
    where: { id },
    data: {
      status: "resolved",
      resolutionNote: note.trim().slice(0, 1000),
      resolvedById: actor.id,
    },
  });
  await notify(r.reporterId, "Your incident report was resolved", note.trim().slice(0, 300));
  void sessionCtx;
  return { id, status: "resolved" };
}
