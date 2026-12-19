// A33 ASN022 — late-submission approval workflow: a student asks the deadline be reopened after the cutoff; trainer decides up to a week late, registry beyond. Approval grants a time-boxed extension that the existing submission window honours.
import { prisma } from "./prisma.js";
import {
  daysLateOf,
  lateDecisionProblem,
  lateGrantUntil,
  lateRequestProblem,
  lateTier,
} from "./a33-assignment-rules.js";
import { audit, enrolledInAssignment, fail, notify, teachingAssignment } from "./a33-kit.js";

export async function requestLateAcceptance(
  assignmentId: string,
  input: { reason: string; evidenceNote?: string | null },
  userId: string,
) {
  const a = await prisma.assignment.findUnique({ where: { id: assignmentId } });
  if (!a || a.status !== "PUBLISHED") return fail(404, "Assignment not found.");
  await enrolledInAssignment(userId, a.courseId);
  const prev = await prisma.assignmentLateRequest.findUnique({
    where: { assignmentId_studentUserId: { assignmentId, studentUserId: userId } },
  });
  const now = new Date();
  const bad = lateRequestProblem(
    {
      reason: input.reason,
      cutoffAt: a.cutoffAt,
      dueAt: a.dueAt,
      lateMode: a.lateMode,
      existingStatus: prev?.status ?? null,
    },
    now,
  );
  if (bad) fail(409, bad);
  const days = daysLateOf(a.cutoffAt ?? a.dueAt, now);
  const data = {
    reason: input.reason.trim(),
    evidenceNote: input.evidenceNote?.trim() || null,
    daysLate: days,
    tier: lateTier(days),
    status: "pending",
    decidedById: null,
    decisionNote: null,
    grantedUntil: null,
    decidedAt: null,
    createdAt: now,
  };
  const row = prev
    ? await prisma.assignmentLateRequest.update({ where: { id: prev.id }, data })
    : await prisma.assignmentLateRequest.create({
        data: { assignmentId, studentUserId: userId, ...data },
      });
  await audit(userId, "ASSIGNMENT_LATE_REQUESTED", "AssignmentLateRequest", row.id, { days });
  return row;
}
export async function decideLateRequest(
  id: string,
  approve: boolean,
  note: string | null,
  actor: { id: string; role: string },
) {
  const r = await prisma.assignmentLateRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const a = await teachingAssignment(actor, r.assignmentId);
  const bad = lateDecisionProblem(r, actor, approve, note);
  if (bad) fail(409, bad);
  const now = new Date();
  const until = approve ? lateGrantUntil(now) : null;
  await prisma.$transaction(async (tx) => {
    await tx.assignmentLateRequest.update({
      where: { id },
      data: {
        status: approve ? "approved" : "refused",
        decidedById: actor.id,
        decisionNote: note?.trim() || null,
        grantedUntil: until,
        decidedAt: now,
      },
    });
    if (approve)
      await tx.assignmentExtension.upsert({
        where: {
          assignmentId_studentUserId: {
            assignmentId: r.assignmentId,
            studentUserId: r.studentUserId,
          },
        },
        create: {
          assignmentId: r.assignmentId,
          studentUserId: r.studentUserId,
          requestedDueAt: until!,
          reason: `Late acceptance: ${r.reason}`.slice(0, 500),
          status: "APPROVED",
          grantedDueAt: until,
          decidedById: actor.id,
          decidedAt: now,
          decisionNote: note?.trim() || null,
        },
        update: {
          status: "APPROVED",
          grantedDueAt: until,
          decidedById: actor.id,
          decidedAt: now,
          decisionNote: note?.trim() || null,
        },
      });
  });
  await notify(
    r.studentUserId,
    approve ? `Late work accepted: ${a.title}` : `Late work not accepted: ${a.title}`,
    approve
      ? `You can hand in until ${until!.toISOString().slice(0, 16).replace("T", " ")} UTC.`
      : note?.trim() || "Your request was not approved.",
  );
  await audit(
    actor.id,
    approve ? "ASSIGNMENT_LATE_APPROVED" : "ASSIGNMENT_LATE_REFUSED",
    "AssignmentLateRequest",
    id,
  );
  return prisma.assignmentLateRequest.findUnique({ where: { id } });
}
export const lateQueue = (f: { assignmentId?: string; status?: string; tier?: string }) =>
  prisma.assignmentLateRequest.findMany({
    where: {
      ...(f.assignmentId ? { assignmentId: f.assignmentId } : {}),
      status: f.status ?? "pending",
      ...(f.tier ? { tier: f.tier } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
export const myLateRequests = (userId: string) =>
  prisma.assignmentLateRequest.findMany({
    where: { studentUserId: userId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
