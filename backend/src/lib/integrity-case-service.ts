import { prisma } from "./prisma.js";
import { canTeachCourse } from "./course-access.js";
import {
  assignProblem,
  decisionProblem,
  flagCaseDescription,
  flagEscalationProblem,
  flagMarker,
  openProblem,
  similarityCaseDescription,
} from "./integrity-case-rules.js";
import { sessionForStaff } from "./exam-service.js";
import { enforce as enforceHumanReview } from "./human-review-before-decision-service.js";
import { evaluate as evaluateRepeat } from "./repeat-incident-reporting-service.js";

type Actor = { id: string; role: string };
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

async function addEvent(caseId: string, actorId: string, action: string, note?: string | null) {
  await prisma.integrityCaseEvent.create({ data: { caseId, actorId, action, note: note ?? null } });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: `INTEGRITY_CASE_${action.toUpperCase()}`,
      entityType: "IntegrityCase",
      entityId: caseId,
    },
  });
}

export async function openCase(
  actor: Actor,
  input: { studentId: string; submissionId?: string; raisedBy: string; description: string },
) {
  const p = openProblem(actor.role, input.description);
  if (p) throw fail(403, p);
  const student = await prisma.student.findUnique({
    where: { id: input.studentId },
    select: { id: true, userId: true },
  });
  if (!student) throw fail(404, "Student not found.");
  if (input.submissionId) {
    const sub = await prisma.submission.findUnique({
      where: { id: input.submissionId },
      select: { studentUserId: true, assessment: { select: { courseId: true } } },
    });
    if (!sub) throw fail(404, "Submission not found.");
    if (sub.studentUserId !== student.userId)
      throw fail(400, "That submission does not belong to this student.");
    if (
      actor.role === "TRAINER" &&
      sub.assessment &&
      !(await canTeachCourse(actor, sub.assessment.courseId))
    )
      throw fail(403, "You do not teach this course.");
  } else if (actor.role === "TRAINER") {
    throw fail(400, "Trainers must attach the submission the concern is about.");
  }
  const created = await prisma.integrityCase.create({
    data: {
      studentId: input.studentId,
      submissionId: input.submissionId,
      raisedBy: input.raisedBy,
      description: input.description,
    },
  });
  await addEvent(created.id, actor.id, "opened", input.raisedBy);
  return created;
}

export async function assignCase(actor: Actor, caseId: string, assigneeUserId: string) {
  const c = await prisma.integrityCase.findUnique({ where: { id: caseId } });
  if (!c) throw fail(404, "Case not found.");
  const assignee = await prisma.user.findUnique({
    where: { id: assigneeUserId },
    select: { id: true, role: true },
  });
  const p = assignProblem(actor.role, assignee?.role ?? null, c.status);
  if (p) throw fail(400, p);
  const updated = await prisma.integrityCase.update({
    where: { id: caseId },
    data: { assignedToId: assigneeUserId, assignedAt: new Date() },
  });
  await addEvent(caseId, actor.id, c.assignedToId ? "reassigned" : "assigned", assigneeUserId);
  return updated;
}

export async function decideCase(
  actor: Actor,
  caseId: string,
  to: string,
  sanction: string | undefined,
  note: string,
) {
  const c = await prisma.integrityCase.findUnique({ where: { id: caseId } });
  if (!c) throw fail(404, "Case not found.");
  const p = decisionProblem({
    role: actor.role,
    userId: actor.id,
    assignedToId: c.assignedToId,
    from: c.status,
    to,
    sanction,
    note,
  });
  if (p) throw fail(409, p);
  await enforceHumanReview(caseId, to); // A45 INT015
  const updated = await prisma.integrityCase.update({
    where: { id: caseId },
    data: {
      status: to,
      sanction: to === "upheld" ? sanction : to === "dismissed" ? null : c.sanction,
      decisionNote: note,
      decidedById: actor.id,
      decidedAt: new Date(),
    },
  });
  await addEvent(caseId, actor.id, to, note);
  if (to === "upheld") await evaluateRepeat(caseId); // A45 INT019
  return updated;
}

export async function caseTimeline(caseId: string) {
  return prisma.integrityCaseEvent.findMany({ where: { caseId }, orderBy: { createdAt: "asc" } });
}

/** INT007: record the reviewer's outcome on a similarity check; a concern can open an integrity case in one step. */
export async function reviewSimilarity(
  actor: Actor,
  checkId: string,
  outcome: "no_concern" | "concern",
  note: string,
  openCaseNow: boolean,
) {
  const check = await prisma.similarityCheck.findUnique({
    where: { id: checkId },
    include: {
      assessment: { select: { courseId: true, title: true } },
      submission: { select: { id: true, studentUserId: true } },
    },
  });
  if (!check) throw fail(404, "Similarity check not found.");
  if (actor.role === "TRAINER" && !(await canTeachCourse(actor, check.assessment.courseId)))
    throw fail(403, "You do not teach this course.");
  let integrityCaseId = check.integrityCaseId;
  if (outcome === "concern" && openCaseNow && !integrityCaseId) {
    const student = await prisma.student.findUnique({
      where: { userId: check.submission.studentUserId ?? "" },
      select: { id: true },
    });
    if (!student) throw fail(404, "No student record for this submission.");
    const c = await openCase(actor, {
      studentId: student.id,
      submissionId: check.submission.id,
      raisedBy: actor.role === "TRAINER" ? "TRAINER" : "EXAMINER",
      description: similarityCaseDescription(
        check.similarityScore,
        check.checkMethod,
        check.assessment.title,
      ),
    });
    integrityCaseId = c.id;
    await addEvent(c.id, actor.id, "similarity_linked", checkId);
  }
  return prisma.similarityCheck.update({
    where: { id: checkId },
    data: {
      reviewedBy: actor.id,
      reviewedAt: new Date(),
      reviewOutcome: integrityCaseId ? "case_opened" : outcome,
      reviewNote: note,
      integrityCaseId,
    },
  });
}

/** A28 INT025: open an integrity case from an exam-session anomaly flag. One open case per flag. */
export async function openCaseFromExamFlag(
  actor: Actor,
  sessionId: string,
  flagId: string,
  note?: string | null,
) {
  const p = flagEscalationProblem(actor.role);
  if (p) throw fail(403, p);
  const session = await sessionForStaff(actor, sessionId);
  const flag = await prisma.examSessionSecurityFlag.findUnique({ where: { id: flagId } });
  if (!flag || flag.sessionId !== sessionId) throw fail(404, "Flag not found for this session.");
  const existing = await prisma.integrityCase.findFirst({
    where: { description: { contains: flagMarker(flagId) } },
    select: { id: true },
  });
  if (existing) throw fail(409, "An integrity case already exists for this flag.");
  const student = await prisma.student.findUnique({
    where: { userId: session.studentUserId },
    select: { id: true },
  });
  if (!student) throw fail(404, "No student record for this session.");
  const [assessment, submission] = await Promise.all([
    prisma.assessment.findUnique({ where: { id: session.assessmentId }, select: { title: true } }),
    prisma.submission.findFirst({
      where: { assessmentId: session.assessmentId, studentUserId: session.studentUserId },
      select: { id: true },
    }),
  ]);
  const created = await openCase(actor, {
    studentId: student.id,
    submissionId: submission?.id,
    raisedBy: actor.role === "TRAINER" ? "TRAINER" : "EXAMINER",
    description: flagCaseDescription(flag, assessment?.title ?? "assessment", note),
  });
  if (!flag.reviewedAt)
    await prisma.examSessionSecurityFlag.update({
      where: { id: flagId },
      data: { reviewedBy: actor.id, reviewedAt: new Date() },
    });
  return created;
}
