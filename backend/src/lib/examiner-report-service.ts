// A35 EXT014 — examiner report generation: the system gathers the figures (papers available and reviewed, approvals and change requests, discrepancies raised and still open, evidence cases reviewed), the examiner writes the summary and recommendation, then submits. A submitted report is frozen, the office acknowledges it, and a report can't be submitted while discrepancies are open without the examiner confirming.
import { prisma } from "./prisma.js";
import { reportProblem } from "./a35-ext-rules.js";
import { mayReadModeration, mayManageExaminers } from "./examiner-rules.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function reportMetrics(examinerUserId: string, assignmentId: string) {
  const a = await prisma.examinerAssignment.findUnique({ where: { id: assignmentId } });
  if (!a || a.examinerUserId !== examinerUserId) return fail(404, "Appointment not found.");
  const papers = await prisma.assessment.findMany({
    where: {
      isDraft: false,
      ...(a.courseId
        ? { courseId: a.courseId }
        : { course: { unit: { programmeId: a.programmeId ?? "none" } } }),
    },
    select: { id: true },
  });
  const ids = papers.map((p) => p.id);
  const [reviews, disc, evidence] = await Promise.all([
    prisma.externalModerationReview.findMany({
      where: { examinerId: examinerUserId, assessmentId: { in: ids } },
      select: { assessmentId: true, outcome: true },
    }),
    prisma.examinerDiscrepancy.findMany({ where: { assignmentId }, select: { status: true } }),
    prisma.examinerEvidenceReview.count({ where: { assignmentId } }),
  ]);
  return {
    papers: ids.length,
    reviewed: new Set(reviews.map((r) => r.assessmentId)).size,
    approved: reviews.filter((r) => r.outcome === "approved").length,
    changesRequested: reviews.filter((r) => r.outcome === "changes_requested").length,
    pending: reviews.filter((r) => r.outcome === "pending").length,
    discrepancies: disc.length,
    openDiscrepancies: disc.filter((d) => d.status === "open" || d.status === "acknowledged")
      .length,
    evidenceReviewed: evidence,
  };
}
export async function saveReportDraft(
  actor: Actor,
  assignmentId: string,
  input: { summary: string; recommendation: string },
) {
  if (actor.role !== "EXTERNAL_EXAMINER") fail(403, "Only the examiner writes the report.");
  const metrics = await reportMetrics(actor.id, assignmentId);
  const existing = await prisma.examinerReport.findUnique({ where: { assignmentId } });
  if (existing && existing.status !== "draft")
    fail(409, "This report has been submitted and can't be changed.");
  return prisma.examinerReport.upsert({
    where: { assignmentId },
    create: {
      assignmentId,
      examinerUserId: actor.id,
      summary: input.summary,
      recommendation: input.recommendation,
      metrics: metrics as object,
    },
    update: {
      summary: input.summary,
      recommendation: input.recommendation,
      metrics: metrics as object,
      updatedAt: new Date(),
    },
  });
}
export async function submitReport(
  actor: Actor,
  assignmentId: string,
  confirmOpenDiscrepancies = false,
) {
  if (actor.role !== "EXTERNAL_EXAMINER") fail(403, "Only the examiner submits the report.");
  const r = await prisma.examinerReport.findUnique({ where: { assignmentId } });
  if (!r || r.examinerUserId !== actor.id) return fail(404, "Save your report first.");
  if (r.status !== "draft") fail(409, "Already submitted.");
  const a = await prisma.examinerAssignment.findUnique({ where: { id: assignmentId } });
  if (a!.status !== "active")
    fail(
      403,
      "This appointment has ended, so a report can't be submitted. Ask the examination office.",
    ); // an appointment that has just run out may still report; a revoked one may not
  const m = await reportMetrics(actor.id, assignmentId);
  const bad = reportProblem({
    summary: r.summary,
    recommendation: r.recommendation,
    reviewed: m.reviewed,
    openDiscrepancies: m.openDiscrepancies,
  });
  if (bad) fail(400, bad);
  if (m.openDiscrepancies > 0 && !confirmOpenDiscrepancies)
    fail(
      409,
      `${m.openDiscrepancies} discrepancy report(s) are still open. Confirm to submit anyway.`,
    );
  const row = await prisma.examinerReport.update({
    where: { assignmentId },
    data: { status: "submitted", submittedAt: new Date(), metrics: m as object },
  });
  for (const id of new Set([
    a!.assignedById,
    ...(await activeUsersWithRole("EXAMINATION_OFFICER", 10)),
    ...(await activeUsersWithRole("QA_OFFICER", 5)),
  ]))
    await notify(
      id,
      "An external examiner's report is in",
      `Recommendation: ${r.recommendation.replace(/_/g, " ")}`,
    );
  await audit(actor.id, "examiner.report.submit", "ExaminerReport", row.id, {
    recommendation: r.recommendation,
  });
  return row;
}
export async function reportsForOffice(actor: Actor) {
  if (!mayReadModeration(actor.role)) fail(403, "You can't read examiner reports.");
  return prisma.examinerReport.findMany({
    where: { status: { not: "draft" } },
    orderBy: { submittedAt: "desc" },
    take: 200,
  });
}
export async function myReport(actor: Actor, assignmentId: string) {
  const r = await prisma.examinerReport.findUnique({ where: { assignmentId } });
  if (r && r.examinerUserId !== actor.id) return null;
  return { report: r, metrics: await reportMetrics(actor.id, assignmentId) };
}
export async function acknowledgeReport(actor: Actor, assignmentId: string) {
  if (!mayManageExaminers(actor.role))
    fail(403, "Only the examination office acknowledges reports.");
  const res = await prisma.examinerReport.updateMany({
    where: { assignmentId, status: "submitted" },
    data: { status: "acknowledged", acknowledgedById: actor.id, acknowledgedAt: new Date() },
  });
  if (!res.count) fail(409, "There is no submitted report to acknowledge.");
  const r = await prisma.examinerReport.findUnique({ where: { assignmentId } });
  await notify(
    r!.examinerUserId,
    "Your report was received",
    "The examination office has acknowledged it. Thank you.",
  );
  await audit(actor.id, "examiner.report.acknowledge", "ExaminerReport", r!.id);
  return r;
}
