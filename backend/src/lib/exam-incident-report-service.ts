// A32 EXM018 — structured incident reports (category, severity, place, time, witnesses); serious ones notify the examination office.
import { prisma } from "./prisma.js";
import { incidentProblem, needsEscalation } from "./exam-ops-rules.js";
import { logExamAccess } from "./exam-access-log-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function reportIncident(
  input: {
    assessmentId: string;
    studentId?: string | null;
    category: string;
    severity: string;
    description: string;
    location?: string | null;
    occurredAt?: Date | null;
    witnesses?: string | null;
    sessionId?: string | null;
  },
  actorId: string,
) {
  const bad = incidentProblem(input);
  if (bad) fail(400, bad);
  if (
    !(await prisma.assessment.findUnique({
      where: { id: input.assessmentId },
      select: { id: true },
    }))
  )
    fail(404, "Assessment not found.");
  const incident = await prisma.examIncident.create({
    data: {
      assessmentId: input.assessmentId,
      studentId: input.studentId ?? null,
      reportedById: actorId,
      description: input.description.trim(),
    },
  });
  await prisma.examIncidentDetail.create({
    data: {
      incidentId: incident.id,
      category: input.category,
      severity: input.severity,
      location: input.location?.trim() || null,
      occurredAt: input.occurredAt ?? null,
      witnesses: input.witnesses?.trim() || null,
      sessionId: input.sessionId ?? null,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_INCIDENT_REPORTED",
      entityType: "ExamIncident",
      entityId: incident.id,
      metadata: { category: input.category, severity: input.severity },
    },
  });
  if (needsEscalation(input.severity, input.category)) {
    const office = await prisma.user.findMany({
      where: { role: { in: ["EXAMINATION_OFFICER", "PRINCIPAL"] } },
      select: { id: true },
      take: 20,
    });
    for (const u of office)
      await prisma.notification.create({
        data: {
          userId: u.id,
          channel: "in_app",
          title: "Serious exam incident reported",
          body: `${input.category.replace("_", " ")} (${input.severity}). Open Exam operations → Incidents.`,
          sentAt: new Date(),
        },
      });
  }
  await logExamAccess({
    assessmentId: input.assessmentId,
    userId: actorId,
    kind: "incident_report",
    detail: incident.id,
  });
  return incident;
}
export async function listIncidents(filter: { status?: string; assessmentId?: string }) {
  const rows = await prisma.examIncident.findMany({
    where: {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.assessmentId ? { assessmentId: filter.assessmentId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const det = await prisma.examIncidentDetail.findMany({
    where: { incidentId: { in: rows.map((r) => r.id) } },
  });
  const d = new Map(det.map((x) => [x.incidentId, x]));
  return rows.map((r) => ({
    ...r,
    category: d.get(r.id)?.category ?? "other",
    severity: d.get(r.id)?.severity ?? "medium",
    location: d.get(r.id)?.location ?? null,
    occurredAt: d.get(r.id)?.occurredAt ?? null,
    witnesses: d.get(r.id)?.witnesses ?? null,
  }));
}
