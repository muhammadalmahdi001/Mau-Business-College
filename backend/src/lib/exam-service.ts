// A12 (EXM001-047) — the examination service. Routes in routes/exams.ts, exam-security.ts, exam-accommodations.ts and appeals.ts
// call these functions; every rule they apply lives in exam-rules.ts (pure, unit-tested).
import { forAssessment as appealEligibility } from "./appeal-eligibility-service.js"; // A40 APL008
import { gate as proctoringGate } from "./proctoring-consent-and-disclosure-service.js"; // A46 INT027
import { graceSecondsForSitting } from "./quiz-disconnection-service.js"; // A34 QUIZ057
import { creationBlock } from "./exam-creation-permission-service.js"; // A34 TRN012
import { requireAccess as requireSensitive } from "./sensitive-record-access-service.js"; // A34 TRN050
import { gate as changeGate, consume as consumeChange } from "./change-approval-core.js"; // A34 QA028
import { markAllocationDone } from "./exam-marking-allocation-service.js"; // A33 EXM026
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { announceGrades } from "./grade-publication-alert-service.js"; // A35 COM016
import { LIVE_WINDOW_HOURS, liveSessionRows } from "./exam-monitor-rules.js";
import { canTeachCourse, canViewCourseAsStaff, isEnrolledInCourse } from "./course-access.js";
import { gradingGate, assessmentGate } from "./grade-lock.js";
import { resolveQuizQuestions } from "./quiz-delivery.js";
import { attemptDeadline, isPastDeadline } from "./quiz-scoring.js";
import {
  aggregateAttempts,
  checkAvailability,
  hasAttemptTimer,
  scoreQuizV2,
  settleBlankManual,
  type EngineQuestion,
  type GradingMethod,
} from "./quiz-engine.js";
import { pickAmendableAttempt } from "./course-final-grade.js";
import { assessmentVisibleToStudent } from "./grade-visibility.js";
import { getPassMarkPercent, getDefaultMaxAttempts } from "./settings.js"; // A19: getDefaultMaxAttempts
import { finalizeCourseResults } from "./results-processing.js";
import { gradesVisibleAt } from "./assignment-access.js";
import {
  ACTIVITY_EVENT_TYPES,
  MAX_ACTIVITY_EVENTS_PER_SESSION,
  MAX_SECURITY_CHECKS_PER_SESSION,
  appealDecisionProblem,
  appealReviewerConflict,
  appealRecipientRoles,
  appealProblem,
  approvalReadiness,
  assessmentProblem,
  assessmentStats,
  attemptEndsAt,
  buildBoardCsv,
  cleanClientText,
  cleanDimension,
  editLockProblem,
  effectiveCloseAt,
  markProblem,
  markerSlotProblem,
  needsModeration,
  round2,
  sessionStatus,
  unresolvedModeration,
  isSummative,
  type AssessmentDraft,
  assignmentAppealProblem,
  assignmentVisibleSince,
} from "./exam-rules.js";
import { detectBrowserAnomalies, isUnusuallySmallScreen } from "./exam-security-checks.js";

export class ExamError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Sends an ExamError (or any error carrying status/message, such as CurriculumError) as JSON; rethrows anything else. */
export function sendServiceError(
  res: { status: (n: number) => { json: (b: unknown) => unknown } },
  err: unknown,
) {
  const e = err as {
    status?: number;
    message?: string;
    code?: string;
    extra?: Record<string, unknown>;
    coverage?: unknown;
  };
  if (err instanceof Error && typeof e.status === "number")
    return res
      .status(e.status)
      .json({
        message: e.message,
        code: e.code,
        ...(e.extra ?? {}),
        ...(e.coverage ? { coverage: e.coverage } : {}),
      });
  throw err;
}

type Actor = { id: string; role: string };
const EXAM_OFFICE = ["EXAMINATION_OFFICER", "SUPER_ADMIN"];
const audit = (
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
) =>
  prisma.auditLog
    .create({
      data: { userId, action, entityType, entityId, metadata: metadata as Prisma.InputJsonValue },
    })
    .catch(() => undefined);

/** Staff access to one assessment: `teach` = the course's trainers and the examination office; `view` adds read-only oversight roles. */
export async function staffAssessment(actor: Actor, assessmentId: string, mode: "teach" | "view") {
  const a = await prisma.assessment.findUnique({ where: { id: assessmentId } });
  if (!a) throw new ExamError("Assessment not found.", 404, "NOT_FOUND");
  const ok =
    EXAM_OFFICE.includes(actor.role) ||
    (await canTeachCourse(actor, a.courseId)) ||
    (mode === "view" && (await canViewCourseAsStaff(actor, a.courseId)));
  if (!ok) throw new ExamError("You don't have access to this assessment.", 403, "FORBIDDEN");
  return a;
}

async function staffSubmission(actor: Actor, submissionId: string, mode: "teach" | "view") {
  const s = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { assessment: true },
  });
  if (!s) throw new ExamError("Submission not found.", 404, "NOT_FOUND");
  if (!s.assessment)
    throw new ExamError("This submission isn't linked to an assessment.", 400, "NO_ASSESSMENT");
  await staffAssessment(actor, s.assessment.id, mode);
  return { s, a: s.assessment };
}

const parseDate = (v?: string | null) => (v ? new Date(v) : null);

// ================================================================================================= EXM001/003/007/008 configuration

export type AssessmentInput = {
  courseId: string;
  title: string;
  type: string;
  totalMarks: number;
  scheduledAt?: string | null;
  opensAt?: string | null;
  closesAt?: string | null;
  durationMinutes?: number | null;
  maxAttempts?: number;
  instructions?: string | null;
  passMarkPercent?: number | null;
  isDraft?: boolean;
};

export async function createAssessment(actor: Actor, input: AssessmentInput) {
  // A19 (ADM002): the institution's default attempts (System Settings → academic.rules) was saved but never read; the route hard-coded 1.
  const attempts = input.maxAttempts ?? (await getDefaultMaxAttempts());
  const draft: AssessmentDraft = {
    ...input,
    scheduledAt: parseDate(input.scheduledAt),
    opensAt: parseDate(input.opensAt),
    closesAt: parseDate(input.closesAt),
    maxAttempts: attempts,
  };
  const problem = assessmentProblem(draft, { now: new Date(), creating: true });
  if (problem) throw new ExamError(problem, 400, "INVALID_ASSESSMENT");
  {
    const blocked = await creationBlock(actor, { courseId: input.courseId, type: input.type });
    if (blocked) throw new ExamError(blocked, 403, "PERMISSION_REQUIRED");
  } // A34 TRN012
  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: { id: true },
  });
  if (!course) throw new ExamError("Course not found.", 404, "NOT_FOUND");
  if (!EXAM_OFFICE.includes(actor.role) && !(await canTeachCourse(actor, input.courseId)))
    throw new ExamError("You don't teach this course.", 403, "NOT_YOUR_COURSE");
  const a = await prisma.assessment.create({
    data: {
      courseId: input.courseId,
      title: input.title.trim(),
      type: input.type as never,
      totalMarks: input.totalMarks,
      durationMinutes: input.durationMinutes ?? null,
      maxAttempts: attempts,
      scheduledAt: draft.scheduledAt ?? undefined,
      opensAt: draft.opensAt ?? undefined,
      closesAt: draft.closesAt ?? undefined,
      instructions: input.instructions?.trim() || null,
      passMarkPercent: input.passMarkPercent ?? null,
      isDraft: input.isDraft ?? false,
      // FINAL_EXAM, CAT, PRACTICAL and ASSIGNMENT are summative and always human-moderated; this is not left to caller input.
      requiresHumanModeration: isSummative(input.type),
    },
  });
  await audit(actor.id, "exam.assessment.create", "Assessment", a.id, {
    type: a.type,
    courseId: a.courseId,
  });
  return a;
}

export async function updateAssessment(
  actor: Actor,
  id: string,
  patch: Partial<Omit<AssessmentInput, "courseId" | "type">> & { changeApprovalId?: string },
) {
  const a = await staffAssessment(actor, id, "teach");
  if (a.resultsApprovedAt)
    throw new ExamError(
      "These results are approved, so the assessment's settings are locked.",
      409,
      "RESULTS_APPROVED",
    );
  const p: AssessmentDraft = {
    title: patch.title,
    totalMarks: patch.totalMarks,
    durationMinutes: patch.durationMinutes,
    maxAttempts: patch.maxAttempts,
    instructions: patch.instructions,
    passMarkPercent: patch.passMarkPercent,
    scheduledAt: patch.scheduledAt === undefined ? undefined : parseDate(patch.scheduledAt),
    opensAt: patch.opensAt === undefined ? undefined : parseDate(patch.opensAt),
    closesAt: patch.closesAt === undefined ? undefined : parseDate(patch.closesAt),
  };
  const submissionCount = await prisma.submission.count({ where: { assessmentId: id } });
  const lock = editLockProblem(p, a, submissionCount);
  if (lock) throw new ExamError(lock, 409, "LOCKED");
  const merged: AssessmentDraft = {
    type: a.type,
    title: p.title ?? a.title,
    totalMarks: p.totalMarks ?? a.totalMarks,
    durationMinutes: p.durationMinutes === undefined ? a.durationMinutes : p.durationMinutes,
    maxAttempts: p.maxAttempts ?? a.maxAttempts,
    scheduledAt: p.scheduledAt === undefined ? a.scheduledAt : p.scheduledAt,
    opensAt: p.opensAt === undefined ? a.opensAt : p.opensAt,
    closesAt: p.closesAt === undefined ? a.closesAt : p.closesAt,
    instructions: p.instructions,
    passMarkPercent: p.passMarkPercent,
  };
  const problem = assessmentProblem(merged, { now: new Date(), creating: false });
  if (problem) throw new ExamError(problem, 400, "INVALID_ASSESSMENT");
  const data: Prisma.AssessmentUpdateInput = {
    ...(p.title !== undefined ? { title: p.title.trim() } : {}),
    ...(p.totalMarks !== undefined ? { totalMarks: p.totalMarks } : {}),
    ...(p.durationMinutes !== undefined ? { durationMinutes: p.durationMinutes } : {}),
    ...(p.maxAttempts !== undefined ? { maxAttempts: p.maxAttempts } : {}),
    ...(p.instructions !== undefined ? { instructions: p.instructions?.trim() || null } : {}),
    ...(p.passMarkPercent !== undefined ? { passMarkPercent: p.passMarkPercent } : {}),
    ...(p.scheduledAt !== undefined ? { scheduledAt: p.scheduledAt } : {}),
    ...(p.opensAt !== undefined ? { opensAt: p.opensAt } : {}),
    ...(p.closesAt !== undefined ? { closesAt: p.closesAt } : {}),
  };
  // A34 QA028 — a published assessment can change only with an approved change request when the institution requires one
  const approvalToUse = a.isDraft
    ? null
    : await changeGate(
        "assessment",
        id,
        a as unknown as Record<string, unknown>,
        Object.fromEntries(
          Object.entries({
            title: p.title?.trim(),
            totalMarks: p.totalMarks,
            durationMinutes: p.durationMinutes,
            maxAttempts: p.maxAttempts,
            instructions: p.instructions,
            passMarkPercent: p.passMarkPercent,
            scheduledAt: p.scheduledAt,
            opensAt: p.opensAt,
            closesAt: p.closesAt,
          }).filter(([, v]) => v !== undefined),
        ),
        patch.changeApprovalId,
      );
  const updated = await prisma.assessment.update({ where: { id }, data });
  await consumeChange(approvalToUse, actor);
  await audit(actor.id, "exam.assessment.update", "Assessment", id, {
    fields: Object.keys(data),
    submissions: submissionCount,
  });
  return updated;
}

// ================================================================================================= EXM009/010/014/015/017 sitting

type Meta = { ip?: string; userAgent?: string };

export async function accommodationExtraMinutes(
  assessmentId: string,
  studentUserId: string,
): Promise<number> {
  const acc = await prisma.examAccommodation.findUnique({
    where: { assessmentId_studentUserId: { assessmentId, studentUserId } },
  });
  const grace = await graceSecondsForSitting(assessmentId, studentUserId).catch(() => 0); // A34 QUIZ057: time owed after network drops
  return (acc && acc.status === "approved" ? acc.extraTimeMinutes : 0) + grace / 60;
}

/** Everything a student's right to sit one assessment depends on, read once (EXM009). */
export async function loadSitFacts(user: Actor, assessmentId: string) {
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    include: { course: { include: { unit: true } } },
  });
  if (!assessment || assessment.isDraft)
    throw new ExamError("Assessment not found.", 404, "NOT_FOUND");
  if (user.role !== "STUDENT")
    throw new ExamError(
      "Only students can sit an assessment. Trainers can use Preview in the quiz builder.",
      403,
      "STUDENT_ONLY",
    );
  if (!(await isEnrolledInCourse(user.id, assessment.courseId)))
    throw new ExamError("You are not enrolled in this course.", 403, "NOT_ENROLLED");
  const [student, extRow, extraMinutes, attemptsUsed] = await Promise.all([
    prisma.student.findUnique({ where: { userId: user.id }, select: { intake: true } }),
    prisma.quizExtension.findUnique({
      where: { assessmentId_studentUserId: { assessmentId, studentUserId: user.id } },
    }),
    accommodationExtraMinutes(assessmentId, user.id),
    prisma.submission.count({ where: { assessmentId, studentUserId: user.id } }),
  ]);
  const ext = extRow && !extRow.revokedAt ? extRow : null;
  const closeAt = effectiveCloseAt(assessment, extraMinutes, ext?.extendedCloseAt);
  const avail = checkAvailability(assessment, {
    now: new Date(),
    studentIntake: student?.intake,
    attemptsUsed: 0,
    extraAttempts: ext?.extraAttempts ?? 0,
    extendedCloseAt: closeAt,
  });
  const allowedAttempts = assessment.maxAttempts + (ext?.extraAttempts ?? 0);
  return { assessment, ext, extraMinutes, attemptsUsed, avail, allowedAttempts, closeAt };
}
type SitFacts = Awaited<ReturnType<typeof loadSitFacts>>;

const sessionKey = (assessmentId: string, studentUserId: string) => ({
  assessmentId_studentUserId: { assessmentId, studentUserId },
});
export const attemptAudit = (
  userId: string,
  action: "quiz.attempt.start" | "quiz.attempt.submit" | "quiz.attempt.timeout",
  assessmentId: string,
  metadata: Record<string, unknown> = {},
) => audit(userId, action, "Assessment", assessmentId, metadata);

/** EXM017: a timed attempt that ran out without being submitted still uses up an attempt; autosaved answers are marked. */
export async function recordTimedOutAttempt(
  assessmentId: string,
  userId: string,
): Promise<{ marked: boolean }> {
  const [session, draft] = await Promise.all([
    prisma.examSession.findUnique({ where: sessionKey(assessmentId, userId) }),
    prisma.quizAttemptDraft.findUnique({ where: sessionKey(assessmentId, userId) }),
  ]);
  const saved =
    draft &&
    session &&
    draft.updatedAt >= session.startedAt &&
    draft.answers &&
    typeof draft.answers === "object" &&
    !Array.isArray(draft.answers)
      ? Object.entries(draft.answers as Record<string, unknown>)
          .map(([questionId, v]) => ({ questionId, answerGiven: String(v) }))
          .filter(
            (r) => r.answerGiven.trim() !== "" && r.answerGiven !== "[]" && r.answerGiven !== "{}",
          )
      : [];
  void attemptAudit(userId, "quiz.attempt.timeout", assessmentId, {
    autosavedAnswers: saved.length,
    startedAt: session?.startedAt ?? null,
  });
  const endSession = prisma.examSession.update({
    where: sessionKey(assessmentId, userId),
    data: { endedAt: new Date() },
  });
  const dropDraft = prisma.quizAttemptDraft.deleteMany({
    where: { assessmentId, studentUserId: userId },
  });
  if (saved.length === 0) {
    await prisma.$transaction([
      prisma.submission.create({
        data: { assessmentId, studentUserId: userId, score: 0, gradedAt: new Date() },
      }),
      endSession,
      dropDraft,
    ]);
    return { marked: false };
  }
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    include: { course: { select: { unitId: true } } },
  });
  if (!assessment) return { marked: false };
  const quiz = await resolveQuizQuestions(assessment, assessment.course.unitId, { seed: userId });
  const known = new Set(quiz.questions.map((q) => q.id));
  const responses = saved.filter((r) => known.has(r.questionId));
  const engineQs: EngineQuestion[] = quiz.questions.map((q) => ({
    id: q.id,
    type: q.type,
    marks: q.marks,
    correctAnswer: q.correctAnswer,
    options: q.options,
    config: q.config,
    topic: q.topic,
    difficulty: q.difficulty,
  }));
  const result = scoreQuizV2(engineQs, responses, assessment.totalMarks);
  const outcomeById = new Map(result.perQuestion.map((o) => [o.questionId, o]));
  const settled = settleBlankManual(result, engineQs, new Set(responses.map((r) => r.questionId)));
  const finalScore = result.score ?? settled.score;
  await prisma.$transaction(async (tx) => {
    const created = await tx.submission.create({
      data: {
        assessmentId,
        studentUserId: userId,
        ...(finalScore !== null ? { score: finalScore, gradedAt: new Date() } : {}),
      },
    });
    if (responses.length > 0) {
      await tx.questionResponse.createMany({
        data: responses.map((r) => ({
          submissionId: created.id,
          questionId: r.questionId,
          answerGiven: r.answerGiven,
          isCorrect: outcomeById.get(r.questionId)?.isCorrect ?? null,
          marksAwarded: outcomeById.get(r.questionId)?.marksAwarded ?? null,
        })),
      });
    }
    await tx.examSession.update({
      where: sessionKey(assessmentId, userId),
      data: { endedAt: new Date() },
    });
    await tx.quizAttemptDraft.deleteMany({ where: { assessmentId, studentUserId: userId } });
  });
  return { marked: true };
}

/**
 * EXM010/EXM017: open the student's attempt, or resume the one in progress. Used by both GET /assessments/:id/take and POST /sessions/start,
 * so the two can no longer disagree. An open attempt is never restarted: calling this again returns the same session and the same
 * clock (POST /sessions/start used to reset startedAt, handing the student a fresh time limit on demand).
 */
export async function openAttempt(user: Actor, assessmentId: string, meta: Meta) {
  const f = await loadSitFacts(user, assessmentId);
  const { assessment, ext, extraMinutes, allowedAttempts } = f;
  if (!f.avail.open)
    throw new ExamError(
      f.avail.message,
      f.avail.code === "group" ? 403 : 409,
      f.avail.code.toUpperCase(),
    );
  await proctoringGate(user.id, assessment.id); // A46 INT027: no proctoring notice accepted (or alternative approved) means no attempt
  const key = sessionKey(assessment.id, user.id);

  const open = await prisma.examSession.findUnique({ where: key });
  if (
    open &&
    !open.endedAt &&
    assessment.durationMinutes &&
    isPastDeadline(attemptEndsAt(assessment, open.startedAt, extraMinutes, ext?.extendedCloseAt))
  ) {
    const used = await prisma.submission.count({
      where: { assessmentId: assessment.id, studentUserId: user.id },
    });
    if (used < allowedAttempts) await recordTimedOutAttempt(assessment.id, user.id);
  }
  const priorAttempts = await prisma.submission.count({
    where: { assessmentId: assessment.id, studentUserId: user.id },
  });
  if (priorAttempts >= allowedAttempts)
    throw new ExamError("Maximum attempts already used.", 409, "NO_ATTEMPTS");

  const stillOpen = await prisma.examSession.findUnique({ where: key });
  if (assessment.retakeCooldownMins > 0 && priorAttempts > 0 && (!stillOpen || stillOpen.endedAt)) {
    const last = await prisma.submission.findFirst({
      where: { assessmentId: assessment.id, studentUserId: user.id },
      orderBy: { submittedAt: "desc" },
      select: { submittedAt: true },
    });
    if (last) {
      const nextAt = new Date(last.submittedAt.getTime() + assessment.retakeCooldownMins * 60_000);
      if (nextAt > new Date())
        throw new ExamError(
          `You can retake this quiz after ${nextAt.toISOString()}.`,
          409,
          "COOLDOWN",
          { retryAt: nextAt.toISOString() },
        );
    }
  }

  const current = await prisma.examSession.findUnique({ where: key });
  const resumed = !!current && !current.endedAt;
  const session = resumed
    ? current!
    : await prisma.examSession.upsert({
        where: key,
        update: { startedAt: new Date(), endedAt: null },
        create: {
          assessmentId: assessment.id,
          studentUserId: user.id,
          ipAddress: meta.ip,
          userAgent: meta.userAgent?.slice(0, 500),
        },
      });
  if (!resumed)
    void attemptAudit(user.id, "quiz.attempt.start", assessment.id, {
      sessionId: session.id,
      attemptNumber: priorAttempts + 1,
      ip: meta.ip ?? null,
    });
  const deadline = attemptEndsAt(assessment, session.startedAt, extraMinutes, ext?.extendedCloseAt);
  return { session, resumed, deadline, facts: f, attemptNumber: priorAttempts + 1 };
}

/** EXM017: a student can close a session only once the attempt it belongs to has been submitted (closing it early let them restart the clock). */
export async function closeSession(user: Actor, assessmentId: string) {
  const session = await prisma.examSession.findUnique({ where: sessionKey(assessmentId, user.id) });
  if (!session) throw new ExamError("You have no session for this assessment.", 404, "NOT_FOUND");
  if (session.endedAt) return session;
  const submitted = await prisma.submission.count({
    where: { assessmentId, studentUserId: user.id, submittedAt: { gte: session.startedAt } },
  });
  if (submitted === 0)
    throw new ExamError(
      "Submit your answers to finish the attempt; a session can't be closed without one.",
      409,
      "NOT_SUBMITTED",
    );
  return prisma.examSession.update({
    where: sessionKey(assessmentId, user.id),
    data: { endedAt: new Date() },
  });
}

/** EXM014: autosave only while the attempt is open and inside its deadline (answers saved after time-out used to be marked). */
export async function assertCanAutosave(user: Actor, assessmentId: string) {
  const f = await loadSitFacts(user, assessmentId);
  const session = await prisma.examSession.findUnique({ where: sessionKey(assessmentId, user.id) });
  if (!session || session.endedAt)
    throw new ExamError("No open attempt to save.", 409, "NO_SESSION");
  const ends = attemptEndsAt(
    f.assessment,
    session.startedAt,
    f.extraMinutes,
    f.ext?.extendedCloseAt,
  );
  if (isPastDeadline(ends))
    throw new ExamError(
      "Time is up for this attempt; your earlier saved answers will be submitted.",
      409,
      "TIME_UP",
    );
  return session;
}

const MEDIA_OK = (u: string) => /^https:\/\//i.test(u) || u.startsWith("/api/media/");

/** EXM015: a written or file submission to a PRACTICAL/ASSIGNMENT-type assessment. */
export async function submitWrittenAttempt(
  user: Actor,
  input: { assessmentId: string; textAnswer?: string; fileUrl?: string; aiAssisted?: boolean },
) {
  const f = await loadSitFacts(user, input.assessmentId);
  if (!f.avail.open)
    throw new ExamError(
      f.avail.code === "closed"
        ? "The submission window for this assessment has closed."
        : f.avail.message,
      f.avail.code === "group" ? 403 : 409,
      f.avail.code.toUpperCase(),
    );
  if (f.assessment.builderType === "QUIZ" || f.assessment.builderType === "EXAMINATION")
    throw new ExamError(
      "This assessment is answered question by question; open it in the Assessment Centre.",
      409,
      "USE_ANSWERS",
    );
  const text = input.textAnswer?.trim();
  if (!text && !input.fileUrl) throw new ExamError("Provide an answer or a file.", 400, "EMPTY");
  if (text && text.length > 50_000)
    throw new ExamError(
      "The written answer is too long (50 000 characters at most).",
      400,
      "TOO_LONG",
    );
  if (input.fileUrl && !MEDIA_OK(input.fileUrl))
    throw new ExamError("The file must be an https link or an uploaded file.", 400, "BAD_FILE");
  const used = await prisma.submission.count({
    where: { assessmentId: f.assessment.id, studentUserId: user.id },
  });
  if (used >= f.allowedAttempts)
    throw new ExamError(
      `Maximum attempts (${f.allowedAttempts}) already used.`,
      409,
      "NO_ATTEMPTS",
    );
  const sub = await prisma.submission.create({
    data: {
      assessmentId: f.assessment.id,
      studentUserId: user.id,
      textAnswer: text || undefined,
      fileUrl: input.fileUrl,
      aiAssisted: input.aiAssisted ?? false,
    },
  });
  await attemptAudit(user.id, "quiz.attempt.submit", f.assessment.id, {
    submissionId: sub.id,
    written: true,
  });
  return sub;
}

/** The facts the answers route needs before scoring: availability (with accommodation time), attempts, and an open, in-time session. */
export async function prepareAnswerSubmission(user: Actor, assessmentId: string) {
  const f = await loadSitFacts(user, assessmentId);
  const { assessment, ext, extraMinutes } = f;
  const priorAttempts = await prisma.submission.count({
    where: { assessmentId: assessment.id, studentUserId: user.id },
  });
  if (priorAttempts >= f.allowedAttempts)
    throw new ExamError(
      `Maximum attempts (${f.allowedAttempts}) already used.`,
      409,
      "NO_ATTEMPTS",
    );
  if (!f.avail.open)
    throw new ExamError(
      f.avail.code === "closed"
        ? "The submission window for this assessment has closed."
        : f.avail.message,
      f.avail.code === "group" ? 403 : 409,
      f.avail.code.toUpperCase(),
    );
  const session = await prisma.examSession.findUnique({
    where: sessionKey(assessment.id, user.id),
  });
  // every attempt starts from an open session (EXM010); before, a fixed-sitting exam could be submitted with no session at all
  if (!session || session.endedAt)
    throw new ExamError("Open the assessment first, then submit your answers.", 409, "NO_SESSION");
  if (
    hasAttemptTimer(assessment) &&
    isPastDeadline(attemptDeadline(session.startedAt, assessment.durationMinutes, extraMinutes))
  ) {
    const lapsed = await recordTimedOutAttempt(assessment.id, user.id);
    throw new ExamError(
      lapsed.marked
        ? "The time limit passed, so your saved answers were submitted and marked automatically."
        : "The time limit for this attempt has passed, so it was recorded as unanswered.",
      409,
      "TIME_UP",
    );
  }
  return { f, session, priorAttempts };
}

// ================================================================================================= EXM028/029 marking & moderation

export async function recordMark(
  actor: Actor,
  submissionId: string,
  input: { score: number; feedback?: string; markerNumber: 1 | 2 },
) {
  const { s, a } = await staffSubmission(actor, submissionId, "teach");
  const gate = await gradingGate(actor, submissionId);
  if (!gate.ok) throw new ExamError(gate.message, gate.status, gate.code);
  const bad = markProblem(input.score, a.totalMarks);
  if (bad) throw new ExamError(bad, 400, "BAD_MARK");
  const existing = await prisma.submissionMark.findMany({
    where: { submissionId },
    select: { markerNumber: true, markerId: true },
  });
  const slot = markerSlotProblem(existing, input.markerNumber, actor.id, actor.role);
  if (slot) throw new ExamError(slot, 409, "MARKER_RULE");
  const mark = await prisma.submissionMark.upsert({
    where: { submissionId_markerNumber: { submissionId, markerNumber: input.markerNumber } },
    update: { score: round2(input.score), feedback: input.feedback, markerId: actor.id },
    create: {
      submissionId,
      markerId: actor.id,
      markerNumber: input.markerNumber,
      score: round2(input.score),
      feedback: input.feedback,
    },
  });
  await audit(actor.id, "exam.mark.record", "Submission", s.id, {
    markerNumber: input.markerNumber,
    score: mark.score,
  });
  return mark;
}

/** Blind marking: a marker sees the other marker's mark only once they have recorded their own; the examination office sees both. */
export async function listMarks(actor: Actor, submissionId: string) {
  await staffSubmission(actor, submissionId, "view");
  const marks = await prisma.submissionMark.findMany({
    where: { submissionId },
    orderBy: { markerNumber: "asc" },
  });
  if (
    EXAM_OFFICE.includes(actor.role) ||
    marks.some((m) => m.markerId === actor.id) ||
    !["TRAINER"].includes(actor.role)
  )
    return marks;
  return marks.filter((m) => m.markerId === actor.id);
}

async function assessmentMarkedRows(assessmentId: string) {
  return prisma.submission.findMany({
    where: { assessmentId },
    select: {
      id: true,
      studentUserId: true,
      score: true,
      gradedById: true,
      marks: { select: { markerNumber: true, score: true, markerId: true } },
    },
  });
}

export async function flaggedForModeration(actor: Actor, assessmentId: string) {
  const a = await staffAssessment(actor, assessmentId, "view");
  const rows = await assessmentMarkedRows(assessmentId);
  const open = new Set(unresolvedModeration(rows, a.totalMarks));
  const flagged = rows
    .filter((r) => open.has(r.id))
    .map((r) => {
      const m1 = r.marks.find((m) => m.markerNumber === 1)!;
      const m2 = r.marks.find((m) => m.markerNumber === 2)!;
      return {
        submissionId: r.id,
        studentUserId: r.studentUserId,
        marker1Score: m1.score,
        marker2Score: m2.score,
        divergence: round2(Math.abs(m1.score - m2.score)),
      };
    });
  return { threshold: round2(a.totalMarks * 0.15), flagged };
}

export async function resolveModeration(
  actor: Actor,
  submissionId: string,
  input: { finalScore: number; feedback?: string },
) {
  const { a } = await staffSubmission(actor, submissionId, "teach");
  if (!EXAM_OFFICE.includes(actor.role))
    throw new ExamError("Only the examination office can moderate.", 403, "FORBIDDEN");
  const gate = await gradingGate(actor, submissionId);
  if (!gate.ok) throw new ExamError(gate.message, gate.status, gate.code);
  const bad = markProblem(input.finalScore, a.totalMarks);
  if (bad) throw new ExamError(bad, 400, "BAD_MARK");
  const marks = await prisma.submissionMark.findMany({ where: { submissionId } });
  const m1 = marks.find((m) => m.markerNumber === 1);
  const m2 = marks.find((m) => m.markerNumber === 2);
  if (!m1 || !m2)
    throw new ExamError(
      "This submission does not have two independent marks to moderate.",
      409,
      "NEEDS_TWO_MARKS",
    );
  if (actor.role !== "SUPER_ADMIN" && (m1.markerId === actor.id || m2.markerId === actor.id))
    throw new ExamError("A moderator cannot be one of the two markers.", 403, "NOT_INDEPENDENT");
  await markAllocationDone(submissionId, actor.id); // A33 EXM026
  const updated = await prisma.submission.update({
    where: { id: submissionId },
    data: {
      score: round2(input.finalScore),
      feedback: input.feedback,
      gradedById: actor.id,
      gradedAt: new Date(),
    },
  });
  await audit(actor.id, "SUBMISSION_MODERATED", "Submission", submissionId, {
    marker1Score: m1.score,
    marker2Score: m2.score,
    finalScore: updated.score,
    flagged: needsModeration(m1.score, m2.score, a.totalMarks),
  });
  return updated;
}

// ================================================================================================= EXM030/031/033/047 approval, publication, correction

export async function readinessFor(assessmentId: string) {
  const a = await prisma.assessment.findUnique({ where: { id: assessmentId } });
  if (!a) throw new ExamError("Assessment not found.", 404, "NOT_FOUND");
  const rows = await assessmentMarkedRows(assessmentId);
  const [pendingAmendmentCount, openIncidentCount, integrityFlaggedUnreviewedCount] =
    await Promise.all([
      prisma.resultsAmendmentRequest.count({
        where: { status: "pending", submission: { assessmentId } },
      }),
      prisma.examIncident.count({ where: { assessmentId, status: { not: "resolved" } } }),
      prisma.submission.count({ where: { assessmentId, integrityFlag: true } }),
    ]);
  return {
    assessment: a,
    ...approvalReadiness({
      submissionCount: rows.length,
      ungradedCount: rows.filter((r) => r.score === null).length,
      unresolvedModerationCount: unresolvedModeration(rows, a.totalMarks).length,
      pendingAmendmentCount,
      openIncidentCount,
      integrityFlaggedUnreviewedCount,
    }),
  };
}

export async function submitForApproval(actor: Actor, assessmentId: string) {
  await staffAssessment(actor, assessmentId, "teach");
  if (!["TRAINER", "SUPER_ADMIN"].includes(actor.role))
    throw new ExamError(
      "Only the course's trainer submits results for approval.",
      403,
      "FORBIDDEN",
    );
  const r = await readinessFor(assessmentId);
  if (r.assessment.resultsApprovedAt)
    throw new ExamError("These results are already approved.", 409, "ALREADY_APPROVED");
  if (r.assessment.resultsSubmittedForApprovalAt)
    throw new ExamError(
      "These results are already with the examination office.",
      409,
      "ALREADY_SUBMITTED",
    );
  if (!r.ready)
    throw new ExamError(r.blockers[0], 400, "NOT_READY", {
      blockers: r.blockers,
      warnings: r.warnings,
    });
  const updated = await prisma.assessment.update({
    where: { id: assessmentId },
    data: { resultsSubmittedForApprovalAt: new Date(), resultsSubmittedById: actor.id },
  });
  await audit(actor.id, "exam.results.submit", "Assessment", assessmentId, {
    warnings: r.warnings,
  });
  return { assessment: updated, warnings: r.warnings };
}

export async function decideResults(
  actor: Actor,
  assessmentId: string,
  decision: "approved" | "rejected",
  note?: string,
) {
  const r = await readinessFor(assessmentId);
  const a = r.assessment;
  if (!a.resultsSubmittedForApprovalAt)
    throw new ExamError(
      "This assessment hasn't been submitted for approval.",
      400,
      "NOT_SUBMITTED",
    );
  if (a.resultsApprovedAt)
    throw new ExamError("These results are already approved.", 409, "ALREADY_APPROVED");
  if (a.resultsSubmittedById === actor.id)
    throw new ExamError(
      "The trainer who submitted results cannot also approve them.",
      403,
      "SELF_APPROVAL",
    );
  const chain = await prisma.resultsApprovalChain.findUnique({ where: { assessmentId } });
  if (chain)
    throw new ExamError(
      "This assessment is in the multi-stage results approval chain — use that queue instead.",
      409,
      "IN_CHAIN",
    );
  if (decision === "approved" && !r.ready)
    throw new ExamError(r.blockers[0], 409, "NOT_READY", { blockers: r.blockers });
  if (decision === "rejected" && (!note || note.trim().length < 3))
    throw new ExamError("Say what the trainer needs to correct.", 400, "NOTE_REQUIRED");
  const updated = await prisma.assessment.update({
    where: { id: assessmentId },
    data:
      decision === "approved"
        ? {
            resultsApprovedAt: new Date(),
            resultsApprovedById: actor.id,
            resultsApprovalNote: note,
          }
        : {
            resultsSubmittedForApprovalAt: null,
            resultsSubmittedById: null,
            resultsApprovedAt: null,
            resultsApprovedById: null,
            resultsApprovalNote: note?.trim(),
          },
  });
  await audit(
    actor.id,
    decision === "approved" ? "RESULTS_APPROVED" : "RESULTS_APPROVAL_REJECTED",
    "Assessment",
    assessmentId,
    { note: note ?? null },
  );
  // EXM047: approved marks reach the student's academic record (final grade on the enrolment) as soon as every assessment of the course is approved.
  let resultsProcessing: Awaited<ReturnType<typeof finalizeCourseResults>> | null = null;
  if (decision === "approved") {
    try {
      resultsProcessing = await finalizeCourseResults(a.courseId);
    } catch (err) {
      console.error("finalizeCourseResults failed after approval:", err);
    }
  }
  return { assessment: updated, resultsProcessing, warnings: r.warnings };
}

export async function publishResults(actor: Actor, assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    include: { course: { select: { title: true } } },
  });
  if (!a) throw new ExamError("Assessment not found.", 404, "NOT_FOUND");
  if (!a.resultsSubmittedForApprovalAt)
    throw new ExamError("Results haven't been submitted for approval yet.", 400, "NOT_SUBMITTED");
  if (!a.resultsApprovedAt)
    throw new ExamError(
      "Results are awaiting examination-office approval — approve them before publishing.",
      400,
      "NOT_APPROVED",
    );
  if (a.resultsPublished)
    throw new ExamError("These results are already published.", 409, "ALREADY_PUBLISHED");
  const updated = await prisma.assessment.update({
    where: { id: assessmentId },
    data: { resultsPublished: true, resultsPublishedAt: new Date() },
  });
  await audit(actor.id, "RESULTS_PUBLISHED", "Assessment", assessmentId);
  // GRD043 — each candidate is told their results are out (in-app; never blocks publication).
  // A13: only when they can actually see them. A quiz set to hide scores, show them after it closes or release them later
  // (assessmentVisibleToStudent) used to send "your results are now available" and then show nothing.
  let notified = 0;
  let note: string | undefined;
  try {
    const students = await prisma.submission.findMany({
      where: { assessmentId },
      distinct: ["studentUserId"],
      select: { studentUserId: true },
    });
    if (students.length && !assessmentVisibleToStudent(updated, new Date()))
      note =
        "The results are published, but this assessment's own visibility setting still hides scores from students, so nobody was notified yet.";
    else if (students.length) {
      await announceGrades(
        assessmentId,
        a.title,
        students.map((s) => s.studentUserId),
      ); // A35 COM016: through the delivery pipeline (in-app + email, language, once)
      notified = students.length;
    }
  } catch (err) {
    console.error("Publish notice failed:", err);
  }
  return { assessment: updated, notified, note };
}

/** EXM033: the direct correction route is for a recorded clerical error only, still capped, locked-aware, audited and carried into the final grade. */
export async function amendDirect(
  actor: Actor,
  submissionId: string,
  input: { newScore: number; reason: string },
) {
  const { s, a } = await staffSubmission(actor, submissionId, "teach");
  if (s.score === null)
    throw new ExamError(
      "This submission hasn't been graded yet — use the grade endpoint first.",
      400,
      "UNGRADED",
    );
  const bad = markProblem(input.newScore, a.totalMarks);
  if (bad) throw new ExamError(bad, 400, "BAD_MARK");
  if (a.resultsApprovedAt)
    throw new ExamError(
      "These results are approved. Raise a results amendment request; a second person must approve any change.",
      409,
      "RESULTS_APPROVED",
    );
  const updated = await prisma.submission.update({
    where: { id: submissionId },
    data: { score: round2(input.newScore) },
  });
  await audit(actor.id, "RESULT_AMENDED", "Submission", submissionId, {
    previousScore: s.score,
    newScore: updated.score,
    reason: input.reason,
  });
  return updated;
}

// ================================================================================================= EXM039/046 statistics & exports

export async function assessmentStatistics(actor: Actor, assessmentId: string) {
  const a = await staffAssessment(actor, assessmentId, "view");
  const pass = a.passMarkPercent ?? (await getPassMarkPercent());
  const rows = await prisma.submission.findMany({
    where: { assessmentId },
    select: { studentUserId: true, score: true, submittedAt: true },
  });
  // A13 (GRD032): several attempts become one mark by the assessment's own grading method (highest, average, latest, first) —
  // the same rule the gradebook uses. The statistics used to take the best attempt whatever the method, so they disagreed with it.
  const attempts = new Map<string, { score: number | null; submittedAt: Date }[]>();
  for (const r of rows)
    attempts.set(r.studentUserId, [
      ...(attempts.get(r.studentUserId) ?? []),
      { score: r.score, submittedAt: r.submittedAt },
    ]);
  const official = [...attempts.entries()].map(([studentUserId, att]) => ({
    studentUserId,
    score: aggregateAttempts(att, a.gradingMethod as GradingMethod),
  }));
  const stats = assessmentStats(official, a.totalMarks, pass);
  return {
    assessmentId,
    title: a.title,
    totalMarks: a.totalMarks,
    gradingMethod: a.gradingMethod,
    attemptCount: rows.length,
    ...stats,
    mean: stats.mean,
    passRate: stats.passRatePercent,
  };
}

export async function boardExport(actor: Actor, assessmentId: string) {
  const a = await staffAssessment(actor, assessmentId, "view");
  const pass = a.passMarkPercent ?? (await getPassMarkPercent());
  const subs = await prisma.submission.findMany({
    where: { assessmentId },
    orderBy: { submittedAt: "asc" },
  });
  const ids = [...new Set(subs.map((s) => s.studentUserId))];
  const students = await prisma.student.findMany({
    where: { userId: { in: ids } },
    select: { userId: true, studentNumber: true, fullName: true },
  });
  const by = new Map(students.map((s) => [s.userId, s]));
  const amended = new Set(
    (
      await prisma.auditLog.findMany({
        where: {
          entityType: "Submission",
          entityId: { in: subs.map((s) => s.id) },
          action: { in: ["RESULT_AMENDED", "RESULTS_AMENDMENT_APPROVED"] },
        },
        select: { entityId: true },
      })
    ).map((x) => x.entityId),
  );
  const moderated = new Set(
    (
      await prisma.auditLog.findMany({
        where: {
          entityType: "Submission",
          entityId: { in: subs.map((s) => s.id) },
          action: "SUBMISSION_MODERATED",
        },
        select: { entityId: true },
      })
    ).map((x) => x.entityId),
  );
  // one row per candidate: the attempt that decides the official mark under the assessment's grading method (A13 — it was always the best one)
  const bestBy = new Map<string, (typeof subs)[number]>();
  for (const uid of ids) {
    const mine = subs.filter((x) => x.studentUserId === uid);
    const rep = pickAmendableAttempt(mine, a.gradingMethod);
    if (rep)
      bestBy.set(uid, { ...rep, score: aggregateAttempts(mine, a.gradingMethod as GradingMethod) });
  }
  const csv = buildBoardCsv(
    [...bestBy.values()].map((s) => ({
      studentNumber: by.get(s.studentUserId)?.studentNumber ?? null,
      studentName: by.get(s.studentUserId)?.fullName ?? "Unknown student",
      score: s.score,
      totalMarks: a.totalMarks,
      moderated: moderated.has(s.id),
      amended: amended.has(s.id),
      integrityFlag: s.integrityFlag,
    })),
    pass,
  );
  await audit(actor.id, "exam.results.export", "Assessment", assessmentId, { rows: bestBy.size });
  return {
    csv,
    filename: `${a.title.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 60) || "assessment"}-board-results.csv`,
  };
}

/** The staff submissions list for the gradebook, with candidate names. */
export async function listSubmissions(actor: Actor, assessmentId: string) {
  const a = await staffAssessment(actor, assessmentId, "view");
  const submissions = await prisma.submission.findMany({
    where: { assessmentId },
    orderBy: { submittedAt: "desc" },
  });
  const students = await prisma.student.findMany({
    where: { userId: { in: submissions.map((s) => s.studentUserId) } },
    select: { userId: true, fullName: true },
  });
  const names = new Map(students.map((s) => [s.userId, s.fullName]));
  return submissions.map((s) => ({
    ...s,
    studentName: names.get(s.studentUserId) ?? "Unknown student",
    outOf: a.totalMarks,
  })); // A13: the screen needs the total to limit marks to it
}

// ================================================================================================= EXM044/024 invigilation

export async function monitorSessions(actor: Actor, assessmentId: string) {
  const a = await staffAssessment(actor, assessmentId, "view");
  const now = new Date();
  const sessions = await prisma.examSession.findMany({
    where: { assessmentId },
    orderBy: { startedAt: "asc" },
    include: { _count: { select: { securityFlags: true, activityEvents: true } } },
  });
  const [subs, accs, exts] = await Promise.all([
    prisma.submission.findMany({
      where: { assessmentId },
      select: { studentUserId: true, submittedAt: true },
    }),
    prisma.examAccommodation.findMany({ where: { assessmentId, status: "approved" } }),
    prisma.quizExtension.findMany({ where: { assessmentId, revokedAt: null } }),
  ]);
  const students = await prisma.student.findMany({
    where: { userId: { in: sessions.map((s) => s.studentUserId) } },
    select: { userId: true, fullName: true, studentNumber: true },
  });
  const sByUser = new Map(students.map((s) => [s.userId, s]));
  const rows = sessions.map((s) => {
    const extra = accs.find((x) => x.studentUserId === s.studentUserId)?.extraTimeMinutes ?? 0;
    const ext = exts.find((x) => x.studentUserId === s.studentUserId);
    const deadline = attemptEndsAt(a, s.startedAt, extra, ext?.extendedCloseAt);
    const submitted = subs.some(
      (x) => x.studentUserId === s.studentUserId && x.submittedAt >= s.startedAt,
    );
    return {
      sessionId: s.id,
      studentUserId: s.studentUserId,
      studentName: sByUser.get(s.studentUserId)?.fullName ?? "Unknown student",
      studentNumber: sByUser.get(s.studentUserId)?.studentNumber ?? null,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      deadline,
      extraMinutes: extra,
      status: sessionStatus(s, deadline, submitted, now),
      securityFlags: s._count.securityFlags,
      activityEvents: s._count.activityEvents,
    };
  });
  const count = (st: string) => rows.filter((r) => r.status === st).length;
  return {
    assessmentId,
    title: a.title,
    now,
    summary: {
      total: rows.length,
      inProgress: count("in_progress"),
      overdue: count("overdue"),
      submitted: count("submitted"),
      ended: count("ended"),
    },
    sessions: rows,
  };
}

const SECURITY_STAFF = [
  "EXAMINATION_OFFICER",
  "SUPER_ADMIN",
  "TRAINER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
];

/** Staff may touch a session's integrity data only for assessments they teach or oversee. */
export async function sessionForStaff(actor: Actor, sessionId: string) {
  const s = await prisma.examSession.findUnique({
    where: { id: sessionId },
    include: { assessment: { select: { courseId: true } } },
  });
  if (!s) throw new ExamError("Session not found.", 404, "NOT_FOUND");
  if (
    !SECURITY_STAFF.includes(actor.role) ||
    !(
      EXAM_OFFICE.includes(actor.role) || (await canViewCourseAsStaff(actor, s.assessment.courseId))
    )
  )
    throw new ExamError("You don't have access to this session.", 403, "FORBIDDEN");
  return s;
}

async function sessionForOwnerOrStaff(actor: Actor, sessionId: string) {
  const s = await prisma.examSession.findUnique({
    where: { id: sessionId },
    include: { assessment: { select: { courseId: true } } },
  });
  if (!s) throw new ExamError("Session not found.", 404, "NOT_FOUND");
  if (s.studentUserId === actor.id) return { s, owner: true };
  if (
    SECURITY_STAFF.includes(actor.role) &&
    (EXAM_OFFICE.includes(actor.role) || (await canViewCourseAsStaff(actor, s.assessment.courseId)))
  )
    return { s, owner: false };
  throw new ExamError("You don't have permission for this session.", 403, "FORBIDDEN");
}

/** EXM024: advisory environment check. The server's own record of the browser is used; client text is bounded; checks per session are capped. */
export async function runEnvironmentCheck(
  actor: Actor,
  sessionId: string,
  body: { userAgent?: unknown; screenWidth?: unknown; screenHeight?: unknown },
) {
  const { s, owner } = await sessionForOwnerOrStaff(actor, sessionId);
  if (owner && s.endedAt) throw new ExamError("This session has ended.", 409, "ENDED");
  const prior = await prisma.examSessionSecurityFlag.count({ where: { sessionId } });
  if (prior >= MAX_SECURITY_CHECKS_PER_SESSION * 4)
    throw new ExamError(
      "Enough environment checks have been recorded for this session.",
      429,
      "LIMIT",
    );
  const ua = cleanClientText(body.userAgent, 300) || s.userAgent || "";
  const w = cleanDimension(body.screenWidth),
    h = cleanDimension(body.screenHeight);
  const anomalies = detectBrowserAnomalies(ua);
  const existing = new Set(
    (
      await prisma.examSessionSecurityFlag.findMany({
        where: { sessionId },
        select: { flagType: true },
      })
    ).map((f) => f.flagType),
  );
  const flags = [];
  for (const an of anomalies) {
    if (existing.has(an.flagType)) continue; // the same advisory flag is not recorded again on every re-check
    flags.push(
      await prisma.examSessionSecurityFlag.create({
        data: {
          sessionId,
          flagType: an.flagType,
          severity: an.severity,
          details: `${an.flagType} detected. Screen: ${w ?? "?"}×${h ?? "?"}. Browser: ${ua || "unknown"}`,
        },
      }),
    );
  }
  if (isUnusuallySmallScreen(w, h) && !existing.has("small_screen"))
    flags.push(
      await prisma.examSessionSecurityFlag.create({
        data: {
          sessionId,
          flagType: "small_screen",
          severity: "info",
          details: `Unusual screen size: ${w}×${h}`,
        },
      }),
    );
  return {
    sessionId,
    flagsDetected: flags.length,
    flags,
    advisory: true,
    message: "Security check completed. These checks are advisory only; no one is locked out.",
  };
}

export async function logActivity(actor: Actor, sessionId: string, eventType: unknown) {
  if (
    typeof eventType !== "string" ||
    !(ACTIVITY_EVENT_TYPES as readonly string[]).includes(eventType)
  )
    throw new ExamError("Unrecognized activity event type.", 400, "BAD_EVENT");
  const { s, owner } = await sessionForOwnerOrStaff(actor, sessionId);
  if (owner && s.endedAt) throw new ExamError("This session has ended.", 409, "ENDED");
  if (
    (await prisma.examActivityEvent.count({ where: { sessionId } })) >=
    MAX_ACTIVITY_EVENTS_PER_SESSION
  )
    throw new ExamError("The activity log for this session is full.", 429, "LIMIT");
  return prisma.examActivityEvent.create({ data: { sessionId, eventType } });
}

export async function readSessionFlags(actor: Actor, sessionId: string) {
  await sessionForStaff(actor, sessionId);
  return prisma.examSessionSecurityFlag.findMany({
    where: { sessionId },
    orderBy: { flaggedAt: "desc" },
  });
}

export async function readSessionActivity(actor: Actor, sessionId: string) {
  await sessionForStaff(actor, sessionId);
  const events = await prisma.examActivityEvent.findMany({
    where: { sessionId },
    orderBy: { occurredAt: "asc" },
    take: MAX_ACTIVITY_EVENTS_PER_SESSION,
  });
  return {
    sessionId,
    events,
    tabHiddenCount: events.filter((e) => e.eventType === "tab_hidden").length,
  };
}

export async function reviewFlag(actor: Actor, sessionId: string, flagId: string, note?: string) {
  await sessionForStaff(actor, sessionId);
  const flag = await prisma.examSessionSecurityFlag.findUnique({ where: { id: flagId } });
  if (!flag || flag.sessionId !== sessionId)
    throw new ExamError("Flag not found for this session.", 404, "NOT_FOUND");
  if (flag.reviewedAt)
    throw new ExamError("This flag has already been reviewed.", 409, "ALREADY_REVIEWED");
  const updated = await prisma.examSessionSecurityFlag.update({
    where: { id: flagId },
    data: { reviewedBy: actor.id, reviewedAt: new Date() },
  });
  await audit(actor.id, "exam.security.review", "ExamSessionSecurityFlag", flagId, {
    note: note?.slice(0, 500) ?? null,
  });
  return updated;
}

// ================================================================================================= incidents (supports EXM024/044)

export async function createIncident(
  actor: Actor,
  input: { assessmentId: string; studentId?: string; description: string },
) {
  await staffAssessment(actor, input.assessmentId, "view");
  if (input.description.trim().length < 5 || input.description.length > 4000)
    throw new ExamError("Describe the incident (5 to 4000 characters).", 400, "BAD_DESCRIPTION");
  if (input.studentId) {
    const st = await prisma.student.findFirst({
      where: { OR: [{ id: input.studentId }, { userId: input.studentId }] },
      select: { id: true },
    });
    if (!st) throw new ExamError("Student not found.", 404, "NOT_FOUND");
    input = { ...input, studentId: st.id };
  }
  const inc = await prisma.examIncident.create({
    data: {
      assessmentId: input.assessmentId,
      studentId: input.studentId,
      description: input.description.trim(),
      reportedById: actor.id,
    },
  });
  await audit(actor.id, "exam.incident.report", "ExamIncident", inc.id, {
    assessmentId: input.assessmentId,
  });
  return inc;
}

export async function updateIncident(
  actor: Actor,
  id: string,
  input: { status: "open" | "investigating" | "resolved"; resolution?: string },
) {
  if (!EXAM_OFFICE.includes(actor.role))
    throw new ExamError("Only the examination office handles incidents.", 403, "FORBIDDEN");
  const inc = await prisma.examIncident.findUnique({ where: { id } });
  if (!inc) throw new ExamError("Incident not found.", 404, "NOT_FOUND");
  if (input.status === "resolved" && (!input.resolution || input.resolution.trim().length < 3))
    throw new ExamError("Record what was decided.", 400, "RESOLUTION_REQUIRED");
  const u = await prisma.examIncident.update({
    where: { id },
    data: {
      status: input.status,
      ...(input.status === "resolved"
        ? { resolution: input.resolution!.trim(), resolvedById: actor.id, resolvedAt: new Date() }
        : { resolvedAt: null, resolvedById: null }),
    },
  });
  await audit(actor.id, "exam.incident.update", "ExamIncident", id, { status: input.status });
  return u;
}

// ================================================================================================= EXM022 accommodations

export async function grantAccommodation(
  actor: Actor,
  assessmentId: string,
  input: { studentUserId: string; extraTimeMinutes: number; notes?: string },
) {
  const a = await staffAssessment(actor, assessmentId, "teach");
  if (!(await isEnrolledInCourse(input.studentUserId, a.courseId)))
    throw new ExamError(
      "That student is not enrolled in this assessment's course.",
      400,
      "NOT_ENROLLED",
    );
  if (a.resultsApprovedAt)
    throw new ExamError(
      "These results are approved; accommodations can no longer be changed.",
      409,
      "RESULTS_APPROVED",
    );
  const acc = await prisma.examAccommodation.upsert({
    where: { assessmentId_studentUserId: { assessmentId, studentUserId: input.studentUserId } },
    create: {
      assessmentId,
      studentUserId: input.studentUserId,
      extraTimeMinutes: input.extraTimeMinutes,
      notes: input.notes,
      grantedById: actor.id,
      status: "approved",
    },
    update: {
      extraTimeMinutes: input.extraTimeMinutes,
      notes: input.notes,
      grantedById: actor.id,
      status: "approved",
    },
  });
  await audit(actor.id, "exam.accommodation.grant", "ExamAccommodation", acc.id, {
    assessmentId,
    studentUserId: input.studentUserId,
    extraTimeMinutes: input.extraTimeMinutes,
  });
  await prisma.notification
    .create({
      data: {
        userId: input.studentUserId,
        channel: "in_app",
        title: `Exam accommodation: ${a.title}`,
        body: `You have ${input.extraTimeMinutes} extra minute(s) for "${a.title}".`,
        sentAt: new Date(),
      },
    })
    .catch(() => undefined);
  return acc;
}

export async function listAccommodations(actor: Actor, assessmentId: string) {
  await staffAssessment(actor, assessmentId, "view");
  await requireSensitive(actor, "accommodation", null);
  /* A34 TRN050 */ return (await import("./accommodation-confidentiality-service.js")).guardRows(
    actor,
    await prisma.examAccommodation.findMany({
      where: { assessmentId },
      orderBy: { createdAt: "desc" },
    }),
    "exam accommodation list",
  ); /* A42 ACC030: reads are logged, reasons hidden from non-support staff */
}

export async function revokeAccommodation(actor: Actor, id: string) {
  const acc = await prisma.examAccommodation.findUnique({ where: { id } });
  if (!acc) throw new ExamError("Accommodation not found.", 404, "NOT_FOUND");
  await staffAssessment(actor, acc.assessmentId, "teach");
  const u = await prisma.examAccommodation.update({ where: { id }, data: { status: "revoked" } });
  await audit(actor.id, "exam.accommodation.revoke", "ExamAccommodation", id, {
    assessmentId: acc.assessmentId,
  });
  return u;
}

// ================================================================================================= EXM034 appeals

export async function notifyAppealStaff(type: string, title: string, body: string) {
  const staff = await prisma.user.findMany({
    where: { role: { in: appealRecipientRoles(type) as any } },
    select: { id: true },
    take: 50,
  });
  if (!staff.length) return 0;
  await prisma.notification
    .createMany({
      data: staff.map((u) => ({
        userId: u.id,
        channel: "in_app",
        title: title.slice(0, 120),
        body: body.slice(0, 500),
        sentAt: new Date(),
      })),
    })
    .catch(() => undefined);
  return staff.length;
}

export async function fileExamAppeal(
  user: Actor,
  input: { assessmentId: string; reason: string; evidenceUrl?: string },
) {
  const student = await prisma.student.findUnique({ where: { userId: user.id } });
  if (!student) throw new ExamError("No student record for this account.", 404, "NOT_FOUND");
  const a = await prisma.assessment.findUnique({ where: { id: input.assessmentId } });
  if (!a) throw new ExamError("Assessment not found.", 404, "NOT_FOUND");
  const subs = await prisma.submission.findMany({
    where: { assessmentId: a.id, studentUserId: user.id },
    orderBy: { submittedAt: "desc" },
  });
  if (!subs.length)
    throw new ExamError("You have no submission for this assessment.", 400, "NO_SUBMISSION");
  if (input.reason.trim().length < 10)
    throw new ExamError(
      "Describe why you are asking for a review (at least 10 characters).",
      400,
      "REASON_REQUIRED",
    );
  const open = await prisma.appeal.count({
    where: { studentId: student.id, assessmentId: a.id, status: { not: "decided" } },
  });
  void open;
  const elig = (await appealEligibility(user.id, a.id)) as { problems: string[] }; // A40 APL007/008: configurable window, all problems listed
  if (elig.problems.length) throw new ExamError(elig.problems.join(" "), 409, "APPEAL_NOT_ALLOWED");
  const best = subs.find((s) => s.score !== null) ?? subs[0];
  const appeal = await prisma.appeal.create({
    data: {
      studentId: student.id,
      type: "examination",
      reason: input.reason.trim(),
      evidenceUrl: input.evidenceUrl,
      assessmentId: a.id,
      submissionId: best.id,
    },
  });
  await audit(user.id, "exam.appeal.file", "Appeal", appeal.id, {
    assessmentId: a.id,
    submissionId: best.id,
  });
  await notifyAppealStaff("examination", `An appeal was filed against "${a.title}"`, appeal.reason);
  return appeal;
}

/**
 * ASN054 — a student asks for a review of a graded assignment. Same appeal record and decision path as an examination appeal
 * (outcome, corrected mark through the two-person amendment workflow, notification), keyed on the hand-in instead of an assessment.
 */
export async function fileAssignmentAppeal(
  user: Actor,
  input: { assignmentId: string; reason: string; evidenceUrl?: string },
) {
  const student = await prisma.student.findUnique({ where: { userId: user.id } });
  if (!student) throw new ExamError("No student record for this account.", 404, "NOT_FOUND");
  const a = await prisma.assignment.findUnique({
    where: { id: input.assignmentId },
    select: {
      id: true,
      title: true,
      holdGrades: true,
      gradesReleasedAt: true,
      gradesReleaseAt: true,
      course: { select: { title: true, trainer: { select: { userId: true } } } },
    },
  });
  if (!a) throw new ExamError("Assignment not found.", 404, "NOT_FOUND");
  const sub = await prisma.submission.findFirst({
    where: { assignmentId: a.id, studentUserId: user.id },
    orderBy: { submittedAt: "desc" },
  });
  if (!sub) throw new ExamError("You have no hand-in for this assignment.", 400, "NO_SUBMISSION");
  if (input.reason.trim().length < 10)
    throw new ExamError(
      "Describe why you are asking for a review (at least 10 characters).",
      400,
      "REASON_REQUIRED",
    );
  const open = await prisma.appeal.count({
    where: { studentId: student.id, assignmentId: a.id, status: { not: "decided" } },
  });
  const now = new Date();
  const problem = assignmentAppealProblem({
    ownsSubmission: true,
    isDraft: sub.isDraft,
    graded: sub.score !== null,
    gradesVisible: gradesVisibleAt(a, now),
    visibleSince: assignmentVisibleSince(a, sub.gradedAt),
    now,
    hasOpenAppeal: open > 0,
  });
  if (problem) throw new ExamError(problem, 409, "APPEAL_NOT_ALLOWED");
  const appeal = await prisma.appeal.create({
    data: {
      studentId: student.id,
      type: "grade",
      reason: input.reason.trim(),
      evidenceUrl: input.evidenceUrl,
      assignmentId: a.id,
      submissionId: sub.id,
    },
  });
  await audit(user.id, "assignment.appeal.file", "Appeal", appeal.id, {
    assignmentId: a.id,
    submissionId: sub.id,
  });
  await notifyAppealStaff("grade", `A review was requested for "${a.title}"`, appeal.reason);
  const trainerUserId = a.course?.trainer?.userId;
  if (trainerUserId)
    await prisma.notification
      .create({
        data: {
          userId: trainerUserId,
          channel: "in_app",
          title: `Review requested: ${a.title}`.slice(0, 120),
          body: `A student asked for a review of their mark in ${a.course?.title ?? "your course"}. The examination office will decide.`,
          sentAt: now,
        },
      })
      .catch(() => undefined);
  return appeal;
}

export async function decideExamAppeal(
  actor: Actor,
  appealId: string,
  input: { outcome: string; decision: string; proposedScore?: number | null },
) {
  const appeal = await prisma.appeal.findUnique({
    where: { id: appealId },
    include: { student: { select: { userId: true } } },
  });
  if (!appeal) throw new ExamError("Appeal not found.", 404, "NOT_FOUND");
  if (appeal.status === "decided")
    throw new ExamError("This appeal was already decided.", 409, "ALREADY_DECIDED");
  if (!["EXAMINATION_OFFICER", "REGISTRAR", "SUPER_ADMIN"].includes(actor.role))
    throw new ExamError(
      "Only the examination office or registrar decides examination appeals.",
      403,
      "FORBIDDEN",
    );
  const sub = appeal.submissionId
    ? await prisma.submission.findUnique({
        where: { id: appeal.submissionId },
        include: {
          assessment: { select: { totalMarks: true, title: true } },
          assignment: { select: { totalMarks: true, title: true } },
        },
      })
    : null;
  const conflict = appealReviewerConflict({
    deciderId: actor.id,
    markerId: sub?.gradedById ?? null,
    studentUserId: appeal.student.userId,
  });
  if (conflict) throw new ExamError(conflict, 403, "REVIEWER_CONFLICT");
  const problem = appealDecisionProblem(
    { outcome: input.outcome, proposedScore: input.proposedScore, decision: input.decision },
    {
      totalMarks: sub?.assessment?.totalMarks ?? sub?.assignment?.totalMarks ?? 0,
      currentScore: sub?.score ?? null,
    },
  );
  if (problem) throw new ExamError(problem, 400, "BAD_DECISION");
  if (input.outcome !== "dismissed" && !sub)
    throw new ExamError(
      "This appeal isn't linked to a submission, so no mark can be corrected from it.",
      400,
      "NO_SUBMISSION",
    );
  const result = await prisma.$transaction(async (tx) => {
    let amendmentId: string | null = null;
    if (input.outcome !== "dismissed" && sub) {
      // a corrected mark goes through the same two-person amendment workflow as every other change to an approved mark
      const req = await tx.resultsAmendmentRequest.create({
        data: {
          submissionId: sub.id,
          currentScore: sub.score,
          proposedScore: input.proposedScore as number,
          reason: `Appeal ${appeal.id}: ${input.decision.trim()}`.slice(0, 1000),
          requestedById: actor.id,
        },
      });
      amendmentId = req.id;
    }
    return tx.appeal.update({
      where: { id: appealId },
      data: {
        status: "decided",
        decision: input.decision.trim(),
        outcome: input.outcome,
        decidedById: actor.id,
        decidedAt: new Date(),
        amendmentRequestId: amendmentId,
      },
    });
  });
  await audit(actor.id, "APPEAL_DECIDED", "Appeal", appealId, {
    outcome: input.outcome,
    amendmentRequestId: result.amendmentRequestId,
  });
  await prisma.notification
    .create({
      data: {
        userId: appeal.student.userId,
        channel: "in_app",
        title: "Your appeal has been decided",
        body: `Outcome: ${input.outcome.replace("_", " ")}. ${input.decision.trim()}`.slice(0, 500),
        sentAt: new Date(),
      },
    })
    .catch(() => undefined);
  return result;
}

export { assessmentGate };

/** A28 EXM044: open sessions (not ended, started in the last 12h). Exam office sees all; other staff only courses they may view. */
export async function listLiveSessions(actor: Actor) {
  if (!SECURITY_STAFF.includes(actor.role))
    throw new ExamError("You don't have access to exam monitoring.", 403, "FORBIDDEN");
  const since = new Date(Date.now() - LIVE_WINDOW_HOURS * 3_600_000);
  const sessions = await prisma.examSession.findMany({
    where: { endedAt: null, startedAt: { gte: since } },
    select: {
      id: true,
      startedAt: true,
      studentUserId: true,
      assessment: {
        select: {
          title: true,
          courseId: true,
          durationMinutes: true,
          course: { select: { title: true } },
        },
      },
      securityFlags: { select: { severity: true, reviewedAt: true } },
      activityEvents: {
        select: { eventType: true, occurredAt: true },
        orderBy: { occurredAt: "desc" },
        take: 200,
      },
    },
    orderBy: { startedAt: "desc" },
    take: 300,
  });
  const allowed: typeof sessions = [];
  const checked = new Map<string, boolean>();
  for (const s of sessions) {
    const cid = s.assessment.courseId;
    if (!checked.has(cid))
      checked.set(
        cid,
        EXAM_OFFICE.includes(actor.role) || (await canViewCourseAsStaff(actor, cid)),
      );
    if (checked.get(cid)) allowed.push(s);
  }
  const students = await prisma.student.findMany({
    where: { userId: { in: allowed.map((s) => s.studentUserId) } },
    select: { userId: true, fullName: true, studentNumber: true },
  });
  return liveSessionRows(
    allowed.map((s) => {
      const st = students.find((x) => x.userId === s.studentUserId);
      return {
        sessionId: s.id,
        assessment: s.assessment.title,
        course: s.assessment.course.title,
        student: st?.fullName ?? "Unknown student",
        studentNumber: st?.studentNumber ?? "",
        startedAt: s.startedAt,
        durationMinutes: s.assessment.durationMinutes,
        flags: s.securityFlags,
        lastActivityAt: s.activityEvents[0]?.occurredAt ?? null,
        tabHiddenCount: s.activityEvents.filter((e) => e.eventType === "tab_hidden").length,
      };
    }),
  );
}
