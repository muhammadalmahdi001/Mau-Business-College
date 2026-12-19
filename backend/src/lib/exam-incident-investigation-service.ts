// A32 EXM038 — the investigation trail for an incident: notes, evidence, interviews, finding, outcome; closing needs a finding and an outcome.
import { prisma } from "./prisma.js";
import { closeIncidentProblem, entryProblem } from "./exam-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function addEntry(incidentId: string, kind: string, body: string, actorId: string) {
  const inc = await prisma.examIncident.findUnique({
    where: { id: incidentId },
    select: { id: true, status: true },
  });
  if (!inc) return fail(404, "Incident not found.");
  const bad = entryProblem(kind, body, inc.status);
  if (bad) fail(409, bad);
  if (inc.status === "open")
    await prisma.examIncident.update({
      where: { id: incidentId },
      data: { status: "investigating" },
    });
  const row = await prisma.examIncidentEntry.create({
    data: { incidentId, kind, body: body.trim(), actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_INCIDENT_RECORD_ADDED",
      entityType: "ExamIncident",
      entityId: incidentId,
      metadata: { kind },
    },
  });
  return row;
}
export async function closeIncident(incidentId: string, resolution: string, actorId: string) {
  const inc = await prisma.examIncident.findUnique({
    where: { id: incidentId },
    select: { id: true, status: true },
  });
  if (!inc) return fail(404, "Incident not found.");
  if (inc.status === "resolved") return fail(409, "This incident is already closed.");
  const bad = closeIncidentProblem(
    await prisma.examIncidentEntry.findMany({ where: { incidentId }, select: { kind: true } }),
    resolution,
  );
  if (bad) fail(409, bad);
  const row = await prisma.examIncident.update({
    where: { id: incidentId },
    data: {
      status: "resolved",
      resolution: resolution.trim(),
      resolvedById: actorId,
      resolvedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_INCIDENT_CLOSED",
      entityType: "ExamIncident",
      entityId: incidentId,
    },
  });
  return row;
}
export async function reopenIncident(incidentId: string, reason: string, actorId: string) {
  const inc = await prisma.examIncident.findUnique({
    where: { id: incidentId },
    select: { status: true },
  });
  if (!inc || inc.status !== "resolved")
    return fail(409, "Only a closed incident can be reopened.");
  if (!(reason ?? "").trim()) return fail(400, "Say why it is being reopened.");
  const row = await prisma.examIncident.update({
    where: { id: incidentId },
    data: { status: "investigating", resolvedAt: null, resolvedById: null },
  });
  await prisma.examIncidentEntry.create({
    data: { incidentId, kind: "note", body: `Reopened: ${reason.trim()}`, actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_INCIDENT_REOPENED",
      entityType: "ExamIncident",
      entityId: incidentId,
    },
  });
  return row;
}
export async function trail(incidentId: string) {
  const rows = await prisma.examIncidentEntry.findMany({
    where: { incidentId },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.actorId))] } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({ ...r, actorEmail: m.get(r.actorId) ?? "" }));
}
