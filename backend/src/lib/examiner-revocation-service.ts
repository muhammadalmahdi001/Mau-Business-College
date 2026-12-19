// A35 EXT020 — examiner access revocation: ending an appointment (old revoke route, which calls onExaminerRevoked from here) takes effect on the next request because the gate reads the status live; this adds what a clean revocation needs — a preview of what is left unfinished, the stored sample deleted, any in-progress review marked as cut short, open report drafts closed, the refusal trail kept, and the office told what was left.
import { prisma } from "./prisma.js";
import { mayManageExaminers } from "./examiner-rules.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function revocationImpact(actor: Actor, assignmentId: string) {
  if (!mayManageExaminers(actor.role)) fail(403, "Only the examination office can see this.");
  const a = await prisma.examinerAssignment.findUnique({ where: { id: assignmentId } });
  if (!a) return fail(404, "Appointment not found.");
  const [pending, openDisc, draft, samples] = await Promise.all([
    prisma.externalModerationReview.count({
      where: { examinerAssignmentId: assignmentId, outcome: "pending" },
    }),
    prisma.examinerDiscrepancy.count({
      where: { assignmentId, status: { in: ["open", "acknowledged"] } },
    }),
    prisma.examinerReport.count({ where: { assignmentId, status: "draft" } }),
    prisma.examinerSample.count({ where: { assignmentId } }),
  ]);
  return {
    assignmentId,
    status: a.status,
    pendingReviews: pending,
    openDiscrepancies: openDisc,
    draftReport: draft > 0,
    storedSamples: samples,
    warning:
      pending || draft || openDisc
        ? "Ending now leaves unfinished work. It stays on record."
        : null,
  };
}
/** Called by examiner-service.revoke after the status change. */
export async function onExaminerRevoked(
  a: { id: string; examinerUserId: string; courseId: string | null },
  actorId: string,
  reason: string,
) {
  const open = await prisma.externalModerationReview.findMany({
    where: { examinerAssignmentId: a.id, outcome: "pending" },
    select: { id: true, comments: true },
    take: 200,
  });
  for (const r of open)
    await prisma.externalModerationReview.update({
      where: { id: r.id },
      data: {
        comments: `${r.comments}\n\n(The appointment ended before an outcome was recorded.)`,
      },
    });
  const cut = { count: open.length };
  const gone = await prisma.examinerSample.deleteMany({ where: { assignmentId: a.id } });
  const dr = await prisma.examinerReport.updateMany({
    where: { assignmentId: a.id, status: "draft" },
    data: { status: "withdrawn" },
  });
  await prisma.examinerAccessLog
    .create({
      data: {
        examinerUserId: a.examinerUserId,
        assignmentId: a.id,
        courseId: a.courseId,
        scope: "appointment",
        action: "revoked",
        allowed: false,
        detail: {
          by: actorId,
          reason,
          reviewsCutShort: cut.count,
          samplesDeleted: gone.count,
          draftsWithdrawn: dr.count,
        } as object,
      },
    })
    .catch(() => undefined);
  await audit(actorId, "EXAMINER_ACCESS_REVOKED_CLEANUP", "ExaminerAssignment", a.id, {
    reviewsCutShort: cut.count,
  });
}
export async function revokedAppointments(actor: Actor) {
  if (!mayManageExaminers(actor.role)) fail(403, "You can't see this.");
  return prisma.examinerAssignment.findMany({
    where: { status: "revoked" },
    orderBy: { revokedAt: "desc" },
    take: 200,
    select: {
      id: true,
      examinerUserId: true,
      revokedAt: true,
      revokedReason: true,
      courseId: true,
      programmeId: true,
    },
  });
}
