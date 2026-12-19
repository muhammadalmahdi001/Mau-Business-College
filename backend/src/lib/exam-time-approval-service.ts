// A32 EXM023 — additional-time approval: request with a reason, a second person decides, approval becomes the student's accommodation.
import { prisma } from "./prisma.js";
import { timeDecisionProblem, timeRequestProblem } from "./exam-ops-rules.js";
import { getExamPolicy } from "./exam-policy-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function requestTime(
  input: { assessmentId: string; studentUserId: string; minutes: number; reason: string },
  actorId: string,
) {
  const bad = timeRequestProblem(input, await getExamPolicy());
  if (bad) fail(400, bad);
  const a = await prisma.assessment.findUnique({
    where: { id: input.assessmentId },
    select: { id: true, resultsApprovedAt: true },
  });
  if (!a) fail(404, "Assessment not found.");
  if (a!.resultsApprovedAt)
    fail(409, "Results are approved; extra time can no longer be requested.");
  if (
    await prisma.examTimeRequest.findFirst({
      where: {
        assessmentId: input.assessmentId,
        studentUserId: input.studentUserId,
        status: "pending",
      },
      select: { id: true },
    })
  )
    fail(409, "A request for this student is already waiting.");
  const row = await prisma.examTimeRequest.create({
    data: { ...input, reason: input.reason.trim(), requestedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_TIME_REQUESTED",
      entityType: "ExamTimeRequest",
      entityId: row.id,
      metadata: { minutes: input.minutes },
    },
  });
  return row;
}
export async function decideTime(
  id: string,
  approve: boolean,
  note: string | null,
  actorId: string,
) {
  const r = await prisma.examTimeRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const policy = await getExamPolicy();
  const bad = timeDecisionProblem(r, actorId, approve, note, policy);
  if (bad) fail(409, bad);
  if (approve) {
    await prisma.examAccommodation.upsert({
      where: {
        assessmentId_studentUserId: {
          assessmentId: r.assessmentId,
          studentUserId: r.studentUserId,
        },
      },
      create: {
        assessmentId: r.assessmentId,
        studentUserId: r.studentUserId,
        extraTimeMinutes: r.minutes,
        notes: `Approved request ${r.id}`,
        status: "approved",
        grantedById: actorId,
      },
      update: { extraTimeMinutes: r.minutes, status: "approved", grantedById: actorId },
    });
  }
  const row = await prisma.examTimeRequest.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actorId,
      decisionNote: note?.trim() || null,
      decidedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: approve ? "EXAM_TIME_APPROVED" : "EXAM_TIME_REFUSED",
      entityType: "ExamTimeRequest",
      entityId: id,
    },
  });
  await prisma.notification.create({
    data: {
      userId: r.studentUserId,
      channel: "in_app",
      title: approve ? "Extra exam time approved" : "Extra exam time not approved",
      body: approve
        ? `You have ${r.minutes} extra minutes.`
        : note?.trim() || "Your request was not approved.",
      sentAt: new Date(),
    },
  });
  return row;
}
export async function listTimeRequests(status?: string) {
  return prisma.examTimeRequest.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
