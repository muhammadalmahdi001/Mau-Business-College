// A32 GRD035 — special consideration: request within 14 days, a different person decides; approval records the missing-work treatment so the gradebook follows it.
import { prisma } from "./prisma.js";
import {
  considerationDecisionProblem,
  considerationProblem,
  outcomeTreatment,
} from "./grade-ops-rules.js";
import { recordTreatment } from "./missing-assessment-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function requestConsideration(
  input: { assessmentId: string; studentUserId: string; kind: string; evidenceNote: string },
  actorId: string,
) {
  const a = await prisma.assessment.findUnique({
    where: { id: input.assessmentId },
    select: { scheduledAt: true, closesAt: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const bad = considerationProblem(input, a.closesAt ?? a.scheduledAt, new Date());
  if (bad) fail(400, bad);
  if (
    await prisma.specialConsideration.findFirst({
      where: {
        assessmentId: input.assessmentId,
        studentUserId: input.studentUserId,
        status: "pending",
      },
      select: { id: true },
    })
  )
    fail(409, "A request for this assessment is already waiting.");
  const row = await prisma.specialConsideration.create({
    data: { ...input, evidenceNote: input.evidenceNote.trim(), requestedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "SPECIAL_CONSIDERATION_REQUESTED",
      entityType: "SpecialConsideration",
      entityId: row.id,
    },
  });
  return row;
}
export async function decideConsideration(
  id: string,
  input: { approve: boolean; outcome?: string | null; note?: string | null },
  actorId: string,
) {
  const r = await prisma.specialConsideration.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const bad = considerationDecisionProblem(r, actorId, input.approve, input.outcome, input.note);
  if (bad) fail(409, bad);
  const row = await prisma.specialConsideration.update({
    where: { id },
    data: {
      status: input.approve ? "approved" : "rejected",
      outcome: input.approve ? input.outcome! : null,
      decidedById: actorId,
      decisionNote: input.note?.trim() || null,
      decidedAt: new Date(),
    },
  });
  if (input.approve)
    await recordTreatment(
      {
        assessmentId: r.assessmentId,
        studentUserId: r.studentUserId,
        treatment: outcomeTreatment(input.outcome!),
        reason: `Special consideration (${r.kind.replace("_", " ")}) approved: ${input.outcome}`,
        sourceConsiderationId: id,
      },
      actorId,
    ).catch(() => undefined);
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: input.approve ? "SPECIAL_CONSIDERATION_APPROVED" : "SPECIAL_CONSIDERATION_REFUSED",
      entityType: "SpecialConsideration",
      entityId: id,
    },
  });
  await prisma.notification.create({
    data: {
      userId: r.studentUserId,
      channel: "in_app",
      title: input.approve
        ? "Special consideration approved"
        : "Special consideration not approved",
      body: input.approve
        ? `Outcome: ${input.outcome}.`
        : input.note?.trim() || "Your request was not approved.",
      sentAt: new Date(),
    },
  });
  return row;
}
export async function listConsiderations(status?: string) {
  return prisma.specialConsideration.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
