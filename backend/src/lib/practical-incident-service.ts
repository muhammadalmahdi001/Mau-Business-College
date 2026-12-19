// A33 CBA032 — practical assessment incident records: safety, injury, equipment or conduct events; severity is derived; high-severity incidents alert the registrar and QA at once; closing needs an action note.
import { prisma } from "./prisma.js";
import { incidentCloseProblem, incidentProblem, incidentSeverity } from "./a33-cba-rules.js";
import { audit, fail, notify } from "./a33-kit.js";

export async function reportIncident(
  input: {
    sessionId: string;
    studentId?: string | null;
    kind: string;
    description: string;
    danger?: boolean;
    actionTaken?: string | null;
  },
  actorId: string,
) {
  const severity = incidentSeverity(input.kind, input.danger === true);
  const bad = incidentProblem({ kind: input.kind, description: input.description, severity });
  if (bad) fail(400, bad);
  if (
    !(await prisma.practicalSession.findUnique({
      where: { id: input.sessionId },
      select: { id: true },
    }))
  )
    fail(404, "Session not found.");
  const row = await prisma.practicalIncident.create({
    data: {
      sessionId: input.sessionId,
      studentId: input.studentId ?? null,
      kind: input.kind,
      severity,
      description: input.description.trim(),
      actionTaken: input.actionTaken?.trim() || null,
      reportedById: actorId,
    },
  });
  if (severity === "high")
    for (const u of await prisma.user.findMany({
      where: { role: { in: ["REGISTRAR", "QA_OFFICER", "PRINCIPAL"] } },
      select: { id: true },
      take: 10,
    }))
      await notify(
        u.id,
        "Serious practical-assessment incident",
        `${input.kind}: ${input.description.trim().slice(0, 160)}`,
      );
  await audit(actorId, "PRACTICAL_INCIDENT_REPORTED", "PracticalIncident", row.id, { severity });
  return row;
}
export async function closeIncident(id: string, actionTaken: string, actorId: string) {
  const i = await prisma.practicalIncident.findUnique({ where: { id } });
  if (!i) return fail(404, "Incident not found.");
  const bad = incidentCloseProblem({ status: i.status, severity: i.severity, actionTaken });
  if (bad) fail(409, bad);
  await audit(actorId, "PRACTICAL_INCIDENT_CLOSED", "PracticalIncident", id);
  return prisma.practicalIncident.update({
    where: { id },
    data: { status: "closed", actionTaken: actionTaken.trim(), closedAt: new Date() },
  });
}
export const listIncidents = (f: { sessionId?: string; status?: string }) =>
  prisma.practicalIncident.findMany({
    where: {
      ...(f.sessionId ? { sessionId: f.sessionId } : {}),
      ...(f.status ? { status: f.status } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
