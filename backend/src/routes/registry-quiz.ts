// A34 QUIZ004,010,013,025,029,032,038,044,046,049,050,054,057 — staff endpoints, mounted at /api/registry-quiz. Learner endpoints live in routes/quiz-attempts.ts.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, TEACH, OVERSIGHT } from "./a33-route-kit.js";
import {
  archiveTemplate,
  createTemplate,
  instantiateTemplate,
  listTemplates,
  updateTemplate,
} from "../lib/quiz-template-service.js";
import {
  cohortDiagnostic,
  markDiagnostic,
  unmarkDiagnostic,
} from "../lib/diagnostic-quiz-service.js";
import {
  archivePool,
  checkDrawRules,
  createPool,
  listPools,
  setPoolQuestions,
} from "../lib/question-pool-service.js";
import {
  createDragDropQuestion,
  dragDropItemReport,
  previewDragDropScoring,
} from "../lib/dragdrop-question-service.js";
import { createCodeQuestion, suggestForResponse } from "../lib/code-question-service.js";
import {
  createFormulaQuestion,
  previewFormula,
  versionServedTo,
} from "../lib/formula-question-service.js";
import {
  clearReviewPolicy,
  getReviewPolicy,
  myReviewRules,
  setReviewPolicy,
} from "../lib/attempt-review-policy-service.js";
import {
  previewFeedbackAt,
  releaseFeedbackNow,
  setFeedbackRelease,
} from "../lib/feedback-timing-service.js";
import { bandDistribution, boundariesFor, saveBoundaries } from "../lib/grade-boundary-service.js";
import { slowestOnQuestion, timingReport } from "../lib/time-per-question-service.js";
import {
  misconceptionsForAssessment,
  misconceptionsForUnit,
  tagMisconceptions,
} from "../lib/misconception-analysis-service.js";
import { connectionReport } from "../lib/quiz-disconnection-service.js";

export const registryQuizRouter = Router();
const SEE = [...TEACH, ...OVERSIGHT] as const;
const ddConfig = z.object({
  items: z.array(z.string().max(200)).max(12),
  targets: z.array(z.string().max(200)).max(8),
  pairs: z.array(z.object({ item: z.string().max(200), target: z.string().max(200) })).max(12),
  partialCredit: z.boolean().optional(),
});
const formulaConfig = z.object({
  expr: z.string().max(240),
  vars: z.record(
    z.object({ min: z.number().finite(), max: z.number().finite(), step: z.number().finite() }),
  ),
  tolerance: z.number().min(0).optional(),
  toleranceType: z.enum(["abs", "percent"]).optional(),
  unit: z.string().max(20).optional(),
  decimals: z.number().int().min(0).max(10).optional(),
});
const codeConfig = z.object({
  language: z.string().max(20),
  starter: z.string().max(5000).optional(),
  tests: z
    .array(
      z.object({
        name: z.string().max(80).optional(),
        input: z.string().max(2000),
        expected: z.string().max(2000),
        hidden: z.boolean().optional(),
      }),
    )
    .max(20)
    .optional(),
  staticChecks: z
    .array(
      z.object({
        pattern: z.string().max(200),
        description: z.string().max(200),
        weight: z.number().optional(),
        mustNotMatch: z.boolean().optional(),
      }),
    )
    .max(20)
    .optional(),
});
const marks = z.number().int().min(1).max(100);
// QUIZ004
ep(
  registryQuizRouter,
  "post",
  "/templates",
  TEACH,
  z.object({
    name: z.string().max(80),
    description: z.string().max(500).nullish(),
    settings: z.record(z.unknown()),
    ruleBlueprint: z.array(z.record(z.unknown())).nullish(),
    diagnostic: z.boolean().nullish(),
  }),
  ({ body, actor }) =>
    createTemplate(
      {
        name: body.name,
        description: body.description ?? null,
        settings: body.settings,
        ruleBlueprint: body.ruleBlueprint ?? undefined,
        diagnostic: body.diagnostic ?? false,
      },
      actor,
    ),
);
ep(
  registryQuizRouter,
  "put",
  "/templates/:id",
  TEACH,
  z.object({
    name: z.string().max(80).nullish(),
    description: z.string().max(500).nullish(),
    settings: z.record(z.unknown()).nullish(),
    ruleBlueprint: z.array(z.record(z.unknown())).nullish(),
    diagnostic: z.boolean().nullish(),
  }),
  ({ id, body, actor }) =>
    updateTemplate(
      id,
      {
        name: body.name ?? undefined,
        description: body.description,
        settings: body.settings ?? undefined,
        ruleBlueprint: body.ruleBlueprint ?? undefined,
        diagnostic: body.diagnostic ?? undefined,
      },
      actor,
    ),
);
ep(registryQuizRouter, "get", "/templates", TEACH, null, ({ actor }) => listTemplates(actor));
ep(registryQuizRouter, "delete", "/templates/:id", TEACH, null, ({ id, actor }) =>
  archiveTemplate(id, actor),
);
ep(
  registryQuizRouter,
  "post",
  "/templates/:id/instantiate",
  TEACH,
  z.object({
    courseId: z.string(),
    title: z.string().max(160),
    type: z.enum(["FORMATIVE_QUIZ", "CAT"]).nullish(),
    scheduledAt: date.nullish(),
  }),
  ({ id, body, actor }) =>
    instantiateTemplate(
      id,
      {
        courseId: body.courseId,
        title: body.title,
        type: body.type ?? undefined,
        scheduledAt: body.scheduledAt ?? null,
      },
      actor,
    ),
);
// QUIZ010
ep(
  registryQuizRouter,
  "put",
  "/assessments/:id/diagnostic",
  TEACH,
  z.object({ weakThreshold: z.number().int() }),
  ({ id, body, actor }) => markDiagnostic(id, body.weakThreshold, actor),
  200,
);
ep(registryQuizRouter, "delete", "/assessments/:id/diagnostic", TEACH, null, ({ id, actor }) =>
  unmarkDiagnostic(id, actor),
);
ep(registryQuizRouter, "get", "/assessments/:id/diagnostic/cohort", SEE, null, ({ id, actor }) =>
  cohortDiagnostic(id, actor),
);
// QUIZ013
ep(
  registryQuizRouter,
  "post",
  "/units/:id/pools",
  TEACH,
  z.object({ name: z.string().max(80), questionIds: z.array(z.string()).max(1000) }),
  ({ id, body, actor }) => createPool(id, body, actor),
);
ep(
  registryQuizRouter,
  "put",
  "/pools/:id/questions",
  TEACH,
  z.object({ questionIds: z.array(z.string()).max(1000) }),
  ({ id, body, actor }) => setPoolQuestions(id, body.questionIds, actor),
);
ep(registryQuizRouter, "delete", "/pools/:id", TEACH, null, ({ id, actor }) =>
  archivePool(id, actor),
);
ep(registryQuizRouter, "get", "/units/:id/pools", SEE, null, ({ id, actor }) =>
  listPools(id, actor),
);
ep(registryQuizRouter, "get", "/assessments/:id/draw-check", SEE, null, ({ id, actor }) =>
  checkDrawRules(id, actor),
);
// QUIZ025
ep(
  registryQuizRouter,
  "post",
  "/units/:id/dragdrop-questions",
  TEACH,
  z.object({
    prompt: z.string().max(4000),
    marks,
    difficulty: z.enum(["easy", "medium", "hard"]).nullish(),
    topic: z.string().max(100).nullish(),
    explanation: z.string().max(2000).nullish(),
    config: ddConfig,
  }),
  ({ id, body, actor }) =>
    createDragDropQuestion(
      id,
      {
        prompt: body.prompt,
        marks: body.marks,
        difficulty: body.difficulty ?? undefined,
        topic: body.topic ?? null,
        explanation: body.explanation ?? null,
        config: body.config,
      },
      actor,
    ),
);
ep(
  registryQuizRouter,
  "post",
  "/questions/:id/dragdrop/preview",
  TEACH,
  z.object({ answer: z.record(z.string()) }),
  ({ id, body, actor }) => previewDragDropScoring(id, body.answer, actor),
  200,
);
ep(registryQuizRouter, "get", "/questions/:id/dragdrop/report", SEE, null, ({ id, actor }) =>
  dragDropItemReport(id, actor),
);
// QUIZ029 (black)
ep(
  registryQuizRouter,
  "post",
  "/units/:id/code-questions",
  TEACH,
  z.object({
    prompt: z.string().max(4000),
    marks,
    difficulty: z.enum(["easy", "medium", "hard"]).nullish(),
    topic: z.string().max(100).nullish(),
    modelAnswer: z.string().max(5000).nullish(),
    code: codeConfig,
  }),
  ({ id, body, actor }) =>
    createCodeQuestion(
      id,
      {
        prompt: body.prompt,
        marks: body.marks,
        difficulty: body.difficulty ?? undefined,
        topic: body.topic ?? null,
        modelAnswer: body.modelAnswer ?? null,
        code: { ...body.code, tests: body.code.tests ?? [] },
      },
      actor,
    ),
);
ep(
  registryQuizRouter,
  "get",
  "/submissions/:id/code/:questionId/suggestion",
  TEACH,
  null,
  ({ req, id, actor }) => suggestForResponse(id, String(req.params.questionId), actor),
);
// QUIZ032
ep(
  registryQuizRouter,
  "post",
  "/units/:id/formula-questions",
  TEACH,
  z.object({
    prompt: z.string().max(4000),
    marks,
    difficulty: z.enum(["easy", "medium", "hard"]).nullish(),
    topic: z.string().max(100).nullish(),
    explanation: z.string().max(2000).nullish(),
    formula: formulaConfig,
  }),
  ({ id, body, actor }) =>
    createFormulaQuestion(
      id,
      {
        prompt: body.prompt,
        marks: body.marks,
        difficulty: body.difficulty ?? undefined,
        topic: body.topic ?? null,
        explanation: body.explanation ?? null,
        formula: body.formula,
      },
      actor,
    ),
);
ep(
  registryQuizRouter,
  "post",
  "/formula/preview",
  TEACH,
  z.object({
    prompt: z.string().max(4000),
    formula: formulaConfig,
    samples: z.number().int().min(1).max(10).nullish(),
  }),
  async ({ body }) =>
    previewFormula({
      prompt: body.prompt,
      formula: body.formula,
      samples: body.samples ?? undefined,
    }),
  200,
);
ep(
  registryQuizRouter,
  "get",
  "/questions/:id/formula/served/:userId",
  TEACH,
  null,
  ({ req, id, actor }) => versionServedTo(id, String(req.params.userId), actor),
);
// QUIZ038
ep(
  registryQuizRouter,
  "put",
  "/assessments/:id/review-policy",
  TEACH,
  z.object({
    showAnswers: z.enum(["never", "after_attempt", "after_close"]).nullish(),
    showScore: z.boolean().nullish(),
    showFeedback: z.boolean().nullish(),
  }),
  ({ id, body, actor }) =>
    setReviewPolicy(
      id,
      {
        showAnswers: body.showAnswers ?? undefined,
        showScore: body.showScore ?? undefined,
        showFeedback: body.showFeedback ?? undefined,
      },
      actor,
    ),
  200,
);
ep(registryQuizRouter, "get", "/assessments/:id/review-policy", SEE, null, ({ id }) =>
  getReviewPolicy(id),
);
ep(registryQuizRouter, "delete", "/assessments/:id/review-policy", TEACH, null, ({ id, actor }) =>
  clearReviewPolicy(id, actor),
);
ep(registryQuizRouter, "get", "/assessments/:id/review-rules/mine", [], null, ({ id }) =>
  myReviewRules(id),
);
// QUIZ044
ep(
  registryQuizRouter,
  "put",
  "/assessments/:id/feedback-release",
  TEACH,
  z.object({ releaseAt: date.nullable() }),
  ({ id, body, actor }) => setFeedbackRelease(id, body.releaseAt, actor),
  200,
);
ep(
  registryQuizRouter,
  "post",
  "/assessments/:id/feedback-release/now",
  TEACH,
  null,
  ({ id, actor }) => releaseFeedbackNow(id, actor),
  200,
);
ep(registryQuizRouter, "get", "/assessments/:id/feedback-preview", SEE, null, ({ id, q, actor }) =>
  previewFeedbackAt(id, q("at") ? new Date(q("at")!) : new Date(), actor),
);
// QUIZ046
ep(
  registryQuizRouter,
  "put",
  "/assessments/:id/grade-boundaries",
  TEACH,
  z.object({
    name: z.string().max(60),
    bands: z
      .array(z.object({ label: z.string().max(30), min: z.number(), max: z.number() }))
      .max(12),
  }),
  ({ id, body, actor }) => saveBoundaries({ assessmentId: id }, body, actor),
  200,
);
ep(
  registryQuizRouter,
  "put",
  "/courses/:id/grade-boundaries",
  TEACH,
  z.object({
    name: z.string().max(60),
    bands: z
      .array(z.object({ label: z.string().max(30), min: z.number(), max: z.number() }))
      .max(12),
  }),
  ({ id, body, actor }) => saveBoundaries({ courseId: id }, body, actor),
  200,
);
ep(registryQuizRouter, "get", "/assessments/:id/grade-boundaries", SEE, null, ({ id, actor }) =>
  boundariesFor(id, actor),
);
ep(
  registryQuizRouter,
  "get",
  "/assessments/:id/grade-bands/distribution",
  SEE,
  null,
  ({ id, actor }) => bandDistribution(id, actor),
);
// QUIZ049
ep(registryQuizRouter, "get", "/assessments/:id/timing", SEE, null, ({ id, actor }) =>
  timingReport(id, actor),
);
ep(
  registryQuizRouter,
  "get",
  "/assessments/:id/timing/:questionId/slowest",
  SEE,
  null,
  ({ req, id, actor }) => slowestOnQuestion(id, String(req.params.questionId), actor),
);
// QUIZ050
ep(
  registryQuizRouter,
  "put",
  "/questions/:id/misconceptions",
  TEACH,
  z.object({ tags: z.record(z.string().max(200)) }),
  ({ id, body, actor }) => tagMisconceptions(id, body.tags, actor),
  200,
);
ep(registryQuizRouter, "get", "/assessments/:id/misconceptions", SEE, null, ({ id, actor }) =>
  misconceptionsForAssessment(id, actor),
);
ep(registryQuizRouter, "get", "/units/:id/misconceptions", SEE, null, ({ id, actor }) =>
  misconceptionsForUnit(id, actor),
);
// QUIZ057
ep(registryQuizRouter, "get", "/assessments/:id/connection-report", SEE, null, ({ id, actor }) =>
  connectionReport(id, actor),
);
