// A4 (ACL019, ACL009) — who may change a mark, and when. Before this, PATCH /exams/submissions/:id/grade
// (and grade-rubric, practical-score, quiz marks/regrade) let any trainer overwrite ANY submission, on any course,
// even after the examination office had approved the results. Post-approval changes now go through the existing
// results-amendment workflow (separate requester and approver), which is the only path that may touch an approved mark.
import { prisma } from "./prisma.js";
import { canTeachCourse, type Actor } from "./course-access.js";
import { scopeProblem } from "./access-scope-service.js"; // A32 ACL007/005
import { lockedMessageFor } from "./grade-lock-service.js"; // A32 GRD039

import { decideGrading, type GradingDecision } from "./grade-rules.js";
export { MARKS_LOCKED_MESSAGE, decideGrading } from "./grade-rules.js";

export async function gradingGate(
  actor: Actor,
  submissionId: string,
): Promise<GradingDecision & { before?: number | null }> {
  const sub = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      score: true,
      assessmentId: true,
      studentUserId: true,
      assessment: {
        select: { courseId: true, resultsApprovedAt: true, resultsSubmittedForApprovalAt: true },
      },
    },
  });
  if (!sub) return { ok: false, status: 404, message: "Submission not found.", code: "NOT_FOUND" };
  const a = sub.assessment;
  // A32 ACL007/ACL005: scoped graders only mark assessments (and cohorts) their grants cover.
  if (sub.assessmentId) {
    const denied = await scopeProblem(
      actor.id,
      "assessment",
      sub.assessmentId,
      "grade",
      sub.studentUserId,
    );
    if (denied) return { ok: false, status: 403, message: denied, code: "FORBIDDEN" };
    const locked = await lockedMessageFor(sub.assessmentId); // A32 GRD039: a manual lock stops marking before approval
    if (locked) return { ok: false, status: 409, message: locked, code: "GRADES_LOCKED" };
  }
  const teaches = a ? await canTeachCourse(actor, a.courseId) : false;
  const d = decideGrading({
    role: actor.role,
    teaches: actor.role === "TRAINER" ? teaches : true,
    resultsApprovedAt: a?.resultsApprovedAt,
    resultsSubmittedForApprovalAt: a?.resultsSubmittedForApprovalAt,
  });
  return d.ok ? { ...d, before: sub.score } : d;
}

export async function assessmentGate(actor: Actor, assessmentId: string): Promise<GradingDecision> {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { courseId: true, resultsApprovedAt: true, resultsSubmittedForApprovalAt: true },
  });
  if (!a) return { ok: false, status: 404, message: "Assessment not found.", code: "NOT_FOUND" };
  const denied = await scopeProblem(actor.id, "assessment", assessmentId, "manage"); // A32 ACL007
  if (denied) return { ok: false, status: 403, message: denied, code: "FORBIDDEN" };
  const locked = await lockedMessageFor(assessmentId); // A32 GRD039
  if (locked) return { ok: false, status: 409, message: locked, code: "GRADES_LOCKED" };
  return decideGrading({
    role: actor.role,
    teaches: actor.role === "TRAINER" ? await canTeachCourse(actor, a.courseId) : true,
    resultsApprovedAt: a.resultsApprovedAt,
    resultsSubmittedForApprovalAt: a.resultsSubmittedForApprovalAt,
  });
}
