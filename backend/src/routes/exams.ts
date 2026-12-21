import { filterToAllocated } from "../lib/exam-marking-allocation-service.js"; // A33 EXM026
import { reviewVisibility } from "../lib/attempt-review-policy-service.js"; // A34 QUIZ038/044
import { redactReview } from "../lib/a34-quiz-rules.js"; // A34 QUIZ044
import { gradeBandFor } from "../lib/grade-boundary-service.js"; // A34 QUIZ046
import { recordDiagnosticAttempt, diagnosticConfig } from "../lib/diagnostic-quiz-service.js"; // A34 QUIZ010
import { settingsForSitting } from "../lib/quiz-accessibility-service.js"; // A34 QUIZ054
import { eligibilityBlock } from "../lib/exam-eligibility-service.js"; // A33 EXM004
import { Router } from "express";
import { z } from "zod/v3";
import { Prisma } from "@prisma/client";
import { gradingGate, assessmentGate } from "../lib/grade-lock.js";
import { bankAccessProblem } from "../lib/exam-bank-access-service.js"; // A32 EXM043
import { paperAccessProblem } from "../lib/exam-content-restriction-service.js"; // A32 EXM025
import { withheldFor } from "../lib/exam-result-hold-service.js"; // A32 EXM032
import { logExamAccess } from "../lib/exam-access-log-service.js"; // A32 EXM019
import { maskForMarking } from "../lib/exam-blind-marking-service.js"; // A33 EXM027
import { identityBlock } from "../lib/exam-identity-service.js"; // A33 EXM021
import { examAttendanceBlock } from "../lib/attendance-policy-gate-service.js"; // A32 ATT023
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { isEnrolledInCourse, canTeachCourse, canViewCourseAsStaff } from "../lib/course-access.js";
import { resolveQuizQuestions, toStudentQuestion } from "../lib/quiz-delivery.js";
import {
  aggregateAttempts,
  buildReviewItems,
  canSeeAnswerKey,
  canSeeScore,
  checkAvailability,
  passedQuiz,
  quizClosesAt,
  quizOpensAt,
  scoreQuizV2,
  settleBlankManual,
  type EngineQuestion,
  type GradingMethod,
} from "../lib/quiz-engine.js"; // Batch 76 — quiz engine v2
import { getSetting, getPassMarkPercent, getDefaultMaxAttempts } from "../lib/settings.js";
import { resolveBranding } from "../lib/brand.js"; // LMS002 — configured name + logo on generated documents
import { buildResultsSlipHtml } from "../lib/exam-reports.js"; // Batch 56 — EX039
import { signDocument, generateDocumentId } from "../lib/credentials.js"; // Batch 64 — EX014 admit cards
import { loadStudentAssessments } from "../lib/student-assessment-scope-db.js"; // A10 — STU013
import { buildExamCalendar } from "../lib/student-assessment-scope.js";
import { QUESTION_TYPES } from "../lib/quiz-engine.js";
import { effectiveCloseAt, markProblem, round2 } from "../lib/exam-rules.js";
import {
  ExamError,
  accommodationExtraMinutes,
  amendDirect,
  assessmentStatistics,
  attemptAudit,
  boardExport,
  createAssessment,
  createIncident,
  decideResults,
  flaggedForModeration,
  listMarks,
  listSubmissions,
  loadSitFacts,
  monitorSessions,
  openAttempt,
  closeSession,
  prepareAnswerSubmission,
  publishResults,
  readinessFor,
  recordMark,
  resolveModeration,
  sendServiceError,
  staffAssessment,
  submitForApproval,
  submitWrittenAttempt,
  updateAssessment,
  updateIncident,
} from "../lib/exam-service.js";
import {
  approveBankQuestion,
  blueprintReadiness,
  createBankQuestion,
  generatePaperFromBlueprint,
  listBank,
  bankSummary,
  paperDistribution,
  questionHistory,
  questionPerformance,
  restoreQuestion,
  retireQuestion,
  updateBankQuestion,
  withdrawApproval,
} from "../lib/question-bank-service.js";
import { surveyAfterSubmit } from "../lib/assessment-survey-service.js"; // A35 FDB007
import {
  recordOutcome as recordExaminerOutcome,
  reviewsForAssessment as examinerReviewsFor,
  submitFeedback as submitExaminerFeedback,
} from "../lib/examiner-service.js"; // A18

export const examsRouter = Router();

const STAFF = ["TRAINER", "EXAMINATION_OFFICER", "SUPER_ADMIN"] as const;
const OFFICE = ["EXAMINATION_OFFICER", "SUPER_ADMIN"] as const;

/** Wraps a handler so an ExamError / CurriculumError becomes a JSON response; anything else reaches the error handler. */
const h =
  (fn: (req: AuthedRequest, res: any) => Promise<unknown>) =>
  async (req: AuthedRequest, res: any, next: (e?: unknown) => void) => {
    try {
      await fn(req, res);
    } catch (err) {
      try {
        sendServiceError(res, err);
      } catch (e) {
        next(e);
      }
    }
  };

// Exported so ai.ts's TP036 "save generated questions to the question bank" endpoint validates against exactly the same shape as a
// trainer-typed question — no separate, driftable copy of these rules.
export const questionSchema = z.object({
  unitId: z.string(),
  type: z.enum(QUESTION_TYPES as unknown as [string, ...string[]]),
  prompt: z.string().min(3).max(4000),
  options: z.array(z.string().max(500)).max(8).optional(),
  correctAnswer: z.string().max(500).optional(),
  marks: z.number().int().positive().max(100).default(1),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  topic: z.string().max(100).optional(),
  competencyId: z.string().optional(),
  learningOutcomeId: z.string().optional(), // TP012 — counts the question towards an ExamBlueprint's Bloom-level requirements
  explanation: z.string().max(2000).optional(),
  tags: z.array(z.string().min(1).max(40)).max(12).optional(),
  config: z.record(z.any()).optional(),
});

// ================================================================================================= question bank (QBN001-013, 029)
// A12: every route below is a thin wrapper over lib/question-bank-service.ts.

examsRouter.post(
  "/questions",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const parsed = questionSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({
          message: "Invalid question.",
          issues: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`),
        });
    {
      const unitId = (parsed.data as { unitId?: string }).unitId;
      const denied = unitId ? await bankAccessProblem(req.user!, unitId, "edit") : null;
      if (denied) return res.status(403).json({ message: denied });
    } // A32 EXM043
    res
      .status(201)
      .json(
        await createBankQuestion(req.user!, {
          ...parsed.data,
          config: parsed.data.config as never,
        }),
      );
  }),
);

// the bank is split into approved / pending / retired; answer keys are returned, so staff of that unit only
examsRouter.get(
  "/questions/analytics",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    res.json(
      await questionPerformance(
        req.user!,
        typeof req.query.unitId === "string" ? req.query.unitId : undefined,
      ),
    );
  }),
);

examsRouter.get(
  "/questions/:unitId",
  requireAuth,
  requireRole(...STAFF, "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"),
  h(async (req, res) => {
    {
      const denied = await bankAccessProblem(req.user!, req.params.unitId, "view");
      if (denied) return res.status(403).json({ message: denied });
    } // A32 EXM043
    const q = req.query;
    const result = await listBank(req.user!, req.params.unitId, {
      status: ["all", "approved", "pending", "retired"].includes(String(q.status))
        ? (q.status as never)
        : "all",
      difficulty: typeof q.difficulty === "string" ? q.difficulty : undefined,
      topic: typeof q.topic === "string" ? q.topic : undefined,
      tag: typeof q.tag === "string" ? q.tag : undefined,
      outcomeId: typeof q.outcomeId === "string" ? q.outcomeId : undefined,
      competencyId: typeof q.competencyId === "string" ? q.competencyId : undefined,
      q: typeof q.q === "string" ? q.q : undefined,
      mine: q.mine === "1",
      take: q.take ? Number(q.take) : undefined,
      skip: q.skip ? Number(q.skip) : undefined,
    });
    // the earlier response was a bare array; the array is kept for older callers and the totals travel in headers
    res.setHeader("X-Total-Count", String(result.total));
    res.json(result.items);
  }),
);

examsRouter.get(
  "/questions/:unitId/summary",
  requireAuth,
  requireRole(...STAFF, "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"),
  h(async (req, res) => res.json(await bankSummary(req.user!, req.params.unitId))),
);

examsRouter.patch(
  "/questions/:id/approve",
  requireAuth,
  requireRole(...OFFICE),
  h(async (req, res) => res.json(await approveBankQuestion(req.user!, req.params.id))),
);

examsRouter.patch(
  "/questions/:id/unapprove",
  requireAuth,
  requireRole(...OFFICE),
  h(async (req, res) => {
    const p = z.object({ reason: z.string().min(3).max(500) }).safeParse(req.body);
    if (!p.success)
      return res.status(400).json({ message: "Say why approval is being withdrawn." });
    res.json(await withdrawApproval(req.user!, req.params.id, p.data.reason));
  }),
);

examsRouter.patch(
  "/questions/:id",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const parsed = questionSchema.omit({ unitId: true }).safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({
          message: "Invalid question.",
          issues: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`),
        });
    res.json(
      await updateBankQuestion(req.user!, req.params.id, {
        ...parsed.data,
        config: parsed.data.config as never,
      }),
    );
  }),
);

examsRouter.post(
  "/questions/:id/retire",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const p = z.object({ reason: z.string().max(500).optional() }).safeParse(req.body ?? {});
    res.json(await retireQuestion(req.user!, req.params.id, p.success ? p.data.reason : undefined));
  }),
);

examsRouter.post(
  "/questions/:id/restore",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => res.json(await restoreQuestion(req.user!, req.params.id))),
);

examsRouter.get(
  "/questions/:id/history",
  requireAuth,
  requireRole(...STAFF, "QA_OFFICER"),
  h(async (req, res) => res.json(await questionHistory(req.user!, req.params.id))),
);

// ================================================================================================= configuration (EXM001/003/007/008)

const assessmentSchema = z.object({
  courseId: z.string().min(1),
  title: z.string().min(2).max(200),
  type: z.enum(["FORMATIVE_QUIZ", "ASSIGNMENT", "CAT", "FINAL_EXAM", "PRACTICAL"]),
  totalMarks: z.number().int().positive().max(1000),
  scheduledAt: z.string().datetime().nullable().optional(),
  opensAt: z.string().datetime().nullable().optional(),
  closesAt: z.string().datetime().nullable().optional(),
  durationMinutes: z.number().int().positive().max(600).nullable().optional(),
  maxAttempts: z.number().int().positive().max(20).optional(), // A19: omitted -> institution default (academic.rules)
  instructions: z.string().max(5000).nullable().optional(),
  passMarkPercent: z.number().int().min(1).max(100).nullable().optional(),
  isDraft: z.boolean().optional(),
});

examsRouter.post(
  "/assessments",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const parsed = assessmentSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({
          message: "Invalid assessment.",
          issues: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`),
        });
    res.status(201).json(await createAssessment(req.user!, parsed.data));
  }),
);

examsRouter.patch(
  "/assessments/:id/settings",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const parsed = assessmentSchema
      .omit({ courseId: true, type: true, isDraft: true })
      .partial()
      .safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({
          message: "Invalid settings.",
          issues: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`),
        });
    res.json(
      await updateAssessment(req.user!, req.params.id, {
        ...parsed.data,
        changeApprovalId:
          typeof req.body?.changeApprovalId === "string" ? req.body.changeApprovalId : undefined,
      }),
    ); // A34 QA028
  }),
);

examsRouter.get(
  "/assessments/:id/readiness",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    await staffAssessment(req.user!, req.params.id, "view");
    const { assessment: _a, ...r } = await readinessFor(req.params.id);
    res.json(r);
  }),
);

// ================================================================================================= blueprints (QBN031-034)

examsRouter.get(
  "/blueprint-coverage/:blueprintId/unit/:unitId",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const r = await blueprintReadiness(req.params.blueprintId, req.params.unitId);
    const bloom = r.lines
      .filter((l) => l.dimension === "bloom")
      .map((l) => ({ level: l.key, required: l.required, available: l.available, met: l.met }));
    res.json({
      blueprint: {
        id: r.bp.id,
        name: r.bp.name,
        totalMarks: r.bp.totalMarks,
        durationMinutes: r.bp.durationMinutes,
      },
      coverage: bloom,
      lines: r.lines,
      ready: r.ready,
    });
  }),
);

const generateFromBlueprintSchema = z.object({
  unitId: z.string(),
  blueprintId: z.string(),
  courseId: z.string(),
  title: z.string().min(2).max(200),
  type: z.enum(["FORMATIVE_QUIZ", "ASSIGNMENT", "CAT", "FINAL_EXAM", "PRACTICAL"]).default("CAT"),
  scheduledAt: z.string().datetime().optional(),
  maxAttempts: z.number().int().positive().max(20).optional(),
  instructions: z.string().max(5000).optional(),
});

// Draws the paper the blueprint describes (fixed, ordered question list on a DRAFT assessment) once the unit's approved, live bank can satisfy every distribution at once.
examsRouter.post(
  "/assessments/from-blueprint",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const parsed = generateFromBlueprintSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide a unit, blueprint, course, and title." });
    const out = await generatePaperFromBlueprint(req.user!, {
      ...parsed.data,
      maxAttempts: parsed.data.maxAttempts ?? (await getDefaultMaxAttempts()),
      scheduledAt: parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : null,
    });
    res.status(201).json(out);
  }),
);

examsRouter.get(
  "/assessments/:id/distribution",
  requireAuth,
  requireRole(...STAFF, "QA_OFFICER"),
  h(async (req, res) => res.json(await paperDistribution(req.user!, req.params.id))),
);

// ================================================================================================= grading
const gradeSchema = z.object({
  score: z.number().min(0),
  feedback: z.string().max(5000).optional(),
});

// Grading a submission always requires an authenticated human (trainer or examiner) — there is no AI-only path to writing a score into the gradebook.
examsRouter.patch(
  "/submissions/:id/grade",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const parsed = gradeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Provide a valid score." });
    const gate = await gradingGate(req.user!, req.params.id);
    if (!gate.ok) return res.status(gate.status).json({ message: gate.message, code: gate.code });
    const target = await prisma.submission.findUnique({
      where: { id: req.params.id },
      select: {
        assessment: { select: { totalMarks: true } },
        assignment: { select: { totalMarks: true } },
      },
    });
    const outOf = target?.assessment?.totalMarks ?? target?.assignment?.totalMarks ?? null;
    const bad = markProblem(parsed.data.score, outOf);
    if (bad) return res.status(400).json({ message: bad, code: "BAD_REQUEST" });
    // A13 (TRN018/TRN019): a typed total replaces any earlier rubric marking, so the old per-criterion breakdown (which no longer adds up to the mark) is cleared.
    const submission = await prisma.submission.update({
      where: { id: req.params.id },
      data: {
        score: round2(parsed.data.score),
        feedback: parsed.data.feedback,
        gradedById: req.user!.id,
        gradedAt: new Date(),
        criteriaScores: Prisma.DbNull,
      },
    });
    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: "SUBMISSION_GRADED",
        entityType: "Submission",
        entityId: submission.id,
        metadata: { before: gate.before ?? null, score: parsed.data.score },
      },
    });
    res.json(submission);
  },
);

// EX021 — rubric marking: per-criterion scores validated against the assessment's real Rubric; the total is summed server-side.
const rubricGradeSchema = z.object({
  criteriaScores: z.array(z.object({ name: z.string().min(1), score: z.number().min(0) })).min(1),
  feedback: z.string().max(5000).optional(),
});

examsRouter.patch(
  "/submissions/:id/grade-rubric",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const parsed = rubricGradeSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Provide criteriaScores for every rubric criterion." });
    const gate = await gradingGate(req.user!, req.params.id);
    if (!gate.ok) return res.status(gate.status).json({ message: gate.message, code: gate.code });
    const submission = await prisma.submission.findUnique({
      where: { id: req.params.id },
      include: { assessment: { include: { rubric: true } } },
    });
    if (!submission) return res.status(404).json({ message: "Submission not found." });
    const rubric = submission.assessment?.rubric;
    if (!rubric)
      return res
        .status(400)
        .json({ message: "This assessment has no rubric — use the plain grade endpoint instead." });
    const criteria = rubric.criteria as { name: string; maxMarks: number }[];
    const breakdown: { name: string; maxMarks: number; score: number }[] = [];
    for (const c of criteria) {
      const entry = parsed.data.criteriaScores.find((s) => s.name === c.name);
      if (!entry)
        return res.status(400).json({ message: `Missing a score for criterion "${c.name}".` });
      if (entry.score > c.maxMarks)
        return res
          .status(400)
          .json({ message: `"${c.name}" is out of ${c.maxMarks} marks, not ${entry.score}.` });
      breakdown.push({ name: c.name, maxMarks: c.maxMarks, score: entry.score });
    }
    const totalScore = round2(breakdown.reduce((sum, c) => sum + c.score, 0));
    const updated = await prisma.submission.update({
      where: { id: req.params.id },
      data: {
        score: totalScore,
        feedback: parsed.data.feedback,
        criteriaScores: breakdown,
        gradedById: req.user!.id,
        gradedAt: new Date(),
      },
    });
    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: "SUBMISSION_GRADED_RUBRIC",
        entityType: "Submission",
        entityId: updated.id,
        metadata: { totalScore, breakdown },
      },
    });
    res.json(updated);
  },
);

// ================================================================================================= submission (EXM015)
// EX012 attempt controls / EX033 AI-use disclosure — a written or file submission to a practical- or assignment-type assessment.
const submitAttemptSchema = z.object({
  assessmentId: z.string(),
  textAnswer: z.string().optional(),
  fileUrl: z.string().url().optional(),
  aiAssisted: z.boolean().optional(),
});

examsRouter.post(
  "/submissions",
  requireAuth,
  h(async (req, res) => {
    const parsed = submitAttemptSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Provide an answer or file." });
    res.status(201).json(await submitWrittenAttempt(req.user!, parsed.data));
  }),
);

// ================================================================================================= publication (EXM031)
examsRouter.patch(
  "/assessments/:id/publish",
  requireAuth,
  requireRole(...OFFICE),
  h(async (req, res) => {
    const out = await publishResults(req.user!, req.params.id);
    res.json({ ...out.assessment, notified: out.notified, notifiedNote: out.note ?? null });
  }),
);

// ================================================================================================= incidents
const incidentSchema = z.object({
  assessmentId: z.string(),
  studentId: z.string().optional(),
  description: z.string().min(5).max(4000),
});

examsRouter.post(
  "/incidents",
  requireAuth,
  requireRole(...STAFF, "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"),
  h(async (req, res) => {
    const parsed = incidentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Describe the incident." });
    res.status(201).json(await createIncident(req.user!, parsed.data));
  }),
);

examsRouter.get(
  "/incidents",
  requireAuth,
  requireRole(...OFFICE),
  async (_req: AuthedRequest, res) => {
    res.json(
      await prisma.examIncident.findMany({
        include: { assessment: true },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
    );
  },
);

examsRouter.patch(
  "/incidents/:id",
  requireAuth,
  requireRole(...OFFICE),
  h(async (req, res) => {
    const p = z
      .object({
        status: z.enum(["open", "investigating", "resolved"]),
        resolution: z.string().max(2000).optional(),
      })
      .safeParse(req.body);
    if (!p.success) return res.status(400).json({ message: "Choose a status." });
    res.json(await updateIncident(req.user!, req.params.id, p.data));
  }),
);

// ================================================================================================= similarity (EX032)
// Plain-text Jaccard word overlap against the SAME assessment's other submissions — a heuristic that opens a review case, never a finding.
function jaccardSimilarity(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/\W+/).filter(Boolean));
  const setB = new Set(b.toLowerCase().split(/\W+/).filter(Boolean));
  const intersection = [...setA].filter((w) => setB.has(w)).length;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
}
const SIMILARITY_REVIEW_THRESHOLD = 0.75;

examsRouter.post(
  "/submissions/:id/check-similarity",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const target = await prisma.submission.findUnique({ where: { id: req.params.id } });
    if (!target || !target.assessmentId)
      return res.status(404).json({ message: "Submission not found." });
    await staffAssessment(req.user!, target.assessmentId, "teach");
    if (!target.textAnswer)
      return res.status(400).json({ message: "This submission has no text to compare." });
    const others = await prisma.submission.findMany({
      where: {
        assessmentId: target.assessmentId,
        id: { not: target.id },
        textAnswer: { not: null },
      },
      select: { id: true, textAnswer: true },
      take: 2000,
    });
    const matches = others
      .map((o) => ({
        submissionId: o.id,
        similarity: Math.round(jaccardSimilarity(target.textAnswer!, o.textAnswer!) * 1000) / 1000,
      }))
      .filter((m) => m.similarity >= SIMILARITY_REVIEW_THRESHOLD)
      .sort((a, b) => b.similarity - a.similarity);
    if (matches.length > 0)
      await prisma.submission.update({ where: { id: target.id }, data: { integrityFlag: true } });
    res.json({
      method: "jaccard_word_overlap",
      threshold: SIMILARITY_REVIEW_THRESHOLD,
      matches,
      note: "Heuristic word-overlap check only — always confirm manually before treating this as misconduct.",
    });
  }),
);

examsRouter.get(
  "/assessments/:id/submissions",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) =>
    res.json(
      await maskForMarking(
        req.params.id,
        await filterToAllocated(
          req.params.id,
          req.user!,
          await listSubmissions(req.user!, req.params.id),
        ),
      ),
    ),
  ),
); // A33 EXM027 blind marking

// ================================================================================================= generation (EXM012)
// A random draw from real, approved, live (not retired) bank content — nothing templated.
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const generateSchema = z.object({
  unitId: z.string(),
  count: z.number().int().positive().max(500),
  difficultyMix: z
    .object({
      easy: z.number().int().min(0).default(0),
      medium: z.number().int().min(0).default(0),
      hard: z.number().int().min(0).default(0),
    })
    .optional(),
});

examsRouter.post(
  "/generate",
  requireAuth,
  requireRole(...OFFICE),
  async (req: AuthedRequest, res) => {
    const parsed = generateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid generation request." });
    const approved = await prisma.question.findMany({
      where: { unitId: parsed.data.unitId, approvedById: { not: null }, archivedAt: null },
    });
    let selected: typeof approved;
    if (parsed.data.difficultyMix) {
      const { easy, medium, hard } = parsed.data.difficultyMix;
      const by = (d: string, n: number) =>
        shuffle(approved.filter((q) => q.difficulty === d)).slice(0, n);
      selected = [...by("easy", easy), ...by("medium", medium), ...by("hard", hard)];
      if (selected.length < easy + medium + hard)
        return res
          .status(400)
          .json({
            message: `Not enough approved questions for that difficulty mix — have ${selected.length}, need ${easy + medium + hard}.`,
          });
    } else {
      if (approved.length < parsed.data.count)
        return res
          .status(400)
          .json({
            message: `Only ${approved.length} approved question(s) available for this unit.`,
          });
      selected = shuffle(approved).slice(0, parsed.data.count);
    }
    const exam = shuffle(selected).map((q) => ({
      ...q,
      options: q.type === "mcq" || q.type === "mcq_multi" ? shuffle(q.options) : q.options,
    }));
    res.json({ questions: exam, totalMarks: exam.reduce((s, q) => s + q.marks, 0) });
  },
);

// ================================================================================================= correction (EXM033)
const amendSchema = z.object({ newScore: z.number().min(0), reason: z.string().min(5).max(1000) });

examsRouter.patch(
  "/submissions/:id/amend",
  requireAuth,
  requireRole(...OFFICE),
  h(async (req, res) => {
    const parsed = amendSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide a new score and reason." });
    res.json(await amendDirect(req.user!, req.params.id, parsed.data));
  }),
);

// ================================================================================================= statistics & exports (EXM039/046)
examsRouter.get(
  "/assessments/:id/analytics",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => res.json(await assessmentStatistics(req.user!, req.params.id))),
);

examsRouter.get(
  "/assessments/:id/analytics/export.csv",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const out = await boardExport(req.user!, req.params.id);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${out.filename}"`);
    res.send(out.csv);
  }),
);

// A single printable results slip. Staff who can see the course, or the submission's own student — and a student only once results are published.
examsRouter.get("/submissions/:id/results-slip", requireAuth, async (req: AuthedRequest, res) => {
  const submission = await prisma.submission.findUnique({
    where: { id: req.params.id },
    include: { assessment: { include: { course: { include: { unit: true } } } } },
  });
  if (!submission) return res.status(404).json({ message: "Submission not found." });
  if (!submission.assessment)
    return res
      .status(400)
      .json({
        message:
          "This submission isn't linked to an assessment, so there's no results slip to show.",
      });
  const own = req.user!.id === submission.studentUserId;
  const staff =
    !own &&
    (["EXAMINATION_OFFICER", "SUPER_ADMIN"].includes(req.user!.role) ||
      (await canViewCourseAsStaff(req.user!, submission.assessment.courseId)));
  if (!own && !staff)
    return res
      .status(403)
      .json({ message: "You don't have permission to view this results slip." });
  if (own && !submission.assessment.resultsPublished)
    return res
      .status(403)
      .json({
        message: "Results for this assessment have not been published yet.",
        code: "NOT_PUBLISHED",
      });
  if (own) {
    const w = await withheldFor(submission.assessmentId!, submission.studentUserId);
    if (w.withheld) return res.status(403).json({ message: w.message, code: "RESULT_WITHHELD" });
  } // A32 EXM032
  const student = await prisma.student.findUnique({
    where: { userId: submission.studentUserId },
    select: { fullName: true, studentNumber: true },
  });
  const brand = resolveBranding(await getSetting("branding"));
  const html = buildResultsSlipHtml({
    studentUserId: student
      ? `${student.fullName} (${student.studentNumber})`
      : submission.studentUserId,
    assessmentTitle: submission.assessment.title,
    unitTitle: submission.assessment.course.unit.title,
    score: submission.score,
    totalMarks: submission.assessment.totalMarks,
    feedback: submission.feedback ?? null,
    gradedAt: submission.gradedAt ? submission.gradedAt.toISOString() : null,
    institutionName: brand.institutionName,
    logoSrc: brand.logoSrc,
    passMarkPercent: submission.assessment.passMarkPercent ?? (await getPassMarkPercent()),
  });
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(html);
});

// ================================================================================================= sessions (EXM010/017/044)
const startSessionSchema = z.object({ assessmentId: z.string() });
const metaOf = (req: AuthedRequest) => ({
  ip: req.ip,
  userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
});

// Records that the authenticated student's own session started this attempt (identity = their login, timestamped, with IP / user agent) — not biometric or lockdown verification.
examsRouter.post(
  "/sessions/start",
  requireAuth,
  h(async (req, res) => {
    const parsed = startSessionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Provide an assessment ID." });
    const out = await openAttempt(req.user!, parsed.data.assessmentId, metaOf(req));
    res.status(out.resumed ? 200 : 201).json(out.session);
  }),
);

examsRouter.patch(
  "/sessions/:assessmentId/end",
  requireAuth,
  h(async (req, res) => res.json(await closeSession(req.user!, req.params.assessmentId))),
);

examsRouter.get(
  "/sessions/:assessmentId",
  requireAuth,
  requireRole(...STAFF, "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"),
  h(async (req, res) => {
    const out = await monitorSessions(req.user!, req.params.assessmentId);
    // `?view=list` keeps the earlier bare-array shape
    res.json(req.query.view === "list" ? out.sessions : out);
  }),
);

// ================================================================================================= legacy MCQ (EXM015)
// Older endpoint, now sharing the one answers path: the old version scored `correct / questions found` against the total, so repeating
// a question (or naming questions from another unit) could push a score above 100%, and it never checked enrolment or the window.
const mcqSubmitSchema = z.object({
  assessmentId: z.string(),
  responses: z
    .array(z.object({ questionId: z.string(), answerGiven: z.string().max(20000) }))
    .min(1),
});

// ================================================================================================= double marking & moderation (EXM028/029)
const markSchema = z.object({
  score: z.number().min(0),
  feedback: z.string().max(5000).optional(),
  markerNumber: z.union([z.literal(1), z.literal(2)]),
});

examsRouter.post(
  "/submissions/:id/marks",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const parsed = markSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide a score and marker number (1 or 2)." });
    res.status(201).json(await recordMark(req.user!, req.params.id, parsed.data));
  }),
);

examsRouter.get(
  "/submissions/:id/marks",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => res.json(await listMarks(req.user!, req.params.id))),
);

examsRouter.get(
  "/moderation/flagged/:assessmentId",
  requireAuth,
  requireRole(...OFFICE),
  h(async (req, res) => res.json(await flaggedForModeration(req.user!, req.params.assessmentId))),
);

const moderationResolveSchema = z.object({
  finalScore: z.number().min(0),
  feedback: z.string().max(5000).optional(),
});

examsRouter.post(
  "/moderation/:submissionId/resolve",
  requireAuth,
  requireRole(...OFFICE),
  h(async (req, res) => {
    const parsed = moderationResolveSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Provide a valid final score." });
    res.json(await resolveModeration(req.user!, req.params.submissionId, parsed.data));
  }),
);

// ================================================================================================= student assessment centre (SP019)

// every published assessment of a course the student can open, with their own attempt/session/result status
examsRouter.get("/available/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    select: { id: true, intake: true },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const { assessments } = await loadStudentAssessments(student.id);
  const now = new Date();
  const results = await Promise.all(
    assessments.map(async (a) => {
      const [attempts, extension, accMin] = await Promise.all([
        prisma.submission.findMany({
          where: { assessmentId: a.id, studentUserId: req.user!.id },
          orderBy: { submittedAt: "asc" },
          select: { score: true, submittedAt: true },
        }),
        prisma.quizExtension.findUnique({
          where: {
            assessmentId_studentUserId: { assessmentId: a.id, studentUserId: req.user!.id },
          },
        }),
        accommodationExtraMinutes(a.id, req.user!.id),
      ]);
      const ext = extension && !extension.revokedAt ? extension : null;
      const attemptsUsed = attempts.length;
      const avail = checkAvailability(a, {
        now,
        studentIntake: student.intake,
        attemptsUsed,
        extraAttempts: ext?.extraAttempts ?? 0,
        extendedCloseAt: effectiveCloseAt(a, accMin, ext?.extendedCloseAt),
      });
      const closesAt = quizClosesAt(a);
      const vis = {
        resultVisibility: a.resultVisibility,
        markingMode: a.markingMode,
        resultsPublished: a.resultsPublished,
        answerKeyReleaseAt: a.answerKeyReleaseAt,
        closesAt,
      };
      const scoreVisible =
        canSeeScore(vis, now) && (a.builderType === "QUIZ" ? true : a.resultsPublished);
      const latest = attempts[attempts.length - 1];
      return {
        id: a.id,
        title: a.title,
        type: a.type,
        courseId: a.courseId,
        courseTitle: a.courseTitle,
        unitTitle: a.unitTitle,
        totalMarks: a.totalMarks,
        passMarkPercent: a.passMarkPercent,
        scheduledAt: a.scheduledAt,
        opensAt: quizOpensAt(a),
        closesAt,
        durationMinutes: a.durationMinutes,
        extraMinutes: accMin,
        maxAttempts: a.maxAttempts + (ext?.extraAttempts ?? 0),
        attemptsUsed,
        attemptsRemaining: Math.max(0, a.maxAttempts + (ext?.extraAttempts ?? 0) - attemptsUsed),
        gradingMethod: a.gradingMethod,
        availability: avail.code,
        availabilityMessage: avail.message,
        windowClosed: avail.code === "closed",
        notAssignedToMe: avail.code === "group",
        resultsPublished: a.resultsPublished,
        resultsPublishedAt: a.resultsPublishedAt ?? null,
        myScore: scoreVisible ? (latest?.score ?? null) : null,
        myGrade: scoreVisible
          ? aggregateAttempts(attempts, a.gradingMethod as GradingMethod)
          : null,
        hasExtension: !!ext,
        isQuiz: a.builderType === "QUIZ",
      };
    }),
  );
  res.json(results.filter((r) => !r.notAssignedToMe));
});

// A10 (STU013) — the student's examination calendar.
examsRouter.get("/calendar/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    select: { id: true },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const { assessments } = await loadStudentAssessments(student.id);
  const subs = await prisma.submission.findMany({
    where: { studentUserId: req.user!.id, assessmentId: { in: assessments.map((a) => a.id) } },
    select: { assessmentId: true },
  });
  const attempted = new Set(subs.map((x) => x.assessmentId!).filter(Boolean));
  res.json(buildExamCalendar(assessments, attempted, new Date()));
});

// GET /exams/assessments/:id/take — opens (or RESUMES) the student's attempt and returns the questions with the answer key stripped out.
examsRouter.get(
  "/assessments/:id/take",
  requireAuth,
  h(async (req, res) => {
    {
      const denied = await paperAccessProblem(req.user!, req.params.id, {
        candidate: true,
        ip: req.ip,
      });
      if (denied) return res.status(403).json({ message: denied, code: "PAPER_RESTRICTED" });
    } // A32 EXM025
    {
      const idBlock = await identityBlock(req.params.id, req.user!.id);
      if (idBlock)
        return res.status(403).json({ message: idBlock, code: "IDENTITY_NOT_CONFIRMED" });
    } // A33 EXM021
    {
      const notEligible = await eligibilityBlock(req.user!.id, req.params.id);
      if (notEligible) return res.status(403).json({ message: notEligible, code: "NOT_ELIGIBLE" });
    } // A33 EXM004 (enrolment, attendance, identity, fees, attempts)
    {
      const low = await examAttendanceBlock(req.user!.id, req.params.id);
      if (low) return res.status(403).json({ message: low, code: "ATTENDANCE_TOO_LOW" });
    } // A32 ATT023
    const { session, deadline, facts } = await openAttempt(req.user!, req.params.id, metaOf(req));
    await logExamAccess({
      assessmentId: req.params.id,
      userId: req.user!.id,
      kind: "paper_open",
      ip: req.ip,
    }); // A32 EXM019
    const assessment = facts.assessment;
    const quiz = await resolveQuizQuestions(assessment, assessment.course.unitId, {
      seed: req.user!.id,
    });
    const draft = await prisma.quizAttemptDraft.findUnique({
      where: {
        assessmentId_studentUserId: { assessmentId: assessment.id, studentUserId: req.user!.id },
      },
    });
    res.json({
      assessment: {
        id: assessment.id,
        title: assessment.title,
        type: assessment.type,
        totalMarks: assessment.totalMarks,
        durationMinutes: assessment.durationMinutes,
        instructions: assessment.instructions,
        unitTitle: assessment.course.unit.title,
        questionsPerPage: assessment.questionsPerPage,
        navigationMode: assessment.navigationMode,
      },
      draft:
        draft && draft.updatedAt >= session.startedAt
          ? { answers: draft.answers, flagged: draft.flagged, currentIndex: draft.currentIndex }
          : null,
      sessionId: session.id,
      startedAt: session.startedAt,
      deadline,
      extraMinutes: facts.extraMinutes,
      accessibility: await settingsForSitting(req.user!.id, assessment.id), // A34 QUIZ054
      questions: quiz.questions.map((q) => toStudentQuestion(q, req.user!.id)), // correctAnswer/explanation/config keys never sent to the client taking the exam
    });
  }),
);

// ================================================================================================= submitting answers (EXM015)
const answersSchema = z.object({
  assessmentId: z.string(),
  responses: z
    .array(z.object({ questionId: z.string(), answerGiven: z.string().max(20000) }))
    .min(1),
});

async function submitAnswers(
  req: AuthedRequest,
  res: any,
  assessmentId: string,
  rawResponses: { questionId: string; answerGiven: string }[],
) {
  const { f, priorAttempts } = await prepareAnswerSubmission(req.user!, assessmentId);
  const assessment = f.assessment;
  const quiz = await resolveQuizQuestions(assessment, assessment.course.unitId, {
    seed: req.user!.id,
  });
  const known = new Set(quiz.questions.map((q) => q.id));
  if (rawResponses.some((r) => !known.has(r.questionId)))
    return res
      .status(400)
      .json({ message: "Your answers include a question that isn't part of this assessment." });
  const responses = [...new Map(rawResponses.map((r) => [r.questionId, r] as const)).values()]; // the last answer to a question wins
  const engineQs: (EngineQuestion & { prompt: string })[] = quiz.questions.map((q) => ({
    id: q.id,
    type: q.type,
    marks: q.marks,
    correctAnswer: q.correctAnswer,
    options: q.options,
    config: q.config,
    topic: q.topic,
    difficulty: q.difficulty,
    prompt: q.prompt,
  }));
  const result = scoreQuizV2(engineQs, responses, assessment.totalMarks);
  const outcomeById = new Map(result.perQuestion.map((o) => [o.questionId, o]));
  // a hand-marked question the student skipped is worth zero (otherwise the attempt would wait for a marker for ever)
  const answeredIds = new Set(
    responses
      .filter(
        (r) => r.answerGiven.trim() !== "" && r.answerGiven !== "[]" && r.answerGiven !== "{}",
      )
      .map((r) => r.questionId),
  );
  const settled = settleBlankManual(result, engineQs, answeredIds);
  const finalScore = result.score ?? settled.score;
  for (const id of new Set(settled.blankIds))
    outcomeById.set(id, {
      ...outcomeById.get(id)!,
      isCorrect: false,
      partial: false,
      marksAwarded: 0,
      needsManual: false,
    });

  const submission = await prisma.$transaction(async (tx) => {
    const created = await tx.submission.create({
      data: {
        assessmentId: assessment.id,
        studentUserId: req.user!.id,
        ...(finalScore !== null ? { score: finalScore, gradedAt: new Date() } : {}),
      },
    }); // gradedById null — system-scored
    await tx.questionResponse.createMany({
      data: responses.map((r) => {
        const o = outcomeById.get(r.questionId);
        return {
          submissionId: created.id,
          questionId: r.questionId,
          answerGiven: r.answerGiven,
          isCorrect: o?.isCorrect ?? null,
          marksAwarded: o?.marksAwarded ?? null,
        };
      }),
    });
    await tx.examSession.update({
      where: {
        assessmentId_studentUserId: { assessmentId: assessment.id, studentUserId: req.user!.id },
      },
      data: { endedAt: new Date() },
    });
    await tx.quizAttemptDraft.deleteMany({
      where: { assessmentId: assessment.id, studentUserId: req.user!.id },
    });
    return created;
  });
  void attemptAudit(req.user!.id, "quiz.attempt.submit", assessment.id, {
    submissionId: submission.id,
    attemptNumber: priorAttempts + 1,
    answered: answeredIds.size,
    questions: quiz.questions.length,
    awaitingMarking: finalScore === null,
  });

  const now = new Date();
  const closesAt = quizClosesAt(assessment);
  const vis = {
    resultVisibility: assessment.resultVisibility,
    markingMode: assessment.markingMode,
    resultsPublished: assessment.resultsPublished,
    answerKeyReleaseAt: assessment.answerKeyReleaseAt,
    closesAt,
  };
  const rv = await reviewVisibility(assessment, now); // A34 QUIZ038/044: an explicit review policy can only tighten what the older visibility settings allow
  const diag = await diagnosticConfig(assessment.id); // A34 QUIZ010
  const showScore =
    (canSeeScore(vis, now) ||
      (assessment.builderType !== "QUIZ" &&
        assessment.resultVisibility === "IMMEDIATE" &&
        assessment.markingMode === "IMMEDIATE")) &&
    rv.score;
  const visibleScore = showScore ? finalScore : null;
  const passed =
    showScore && !diag
      ? passedQuiz(finalScore, assessment.totalMarks, assessment.passMarkPercent)
      : null; // a diagnostic quiz has no pass/fail
  const keyVisible =
    quiz.linked && canSeeAnswerKey(vis, now, assessment.showFeedbackAfterSubmit) && rv.answers;
  const review = keyVisible
    ? buildReviewItems(
        engineQs.map((q, i) => ({ ...q, explanation: quiz.questions[i].explanation })),
        new Map(
          result.perQuestion.map((o) => {
            const oo = outcomeById.get(o.questionId) ?? o;
            return [
              o.questionId,
              { isCorrect: oo.isCorrect, partial: oo.partial, marksAwarded: oo.marksAwarded },
            ] as const;
          }),
        ),
        new Map(responses.map((r) => [r.questionId, r.answerGiven])),
      )
    : null;
  const reviewOut = redactReview(review, rv); // A34 QUIZ044
  const gradeBand = showScore && !diag ? await gradeBandFor(assessment, finalScore) : null; // A34 QUIZ046
  const diagnostic = diag
    ? await recordDiagnosticAttempt({
        assessmentId: assessment.id,
        studentUserId: req.user!.id,
        submissionId: submission.id,
        rows: result.perQuestion.map((o) => {
          const oo = outcomeById.get(o.questionId) ?? o;
          return { questionId: o.questionId, maxMarks: o.maxMarks, marksAwarded: oo.marksAwarded };
        }),
      })
    : null; // A34 QUIZ010
  const survey = await surveyAfterSubmit(assessment.id, req.user!.id); // A35 FDB007: optional feedback form offered right after submitting
  return res.status(201).json({
    gradeBand,
    diagnostic,
    reviewNote: rv.reason,
    survey,
    submission: { ...submission, score: visibleScore },
    autoMarked: finalScore !== null,
    correctCount: showScore && finalScore !== null ? result.correctCount : null,
    totalQuestions: quiz.questions.length,
    score: visibleScore,
    provisionalScore: showScore && finalScore === null ? result.autoMarksScaled : null,
    scoreWithheld: !showScore,
    withheldReason: showScore
      ? null
      : assessment.markingMode === "DEFERRED"
        ? "Your trainer releases results after marking."
        : assessment.resultVisibility === "AFTER_CLOSE"
          ? "Results appear once the quiz closes."
          : "Results are not shown for this quiz.",
    totalMarks: assessment.totalMarks,
    passMarkPercent: diag ? null : assessment.passMarkPercent,
    passed,
    review: reviewOut,
  });
}

examsRouter.post(
  "/submissions/answers",
  requireAuth,
  h(async (req, res) => {
    const parsed = answersSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Provide at least one answer." });
    await submitAnswers(req, res, parsed.data.assessmentId, parsed.data.responses);
  }),
);

examsRouter.post(
  "/submissions/mcq",
  requireAuth,
  h(async (req, res) => {
    const parsed = mcqSubmitSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid MCQ submission." });
    await submitAnswers(req, res, parsed.data.assessmentId, parsed.data.responses);
  }),
);

// ================================================================================================= amendments (EXM033, RG026)
// A request/approval workflow, never a silent score edit: the requester and the approver are different people, and only approval changes Submission.score.
const amendmentRequestSchema = z.object({
  submissionId: z.string(),
  proposedScore: z.number().min(0),
  reason: z.string().min(5).max(1000),
});

examsRouter.post(
  "/amendments",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const parsed = amendmentRequestSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Give a proposed score and a reason (min 5 characters)." });
    const submission = await prisma.submission.findUnique({
      where: { id: parsed.data.submissionId },
    });
    if (!submission) return res.status(404).json({ message: "Submission not found." });
    const target = submission.assessmentId
      ? await prisma.assessment.findUnique({
          where: { id: submission.assessmentId },
          select: { totalMarks: true, courseId: true },
        })
      : null;
    if (
      req.user!.role === "TRAINER" &&
      (!target || !(await canTeachCourse(req.user!, target.courseId)))
    )
      return res
        .status(403)
        .json({ message: "You can only request amendments for courses you teach." });
    const bad = markProblem(parsed.data.proposedScore, target?.totalMarks ?? null);
    if (bad) return res.status(400).json({ message: bad });
    if (submission.score !== null && parsed.data.proposedScore === submission.score)
      return res
        .status(400)
        .json({ message: "The proposed score is the same as the current score." });
    if (
      await prisma.resultsAmendmentRequest.count({
        where: { submissionId: submission.id, status: "pending" },
      })
    )
      return res
        .status(409)
        .json({ message: "An amendment for this submission is already waiting for a decision." });
    const request = await prisma.resultsAmendmentRequest.create({
      data: {
        submissionId: submission.id,
        currentScore: submission.score,
        proposedScore: round2(parsed.data.proposedScore),
        reason: parsed.data.reason,
        requestedById: req.user!.id,
      },
    });
    res.status(201).json(request);
  }),
);

examsRouter.get(
  "/amendments/pending",
  requireAuth,
  requireRole(...OFFICE),
  async (_req: AuthedRequest, res) => {
    res.json(
      await prisma.resultsAmendmentRequest.findMany({
        where: { status: "pending" },
        include: {
          submission: { include: { assessment: true, assignment: { select: { title: true } } } },
        },
        orderBy: { createdAt: "asc" },
        take: 500,
      }),
    );
  },
);

const amendmentDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  decisionNote: z.string().max(1000).optional(),
});

examsRouter.patch(
  "/amendments/:id/decide",
  requireAuth,
  requireRole(...OFFICE),
  h(async (req, res) => {
    const { finalizeCourseResults } = await import("../lib/results-processing.js");
    const parsed = amendmentDecisionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Choose approved or rejected." });
    const request = await prisma.resultsAmendmentRequest.findUnique({
      where: { id: req.params.id },
    });
    if (!request) return res.status(404).json({ message: "Amendment request not found." });
    if (request.status !== "pending")
      return res.status(409).json({ message: "This request was already decided." });
    if (request.requestedById === req.user!.id)
      return res
        .status(403)
        .json({ message: "The requester cannot also approve their own amendment." });
    const updated = await prisma.resultsAmendmentRequest.update({
      where: { id: req.params.id },
      data: {
        status: parsed.data.decision,
        decidedById: req.user!.id,
        decidedAt: new Date(),
        decisionNote: parsed.data.decisionNote,
      },
    });
    if (parsed.data.decision === "approved") {
      await prisma.submission.update({
        where: { id: request.submissionId },
        data: { score: request.proposedScore, gradedById: req.user!.id, gradedAt: new Date() },
      });
      await prisma.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "RESULTS_AMENDMENT_APPROVED",
          entityType: "Submission",
          entityId: request.submissionId,
          metadata: {
            from: request.currentScore,
            to: request.proposedScore,
            reason: request.reason,
          },
        },
      });
      // the amended mark has to reach the student's final grade: recompute just this student if the unit is already finalized
      try {
        const sub = await prisma.submission.findUnique({
          where: { id: request.submissionId },
          select: {
            studentUserId: true,
            assessment: { select: { courseId: true } },
            assignment: { select: { courseId: true } },
          },
        });
        const courseId = sub?.assessment?.courseId ?? sub?.assignment?.courseId;
        if (sub && courseId)
          return res.json({
            ...updated,
            resultsProcessing: await finalizeCourseResults(courseId, {
              force: true,
              onlyStudentUserIds: [sub.studentUserId],
            }),
          });
      } catch (err) {
        console.error("Amendment approved but the final grade could not be recomputed:", err);
      }
    }
    res.json(updated);
  }),
);

// ================================================================================================= results approval (EXM030, TP032)
examsRouter.patch(
  "/assessments/:id/submit-for-approval",
  requireAuth,
  requireRole("TRAINER", "SUPER_ADMIN"),
  h(async (req, res) => {
    const out = await submitForApproval(req.user!, req.params.id);
    res.json({ ...out.assessment, warnings: out.warnings });
  }),
);

examsRouter.get(
  "/assessments/pending-approval",
  requireAuth,
  requireRole(...OFFICE),
  async (_req: AuthedRequest, res) => {
    // both stages of the queue — resultsApprovedAt tells the caller whether an item awaits approval or is approved and ready to publish
    res.json(
      await prisma.assessment.findMany({
        where: { resultsSubmittedForApprovalAt: { not: null }, resultsPublished: false },
        include: { course: { select: { title: true } } },
        orderBy: { resultsSubmittedForApprovalAt: "asc" },
        take: 500,
      }),
    );
  },
);

const approvalDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().max(1000).optional(),
});

examsRouter.patch(
  "/assessments/:id/approve-results",
  requireAuth,
  requireRole(...OFFICE),
  h(async (req, res) => {
    const parsed = approvalDecisionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Choose approved or rejected." });
    const out = await decideResults(
      req.user!,
      req.params.id,
      parsed.data.decision,
      parsed.data.note,
    );
    res.json({
      ...out.assessment,
      resultsProcessing: out.resultsProcessing,
      warnings: out.warnings,
    });
  }),
);

// ================================================================================================= calendar (EXM001)
// Staff view of scheduled assessments: trainers see their own courses, oversight roles see all. Drafts are shown to staff only.
examsRouter.get(
  "/calendar",
  requireAuth,
  requireRole(...STAFF, "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER", "REGISTRAR"),
  async (req: AuthedRequest, res) => {
    let where: Record<string, unknown> = { scheduledAt: { not: null } };
    if (req.user!.role === "TRAINER") {
      const trainer = await prisma.trainer.findUnique({
        where: { userId: req.user!.id },
        select: { id: true },
      });
      where = {
        ...where,
        course: {
          OR: [
            { trainerId: trainer?.id ?? "none" },
            { coTrainers: { some: { trainerId: trainer?.id ?? "none" } } },
          ],
        },
      };
    }
    const assessments = await prisma.assessment.findMany({
      where,
      include: { course: { select: { title: true } } },
      orderBy: { scheduledAt: "asc" },
      take: 1000,
    });
    res.json(
      assessments.map((a) => ({
        id: a.id,
        title: a.title,
        courseTitle: a.course.title,
        type: a.type,
        scheduledAt: a.scheduledAt,
        durationMinutes: a.durationMinutes,
        isDraft: a.isDraft,
      })),
    );
  },
);

// ================================================================================================= oral assessment (EX035)
const oralSessionSchema = z.object({
  assessmentId: z.string(),
  studentUserId: z.string(),
  score: z.number().min(0).optional(),
  notes: z.string().max(5000).optional(),
});

examsRouter.post(
  "/oral-sessions",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    const parsed = oralSessionSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide assessmentId and studentUserId." });
    const a = await staffAssessment(req.user!, parsed.data.assessmentId, "teach");
    const gate = await assessmentGate(req.user!, a.id);
    if (!gate.ok) return res.status(gate.status).json({ message: gate.message, code: gate.code });
    if (!(await isEnrolledInCourse(parsed.data.studentUserId, a.courseId)))
      return res
        .status(400)
        .json({ message: "That student is not enrolled in this assessment's course." });
    const bad =
      parsed.data.score === undefined ? null : markProblem(parsed.data.score, a.totalMarks);
    if (bad) return res.status(400).json({ message: bad });
    res
      .status(201)
      .json(
        await prisma.oralAssessmentSession.create({
          data: { ...parsed.data, examinerId: req.user!.id },
        }),
      );
  }),
);

examsRouter.get(
  "/oral-sessions/:assessmentId",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    await staffAssessment(req.user!, req.params.assessmentId, "view");
    res.json(
      await prisma.oralAssessmentSession.findMany({
        where: { assessmentId: req.params.assessmentId },
        orderBy: { recordedAt: "desc" },
      }),
    );
  }),
);

// ================================================================================================= external moderation (EX025)
// A18 (IAM008, EXT007, EXT011): these three routes keep their paths, but an examiner now needs an active appointment that
// covers the assessment's course (lib/examiner-service.ts). Before, any examiner could review any assessment, and a
// recorded outcome could be flipped at will.
examsRouter.post(
  "/external-moderation",
  requireAuth,
  requireRole("EXTERNAL_EXAMINER"),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        assessmentId: z.string(),
        comments: z.string().min(2).max(5000),
        outcome: z.enum(["approved", "changes_requested"]).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide assessmentId and comments." });
    res
      .status(201)
      .json(await submitExaminerFeedback({ id: req.user!.id, role: req.user!.role }, parsed.data));
  },
);

examsRouter.patch(
  "/external-moderation/:id/outcome",
  requireAuth,
  requireRole("EXTERNAL_EXAMINER"),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        outcome: z.enum(["approved", "changes_requested"]),
        comments: z.string().max(5000).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid outcome." });
    res.json(
      await recordExaminerOutcome(
        { id: req.user!.id, role: req.user!.role },
        req.params.id,
        parsed.data,
      ),
    );
  },
);

examsRouter.get(
  "/external-moderation/:assessmentId",
  requireAuth,
  requireRole(
    "EXTERNAL_EXAMINER",
    "EXAMINATION_OFFICER",
    "REGISTRAR",
    "QA_OFFICER",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "AUDITOR",
    "SUPER_ADMIN",
  ),
  async (req: AuthedRequest, res) => {
    res.json(
      await examinerReviewsFor({ id: req.user!.id, role: req.user!.role }, req.params.assessmentId),
    );
  },
);

// ================================================================================================= practical scoring (EX034)
const practicalScoreSchema = z.object({
  studentUserId: z.string(),
  criteria: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        maxMarks: z.number().positive().max(1000),
        score: z.number().min(0),
      }),
    )
    .min(1)
    .max(50),
  feedback: z.string().max(5000).optional(),
});

examsRouter.post(
  "/assessments/:id/practical-score",
  requireAuth,
  requireRole("TRAINER", "SUPER_ADMIN"),
  h(async (req, res) => {
    const assessment = await prisma.assessment.findUnique({ where: { id: req.params.id } });
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    if (assessment.type !== "PRACTICAL")
      return res.status(400).json({ message: "This endpoint is for PRACTICAL assessments only." });
    const gate = await assessmentGate(req.user!, assessment.id);
    if (!gate.ok) return res.status(gate.status).json({ message: gate.message, code: gate.code });
    const parsed = practicalScoreSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide studentUserId and scored criteria." });
    const { studentUserId, criteria, feedback } = parsed.data;
    const over = criteria.find((c) => c.score > c.maxMarks);
    if (over)
      return res
        .status(400)
        .json({ message: `"${over.name}" is out of ${over.maxMarks} marks, not ${over.score}.` });
    if (!(await isEnrolledInCourse(studentUserId, assessment.courseId)))
      return res
        .status(400)
        .json({ message: "That student is not enrolled in this assessment's course." });
    const maxTotal = criteria.reduce((sum, c) => sum + c.maxMarks, 0);
    const scoredTotal = criteria.reduce((sum, c) => sum + c.score, 0);
    const score = maxTotal > 0 ? round2((scoredTotal / maxTotal) * assessment.totalMarks) : 0; // normalised to the assessment's own scale
    const existing = await prisma.submission.findFirst({
      where: { assessmentId: assessment.id, studentUserId },
    });
    const submission = existing
      ? await prisma.submission.update({
          where: { id: existing.id },
          data: {
            score,
            criteriaScores: criteria,
            feedback,
            gradedById: req.user!.id,
            gradedAt: new Date(),
          },
        })
      : await prisma.submission.create({
          data: {
            assessmentId: assessment.id,
            studentUserId,
            score,
            criteriaScores: criteria,
            feedback,
            gradedById: req.user!.id,
            gradedAt: new Date(),
          },
        });
    res.status(201).json(submission);
  }),
);

examsRouter.get(
  "/assessments/:id/practical-scores",
  requireAuth,
  requireRole(...STAFF),
  h(async (req, res) => {
    await staffAssessment(req.user!, req.params.id, "view");
    res.json(
      await prisma.submission.findMany({
        where: { assessmentId: req.params.id },
        orderBy: { gradedAt: "desc" },
      }),
    );
  }),
);

// ================================================================================================= admit cards (EX014)
// A printable/emailable card carrying the student's own uploaded photo, a signed document ID and a QR code, for an invigilator to check by eye. No automated face match is performed anywhere.
async function issueAdmitCard(assessmentId: string, studentId: string) {
  const existing = await prisma.examAdmitCard.findUnique({
    where: { assessmentId_studentId: { assessmentId, studentId } },
  });
  if (existing) return existing;
  const student = await prisma.student.findUnique({ where: { id: studentId } });
  if (!student) throw new Error("Student not found.");
  const documentId = generateDocumentId("ADMIT");
  const signedHash = signDocument({
    assessmentId,
    studentNumber: student.studentNumber,
    fullName: student.fullName,
    issuedAt: new Date().toISOString(),
  });
  const base = (process.env.PUBLIC_BASE_URL ?? process.env.FRONTEND_ORIGIN ?? "").replace(
    /\/+$/,
    "",
  );
  return prisma.examAdmitCard.create({
    data: {
      assessmentId,
      studentId,
      photoDataUrl: student.photoDataUrl ?? null,
      documentId,
      signedHash,
      verificationUrl: `${base}/verify-admit-card/${documentId}`,
    },
  });
}

examsRouter.post(
  "/assessments/:id/admit-card/mine",
  requireAuth,
  async (req: AuthedRequest, res) => {
    const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
    if (!student) return res.status(404).json({ message: "No student record for this account." });
    if (!student.photoDataUrl)
      return res
        .status(400)
        .json({
          message: "Upload a profile photo first (My Profile) before generating an admit card.",
        });
    const assessment = await prisma.assessment.findUnique({
      where: { id: req.params.id },
      select: { id: true, courseId: true, isDraft: true },
    });
    if (!assessment || assessment.isDraft)
      return res.status(404).json({ message: "Assessment not found." });
    if (!(await isEnrolledInCourse(req.user!.id, assessment.courseId)))
      return res
        .status(403)
        .json({ message: "You aren't registered for this assessment's course." });
    try {
      res.status(201).json(await issueAdmitCard(assessment.id, student.id));
    } catch (err) {
      res
        .status(400)
        .json({ message: err instanceof Error ? err.message : "Could not issue admit card." });
    }
  },
);

examsRouter.get(
  "/assessments/:id/admit-card/mine",
  requireAuth,
  async (req: AuthedRequest, res) => {
    const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
    if (!student) return res.status(404).json({ message: "No student record for this account." });
    const card = await prisma.examAdmitCard.findUnique({
      where: { assessmentId_studentId: { assessmentId: req.params.id, studentId: student.id } },
    });
    if (!card)
      return res.status(404).json({ message: "No admit card issued yet for this assessment." });
    res.json(card);
  },
);

examsRouter.get(
  "/assessments/:id/admit-cards",
  requireAuth,
  requireRole(...OFFICE),
  async (req: AuthedRequest, res) => {
    res.json(
      await prisma.examAdmitCard.findMany({
        where: { assessmentId: req.params.id },
        include: { student: { select: { fullName: true, studentNumber: true } } },
        orderBy: { issuedAt: "asc" },
      }),
    );
  },
);

examsRouter.post(
  "/assessments/:id/admit-cards/generate",
  requireAuth,
  requireRole(...OFFICE),
  async (req: AuthedRequest, res) => {
    const assessment = await prisma.assessment.findUnique({
      where: { id: req.params.id },
      select: { id: true, courseId: true },
    });
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const enrollments = await prisma.enrollment.findMany({
      where: {
        status: { not: "withdrawn" },
        unit: { courses: { some: { id: assessment.courseId } } },
      },
      select: { studentId: true },
    });
    const ids = [...new Set(enrollments.map((e) => e.studentId))];
    let issued = 0,
      skippedNoPhoto = 0;
    for (const studentId of ids) {
      const s = await prisma.student.findUnique({
        where: { id: studentId },
        select: { photoDataUrl: true },
      });
      if (!s?.photoDataUrl) {
        skippedNoPhoto++;
        continue;
      }
      await issueAdmitCard(assessment.id, studentId);
      issued++;
    }
    res.json({ issued, skippedNoPhoto, totalEnrolled: ids.length });
  },
);

// Public — an invigilator scans the QR code: only what is needed to check the card is genuine (no contact details, no grades, no photo).
examsRouter.get("/admit-cards/verify/:documentId", async (req, res) => {
  const card = await prisma.examAdmitCard.findUnique({
    where: { documentId: req.params.documentId },
    include: {
      student: { select: { fullName: true, studentNumber: true } },
      assessment: { select: { title: true, scheduledAt: true } },
    },
  });
  if (!card)
    return res.status(404).json({ valid: false, message: "No admit card found with that ID." });
  res.json({
    valid: true,
    studentName: card.student.fullName,
    studentNumber: card.student.studentNumber,
    assessmentTitle: card.assessment.title,
    scheduledAt: card.assessment.scheduledAt,
    issuedAt: card.issuedAt,
  });
});

void ExamError;
void loadSitFacts;
