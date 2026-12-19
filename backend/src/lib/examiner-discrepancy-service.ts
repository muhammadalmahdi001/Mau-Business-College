// A35 EXT012 — moderation discrepancy reporting: the examiner reports a discrepancy (marking inconsistency, wrong total, unclear marking guide, a faulty question, grade boundary) against a paper, optionally naming an anonymous script code or question. The examination office is told, must acknowledge, and records how it was resolved or why it disputes it; the examiner sees the response.
import { prisma } from "./prisma.js";
import { discrepancyProblem, resolutionProblem } from "./a35-ext-rules.js";
import { mayManageExaminers, mayReadModeration } from "./examiner-rules.js";
import { requireGrant } from "./examiner-service.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function reportDiscrepancy(
  actor: Actor,
  assessmentId: string,
  input: {
    kind: string;
    detail: string;
    candidateCode?: string | null;
    questionId?: string | null;
  },
) {
  const { grant } = await requireGrant(actor, assessmentId);
  const bad = discrepancyProblem(input.kind, input.detail);
  if (bad) fail(400, bad);
  if (input.questionId) {
    const link = await prisma.assessmentQuestion.findFirst({
      where: { assessmentId, questionId: input.questionId },
      select: { questionId: true },
    });
    if (!link) fail(400, "That question isn't in this paper.");
  }
  const dup = await prisma.examinerDiscrepancy.findFirst({
    where: {
      assessmentId,
      examinerUserId: actor.id,
      kind: input.kind,
      status: "open",
      questionId: input.questionId ?? null,
      candidateCode: input.candidateCode ?? null,
    },
  });
  if (dup) fail(409, "You have already reported this and it is still open.");
  const row = await prisma.examinerDiscrepancy.create({
    data: {
      assessmentId,
      assignmentId: grant.id,
      examinerUserId: actor.id,
      kind: input.kind,
      detail: input.detail.trim(),
      candidateCode: input.candidateCode ?? null,
      questionId: input.questionId ?? null,
    },
  });
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { title: true },
  });
  const office = await activeUsersWithRole("EXAMINATION_OFFICER", 10);
  for (const id of new Set([grant.assignedById, ...office]))
    await notify(
      id,
      "An examiner reported a discrepancy",
      `${a?.title ?? "Assessment"}: ${input.kind.replace(/_/g, " ")}`,
    );
  await audit(actor.id, "examiner.discrepancy.report", "ExaminerDiscrepancy", row.id, {
    assessmentId,
    kind: input.kind,
  });
  return row;
}
export async function myDiscrepancies(actor: Actor, assessmentId?: string) {
  if (actor.role !== "EXTERNAL_EXAMINER") fail(403, "Only examiners have reports.");
  return prisma.examinerDiscrepancy.findMany({
    where: { examinerUserId: actor.id, ...(assessmentId ? { assessmentId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
export async function discrepancyQueue(actor: Actor, status = "open") {
  if (!mayReadModeration(actor.role)) fail(403, "You can't read examiner discrepancies.");
  const rows = await prisma.examinerDiscrepancy.findMany({
    where: { status },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  const t = await prisma.assessment.findMany({
    where: { id: { in: rows.map((r) => r.assessmentId) } },
    select: { id: true, title: true },
  });
  const m = new Map(t.map((x) => [x.id, x.title]));
  return rows.map((r) => ({ ...r, assessment: m.get(r.assessmentId) ?? "" }));
}
export async function respondToDiscrepancy(actor: Actor, id: string, state: string, note: string) {
  if (!mayManageExaminers(actor.role))
    fail(403, "Only the examination office can respond to a discrepancy.");
  const d = await prisma.examinerDiscrepancy.findUnique({ where: { id } });
  if (!d) return fail(404, "Discrepancy not found.");
  const bad = resolutionProblem(state, d.status, note);
  if (bad) fail(400, bad);
  const res = await prisma.examinerDiscrepancy.updateMany({
    where: { id, status: { not: "resolved" } },
    data: {
      status: state,
      responseNote: note.trim() || null,
      respondedById: actor.id,
      respondedAt: new Date(),
    },
  });
  if (!res.count) fail(409, "This discrepancy is already resolved.");
  await notify(
    d.examinerUserId,
    `Your discrepancy report was ${state}`,
    note.trim().slice(0, 300) || "The examination office has seen it.",
  );
  await audit(actor.id, "examiner.discrepancy.respond", "ExaminerDiscrepancy", id, { state });
  return prisma.examinerDiscrepancy.findUnique({ where: { id } });
}
