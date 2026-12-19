// A18 — database side of external examiners (IAM008, EXT007, EXT011). Rules are in examiner-rules.ts.
// An examiner reaches an assessment only through an active appointment that covers its course. They never see student
// names, scripts, rosters or results: the paper and its marking guide, nothing more.
import { prisma } from "./prisma.js";
import {
  CONFIDENTIALITY_TERMS,
  appointmentProblem,
  describe,
  feedbackProblem,
  findGrant,
  mayManageExaminers,
  mayReadModeration,
  outcomeProblem,
  overlapProblem,
  responseProblem,
  type AcceptInput,
  type AssignmentRow,
  type Course,
} from "./examiner-rules.js";
import { displayNames } from "./quality-review-service.js";
import { requireExaminerAccess } from "./examiner-access-gate.js"; // A35 EXT001/003/016/019/020
import { CONFIDENTIALITY_VERSION } from "./a35-ext-rules.js";
import { onExaminerRevoked } from "./examiner-revocation-service.js"; // A35 EXT020

export class ExaminerError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}
type Actor = { id: string; role: string };

const audit = (
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
) =>
  prisma.auditLog
    .create({ data: { userId, action, entityType, entityId, metadata: metadata as object } })
    .catch(() => undefined);
const tell = (userId: string | null | undefined, title: string, body: string) =>
  userId
    ? prisma.notification
        .create({
          data: { userId, channel: "in_app", title, body: body.slice(0, 500), sentAt: new Date() },
        })
        .then(() => undefined)
        .catch(() => undefined)
    : Promise.resolve();

const toRow = (a: {
  id: string;
  examinerUserId: string;
  programmeId: string | null;
  courseId: string | null;
  validFrom: Date;
  validTo: Date;
  status: string;
  conflictOfInterest: boolean | null;
  confidentialityAcceptedAt: Date | null;
}): AssignmentRow => ({
  id: a.id,
  examinerUserId: a.examinerUserId,
  programmeId: a.programmeId,
  courseId: a.courseId,
  validFrom: a.validFrom,
  validTo: a.validTo,
  status: a.status,
  conflictOfInterest: a.conflictOfInterest,
  confidentialityAcceptedAt: a.confidentialityAcceptedAt,
});

async function scopeLabel(programmeId: string | null, courseId: string | null): Promise<string> {
  if (courseId) {
    const c = await prisma.course.findUnique({
      where: { id: courseId },
      select: { title: true, unit: { select: { code: true } } },
    });
    return c ? `${c.unit?.code ?? "Course"} — ${c.title}` : "Course (removed)";
  }
  if (programmeId) {
    const p = await prisma.programme.findUnique({
      where: { id: programmeId },
      select: { name: true },
    });
    return p ? p.name : "Programme (removed)";
  }
  return "—";
}

/** Appoint an examiner. Refuses when the person teaches in that scope: they could not moderate their own work. */
export async function appoint(
  actor: Actor,
  input: {
    examinerUserId: string;
    programmeId?: string | null;
    courseId?: string | null;
    validFrom: string;
    validTo: string;
  },
) {
  if (!mayManageExaminers(actor.role))
    throw new ExaminerError(
      "Only the examination office, registrar or quality office can appoint examiners.",
      403,
      "FORBIDDEN",
    );
  const validFrom = new Date(input.validFrom),
    validTo = new Date(input.validTo);
  const bad = appointmentProblem(
    { programmeId: input.programmeId, courseId: input.courseId, validFrom, validTo },
    new Date(),
  );
  if (bad) throw new ExaminerError(bad, 400, "BAD_APPOINTMENT");
  const user = await prisma.user.findUnique({
    where: { id: input.examinerUserId },
    select: { id: true, role: true, isActive: true },
  });
  if (!user || !user.isActive)
    throw new ExaminerError(
      "That examiner account was not found or is deactivated.",
      404,
      "NOT_FOUND",
    );
  if (user.role !== "EXTERNAL_EXAMINER")
    throw new ExaminerError(
      "Only accounts with the external examiner role can be appointed.",
      400,
      "BAD_ROLE",
    );
  const label = await scopeLabelOrThrow(input.programmeId ?? null, input.courseId ?? null);
  // Conflict check the college can make on its own: the examiner also teaches here, in that programme or course.
  const trainer = await prisma.trainer.findUnique({
    where: { userId: user.id },
    select: { id: true },
  });
  if (trainer) {
    const teaches = await prisma.course.count({
      where: {
        ...(input.courseId
          ? { id: input.courseId }
          : { unit: { programmeId: input.programmeId ?? undefined } }),
        OR: [{ trainerId: trainer.id }, { coTrainers: { some: { trainerId: trainer.id } } }],
      },
    });
    if (teaches > 0)
      throw new ExaminerError(
        "This person teaches in that scope, so they cannot be its external examiner.",
        409,
        "CONFLICT_OF_INTEREST",
      );
  }
  const existing = await prisma.examinerAssignment.findMany({
    where: { examinerUserId: user.id },
    select: { programmeId: true, courseId: true, validFrom: true, validTo: true, status: true },
  });
  const overlap = overlapProblem(existing, {
    programmeId: input.programmeId,
    courseId: input.courseId,
    validFrom,
    validTo,
  });
  if (overlap) throw new ExaminerError(overlap, 409, "OVERLAP");
  const row = await prisma.examinerAssignment.create({
    data: {
      examinerUserId: user.id,
      programmeId: input.programmeId ?? null,
      courseId: input.courseId ?? null,
      validFrom,
      validTo,
      assignedById: actor.id,
    },
  });
  await audit(actor.id, "examiner.appoint", "ExaminerAssignment", row.id, {
    examinerUserId: user.id,
    programmeId: row.programmeId,
    courseId: row.courseId,
  });
  await tell(
    user.id,
    "You have been invited to moderate assessments",
    `${label}. Open the examiner workspace to declare any conflict of interest and accept the confidentiality terms.`,
  );
  return row;
}

async function scopeLabelOrThrow(programmeId: string | null, courseId: string | null) {
  const label = await scopeLabel(programmeId, courseId);
  if (label.endsWith("(removed)"))
    throw new ExaminerError("That programme or course was not found.", 404, "NOT_FOUND");
  return label;
}

/** Managers see every appointment; an examiner sees their own. */
export async function listAppointments(actor: Actor) {
  const manage = mayReadModeration(actor.role);
  if (!manage && actor.role !== "EXTERNAL_EXAMINER")
    throw new ExaminerError("Your role has no examiner appointments.", 403, "FORBIDDEN");
  const rows = await prisma.examinerAssignment.findMany({
    where: manage ? {} : { examinerUserId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const names = await displayNames(rows.flatMap((r) => [r.examinerUserId, r.assignedById]));
  const now = new Date();
  return Promise.all(
    rows.map(async (r) => ({
      ...r,
      ...describe(toRow(r), now),
      scope: await scopeLabel(r.programmeId, r.courseId),
      examinerName: names.get(r.examinerUserId) ?? "Unknown",
      assignedByName: names.get(r.assignedById) ?? "Unknown",
    })),
  );
}

/** The examiner declares any conflict and accepts confidentiality. A declared conflict declines the appointment. */
export async function respond(actor: Actor, assignmentId: string, input: AcceptInput) {
  const a = await prisma.examinerAssignment.findUnique({ where: { id: assignmentId } });
  if (!a || a.examinerUserId !== actor.id)
    throw new ExaminerError("Appointment not found.", 404, "NOT_FOUND");
  if (a.status !== "invited")
    throw new ExaminerError(`This appointment is already ${a.status}.`, 409, "ALREADY_ANSWERED");
  if (a.validTo.getTime() < Date.now())
    throw new ExaminerError("This appointment has already ended.", 409, "EXPIRED");
  const bad = responseProblem(input);
  if (bad) throw new ExaminerError(bad, 400, "BAD_RESPONSE");
  const conflict = input.conflictOfInterest === true;
  const updated = await prisma.examinerAssignment.update({
    where: { id: assignmentId },
    data: conflict
      ? {
          status: "declined",
          conflictOfInterest: true,
          conflictNote: input.conflictNote!.trim(),
          conflictDeclaredAt: new Date(),
        }
      : {
          status: "active",
          conflictOfInterest: false,
          conflictNote: null,
          conflictDeclaredAt: new Date(),
          confidentialityAcceptedAt: new Date(),
        },
  });
  await audit(
    actor.id,
    conflict ? "examiner.decline" : "examiner.accept",
    "ExaminerAssignment",
    assignmentId,
    { conflict },
  );
  if (!conflict)
    await prisma.examinerAppointmentMeta
      .upsert({
        where: { assignmentId },
        create: { assignmentId, lastAckVersion: CONFIDENTIALITY_VERSION },
        update: { lastAckVersion: CONFIDENTIALITY_VERSION },
      })
      .catch(() => undefined); // A35 EXT018
  await tell(
    a.assignedById,
    conflict
      ? "An examiner declared a conflict of interest"
      : "An examiner accepted the appointment",
    `${await scopeLabel(a.programmeId, a.courseId)}`,
  );
  return updated;
}

export async function revoke(actor: Actor, assignmentId: string, reason: string) {
  if (!mayManageExaminers(actor.role))
    throw new ExaminerError(
      "Only the examination office, registrar or quality office can end an appointment.",
      403,
      "FORBIDDEN",
    );
  if (reason.trim().length < 5)
    throw new ExaminerError("Give a reason for ending the appointment.", 400, "REASON_REQUIRED");
  const a = await prisma.examinerAssignment.findUnique({ where: { id: assignmentId } });
  if (!a) throw new ExaminerError("Appointment not found.", 404, "NOT_FOUND");
  if (a.status === "revoked")
    throw new ExaminerError("This appointment has already ended.", 409, "ALREADY_REVOKED");
  const updated = await prisma.examinerAssignment.update({
    where: { id: assignmentId },
    data: { status: "revoked", revokedAt: new Date(), revokedReason: reason.trim() },
  });
  await audit(actor.id, "examiner.revoke", "ExaminerAssignment", assignmentId, {
    reason: reason.trim(),
  });
  await onExaminerRevoked(a, actor.id, reason.trim());
  await tell(
    a.examinerUserId,
    "Your examiner appointment has ended",
    await scopeLabel(a.programmeId, a.courseId),
  );
  return updated;
}

async function activeAssignments(userId: string) {
  const rows = await prisma.examinerAssignment.findMany({
    where: { examinerUserId: userId, status: "active" },
  });
  return rows;
}

async function courseOf(assessmentId: string): Promise<(Course & { courseTitle: string }) | null> {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      course: { select: { id: true, title: true, unit: { select: { programmeId: true } } } },
    },
  });
  if (!a?.course) return null;
  return { id: a.course.id, programmeId: a.course.unit.programmeId, courseTitle: a.course.title };
}

/** Throws 404 (not 403) unless an active appointment covers this assessment, so an examiner cannot probe what exists. */
export async function requireGrant(actor: Actor, assessmentId: string) {
  if (actor.role !== "EXTERNAL_EXAMINER")
    throw new ExaminerError("Only external examiners use this workspace.", 403, "FORBIDDEN");
  const course = await courseOf(assessmentId);
  const grants = await activeAssignments(actor.id);
  const grant = course
    ? findGrant(
        grants.map((g) => ({ ...toRow(g), ...g })),
        course,
        new Date(),
      )
    : null;
  if (!course || !grant) throw new ExaminerError("Assessment not found.", 404, "NOT_FOUND");
  // A35 EXT001 — the live-appointment gate: expiry, conflicts, current confidentiality terms, identity check. Logged either way.
  try {
    await requireExaminerAccess(actor.id, grant, course.id, "assessment", "open", { assessmentId });
  } catch (e) {
    throw new ExaminerError((e as Error).message, 403, "GATE");
  }
  return { course, grant };
}

/** EXT007 — assessments an examiner may moderate today, with where their review stands. */
export async function moderationQueue(actor: Actor) {
  if (actor.role !== "EXTERNAL_EXAMINER")
    throw new ExaminerError("Only external examiners use this workspace.", 403, "FORBIDDEN");
  const now = new Date();
  const grants = (await activeAssignments(actor.id)).filter(
    (g) => describe(toRow(g), now).state === "active",
  );
  if (!grants.length) return [];
  const rows = await prisma.assessment.findMany({
    where: {
      isDraft: false,
      OR: grants.map((g) =>
        g.courseId
          ? { courseId: g.courseId }
          : { course: { unit: { programmeId: g.programmeId ?? "none" } } },
      ),
    },
    orderBy: [{ scheduledAt: "desc" }, { title: "asc" }],
    take: 300,
    select: {
      id: true,
      title: true,
      type: true,
      totalMarks: true,
      scheduledAt: true,
      course: { select: { title: true, unit: { select: { code: true } } } },
      externalModerationReviews: {
        where: { examinerId: actor.id },
        orderBy: { reviewedAt: "desc" },
        take: 1,
        select: { id: true, outcome: true, reviewedAt: true },
      },
    },
  });
  return rows.map((a) => ({
    id: a.id,
    title: a.title,
    type: a.type,
    totalMarks: a.totalMarks,
    scheduledAt: a.scheduledAt,
    course: `${a.course.unit?.code ?? ""} ${a.course.title}`.trim(),
    myReview: a.externalModerationReviews[0] ?? null,
  }));
}

/** The paper and its marking guide. Nothing about students. Each opening is written to the audit log. */
export async function readPaper(actor: Actor, assessmentId: string) {
  const { grant } = await requireGrant(actor, assessmentId);
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      title: true,
      type: true,
      totalMarks: true,
      instructions: true,
      durationMinutes: true,
      scheduledAt: true,
      course: { select: { title: true } },
      questionLinks: {
        orderBy: { order: "asc" },
        select: {
          order: true,
          marks: true,
          question: {
            select: {
              type: true,
              prompt: true,
              options: true,
              correctAnswer: true,
              explanation: true,
              marks: true,
              difficulty: true,
              topic: true,
            },
          },
        },
      },
    },
  });
  if (!a) throw new ExaminerError("Assessment not found.", 404, "NOT_FOUND");
  await audit(actor.id, "examiner.paper.view", "Assessment", assessmentId, {
    assignmentId: grant.id,
  });
  const questions = a.questionLinks.map((l) => ({
    number: l.order + 1,
    type: l.question.type,
    prompt: l.question.prompt,
    options: l.question.options,
    markingGuide: l.question.correctAnswer,
    explanation: l.question.explanation,
    marks: l.marks ?? l.question.marks,
    difficulty: l.question.difficulty,
    topic: l.question.topic,
  }));
  const reviews = await prisma.externalModerationReview.findMany({
    where: { assessmentId, examinerId: actor.id },
    orderBy: { reviewedAt: "desc" },
  });
  return {
    assessment: {
      id: a.id,
      title: a.title,
      type: a.type,
      course: a.course.title,
      totalMarks: a.totalMarks,
      instructions: a.instructions,
      durationMinutes: a.durationMinutes,
      scheduledAt: a.scheduledAt,
    },
    questions,
    questionTotal: questions.reduce((s, q) => s + q.marks, 0),
    reviews,
  };
}

/** EXT011 — the examiner's written feedback; an outcome may be recorded at the same time. */
export async function submitFeedback(
  actor: Actor,
  input: { assessmentId: string; comments: string; outcome?: string },
) {
  const { grant } = await requireGrant(actor, input.assessmentId);
  const bad = feedbackProblem(input);
  if (bad) throw new ExaminerError(bad, 400, "BAD_FEEDBACK");
  const pending = await prisma.externalModerationReview.count({
    where: { assessmentId: input.assessmentId, examinerId: actor.id, outcome: "pending" },
  });
  if (pending > 0)
    throw new ExaminerError(
      "You already have a review in progress for this assessment. Record its outcome first.",
      409,
      "PENDING_EXISTS",
    );
  const review = await prisma.externalModerationReview.create({
    data: {
      assessmentId: input.assessmentId,
      examinerId: actor.id,
      comments: input.comments.trim(),
      outcome: input.outcome ?? "pending",
      examinerAssignmentId: grant.id,
      outcomeAt: input.outcome ? new Date() : null,
    },
  });
  await audit(actor.id, "examiner.feedback", "ExternalModerationReview", review.id, {
    assessmentId: input.assessmentId,
    outcome: review.outcome,
  });
  if (input.outcome)
    await announceOutcome(actor, review.id, input.assessmentId, input.outcome, grant.assignedById);
  return review;
}

export async function recordOutcome(
  actor: Actor,
  reviewId: string,
  input: { outcome: string; comments?: string },
) {
  const r = await prisma.externalModerationReview.findUnique({ where: { id: reviewId } });
  if (!r) throw new ExaminerError("Review not found.", 404, "NOT_FOUND");
  const { grant } = await requireGrant(actor, r.assessmentId);
  const bad =
    outcomeProblem(r, actor.id) ??
    feedbackProblem({ comments: input.comments?.trim() || r.comments, outcome: input.outcome });
  if (bad) throw new ExaminerError(bad, bad.startsWith("Only") ? 403 : 409, "NOT_ALLOWED");
  // The status in the filter means a double click records the outcome once.
  const res = await prisma.externalModerationReview.updateMany({
    where: { id: reviewId, outcome: "pending" },
    data: {
      outcome: input.outcome,
      outcomeAt: new Date(),
      ...(input.comments?.trim() ? { comments: `${r.comments}\n\n${input.comments.trim()}` } : {}),
    },
  });
  if (res.count === 0)
    throw new ExaminerError(
      "The outcome of this review is already recorded.",
      409,
      "ALREADY_RECORDED",
    );
  await audit(actor.id, "examiner.outcome", "ExternalModerationReview", reviewId, {
    outcome: input.outcome,
  });
  await announceOutcome(actor, reviewId, r.assessmentId, input.outcome, grant.assignedById);
  return prisma.externalModerationReview.findUnique({ where: { id: reviewId } });
}

async function announceOutcome(
  actor: Actor,
  reviewId: string,
  assessmentId: string,
  outcome: string,
  assignedById: string,
) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { title: true },
  });
  const office = await prisma.user.findMany({
    where: { role: "EXAMINATION_OFFICER", isActive: true },
    select: { id: true },
    take: 20,
  });
  const title =
    outcome === "approved"
      ? "External examiner approved a paper"
      : "External examiner asked for changes";
  for (const id of new Set([assignedById, ...office.map((o) => o.id)]))
    await tell(id, title, a?.title ?? "Assessment");
  void actor;
  void reviewId;
}

/** Who may read the moderation results of an assessment: the exam office and quality office, and the examiner's own reviews. */
export async function reviewsForAssessment(actor: Actor, assessmentId: string) {
  if (actor.role === "EXTERNAL_EXAMINER") {
    await requireGrant(actor, assessmentId);
    return prisma.externalModerationReview.findMany({
      where: { assessmentId, examinerId: actor.id },
      orderBy: { reviewedAt: "desc" },
    });
  }
  if (!mayReadModeration(actor.role))
    throw new ExaminerError("You cannot read moderation reviews.", 403, "FORBIDDEN");
  const rows = await prisma.externalModerationReview.findMany({
    where: { assessmentId },
    orderBy: { reviewedAt: "desc" },
  });
  const names = await displayNames(rows.map((r) => r.examinerId));
  return rows.map((r) => ({ ...r, examinerName: names.get(r.examinerId) ?? "Unknown" }));
}

export const confidentialityTerms = () => [...CONFIDENTIALITY_TERMS];
