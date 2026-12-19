// A34 TRN024 — grade change requests: a trainer-facing flow over GradeOverride (A32 GRD014): choose a reason category, see the status of your requests, withdraw a pending one, and approvers get an ageing queue with the learner and assessment named.
import { prisma } from "./prisma.js";
import { gradeChangeProblem, requestAgeing } from "./a34-trn-rules.js";
import { requestOverride, decideOverride } from "./grade-override-service.js";
import { audit, fail } from "./a34-kit.js";

type Actor = { id: string; role: string };
const totalOf = async (submissionId: string) => {
  const s = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      score: true,
      assessment: { select: { totalMarks: true, title: true } },
      assignment: { select: { totalMarks: true, title: true } },
    },
  });
  return s ?? fail(404, "Submission not found.");
};
export async function requestGradeChange(
  input: { submissionId: string; newScore: number; reasonCategory: string; reason: string },
  actor: Actor,
) {
  const s = await totalOf(input.submissionId);
  const total = s.assessment?.totalMarks ?? s.assignment?.totalMarks ?? 0;
  const bad = gradeChangeProblem({
    reasonCategory: input.reasonCategory,
    reason: input.reason,
    oldScore: s.score,
    newScore: input.newScore,
    totalMarks: total,
  });
  if (bad) fail(400, bad);
  if (
    await prisma.gradeOverride.findFirst({
      where: { submissionId: input.submissionId, status: "pending" },
      select: { id: true },
    })
  )
    fail(409, "A change for this submission is already waiting for a decision.");
  return requestOverride(
    {
      submissionId: input.submissionId,
      newScore: input.newScore,
      reason: `[${input.reasonCategory}] ${input.reason.trim()}`,
    },
    actor,
  );
}
export async function myRequests(actor: Actor) {
  const rows = await prisma.gradeOverride.findMany({
    where: { requestedById: actor.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return { requests: rows, ageing: requestAgeing(rows, new Date()) };
}
export async function withdrawRequest(id: string, actor: Actor) {
  const r = await prisma.gradeOverride.findUnique({ where: { id } });
  if (!r || r.requestedById !== actor.id) return fail(404, "Request not found.");
  if (r.status !== "pending") fail(409, "Only a pending request can be withdrawn.");
  const row = await prisma.gradeOverride.update({
    where: { id },
    data: {
      status: "withdrawn",
      decidedAt: new Date(),
      decisionNote: "Withdrawn by the requester.",
    },
  });
  await audit(actor.id, "GRADE_CHANGE_WITHDRAWN", "Submission", r.submissionId, { overrideId: id });
  return row;
}
/** Approver queue: oldest first, with who and what the change is about. */
export async function approverQueue() {
  const rows = await prisma.gradeOverride.findMany({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const now = new Date();
  const subs = await prisma.submission.findMany({
    where: { id: { in: rows.map((r) => r.submissionId) } },
    select: {
      id: true,
      studentUserId: true,
      assessment: { select: { title: true, totalMarks: true } },
      assignment: { select: { title: true, totalMarks: true } },
    },
  });
  const by = new Map(subs.map((s) => [s.id, s]));
  return {
    ageing: requestAgeing(rows, now),
    queue: rows.map((r) => {
      const s = by.get(r.submissionId);
      return {
        ...r,
        studentUserId: s?.studentUserId ?? null,
        item: s?.assessment?.title ?? s?.assignment?.title ?? null,
        totalMarks: s?.assessment?.totalMarks ?? s?.assignment?.totalMarks ?? null,
        ageDays: Math.floor((now.getTime() - r.createdAt.getTime()) / 86_400_000),
      };
    }),
  };
}
export const decideGradeChange = decideOverride;
