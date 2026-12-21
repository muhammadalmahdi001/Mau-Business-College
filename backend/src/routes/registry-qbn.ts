// A33 QBN010,014,015,016,019,020,021,022,025,026,027,028,030,035 — mounted at /api/registry-qbn.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, OFFICE, OVERSIGHT, sendError } from "./a33-route-kit.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { mostReused, reuseFor } from "../lib/question-reuse-tracking-service.js";
import { exposureFor, overexposed } from "../lib/question-exposure-tracking-service.js";
import { itemAnalysis, weakItems } from "../lib/question-discrimination-service.js";
import { distractorAnalysis } from "../lib/question-distractor-service.js";
import {
  duplicateClusters,
  similarQuestions,
} from "../lib/question-duplicate-detection-service.js";
import {
  assignReviewer,
  decideReview,
  myReviewQueue,
  reviewsForQuestion,
} from "../lib/question-reviewer-assignment-service.js";
import {
  fairnessConcerns,
  latestFairnessReview,
  recordFairnessReview,
} from "../lib/question-fairness-review-service.js";
import {
  accessibilityConcerns,
  latestAccessibilityReview,
  recordAccessibilityReview,
} from "../lib/question-accessibility-review-service.js";
import {
  importColumnGuide,
  importTemplate,
  validateImport,
} from "../lib/question-import-template-service.js";
import { bulkCreateQuestions } from "../lib/question-bulk-creation-service.js";
import { exportBank, exportFormats } from "../lib/question-export-service.js";
import { bulkEditQuestions } from "../lib/question-bulk-edit-service.js";
import {
  grantBankAccess,
  listBankAccess,
  revokeBankAccess,
} from "../lib/question-bank-access-service.js";
import { validateCoverage } from "../lib/exam-coverage-validation-service.js";

export const registryQbnRouter = Router();
const BANK = [...OFFICE, "EXAMINATION_OFFICER", "TRAINER", "PROGRAMME_COORDINATOR"] as const;
const SEE = [...BANK, ...OVERSIGHT] as const;
const REVIEW = [...BANK, "QA_OFFICER", "EXTERNAL_EXAMINER", "DEPARTMENT_HEAD"] as const;
ep(registryQbnRouter, "get", "/questions/:id/reuse", SEE, null, async ({ id }) => reuseFor(id));
ep(registryQbnRouter, "get", "/units/:id/most-reused", SEE, null, async ({ id }) => mostReused(id));
ep(registryQbnRouter, "get", "/questions/:id/exposure", SEE, null, async ({ id }) =>
  exposureFor(id),
);
ep(registryQbnRouter, "get", "/units/:id/overexposed", SEE, null, async ({ id }) =>
  overexposed(id),
);
ep(registryQbnRouter, "get", "/questions/:id/item-analysis", SEE, null, async ({ id }) =>
  itemAnalysis(id),
);
ep(registryQbnRouter, "get", "/units/:id/weak-items", SEE, null, async ({ id }) => weakItems(id));
ep(registryQbnRouter, "get", "/questions/:id/distractors", SEE, null, async ({ id }) =>
  distractorAnalysis(id),
);
ep(
  registryQbnRouter,
  "post",
  "/units/:id/similar",
  BANK,
  z.object({ prompt: z.string().max(4000), threshold: z.number().min(0.3).max(1).optional() }),
  async ({ id, body }) => similarQuestions(id, body.prompt, body.threshold ?? 0.8),
  200,
);
ep(registryQbnRouter, "get", "/units/:id/duplicates", SEE, null, async ({ id }) =>
  duplicateClusters(id),
);
ep(
  registryQbnRouter,
  "post",
  "/questions/:id/reviewers",
  [...OFFICE, "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"],
  z.object({ reviewerId: z.string(), dueAt: date.nullish() }),
  async ({ id, body, actor }) => assignReviewer(id, body.reviewerId, body.dueAt ?? null, actor.id),
);
ep(registryQbnRouter, "get", "/questions/:id/reviewers", SEE, null, async ({ id }) =>
  reviewsForQuestion(id),
);
ep(registryQbnRouter, "get", "/reviews/mine", REVIEW, null, async ({ actor }) =>
  myReviewQueue(actor.id),
);
ep(
  registryQbnRouter,
  "post",
  "/reviews/:id/decide",
  REVIEW,
  z.object({ outcome: z.string(), note: z.string().max(1000).nullish() }),
  async ({ id, body, actor }) => decideReview(id, body.outcome, body.note ?? null, actor.id),
  200,
);
const checklist = z.object({
  checklist: z.record(z.boolean()),
  note: z.string().max(1000).nullish(),
});
ep(
  registryQbnRouter,
  "post",
  "/questions/:id/fairness-review",
  REVIEW,
  checklist,
  async ({ id, body, actor }) => recordFairnessReview(id, body, actor.id),
);
ep(registryQbnRouter, "get", "/questions/:id/fairness-review", SEE, null, async ({ id }) =>
  latestFairnessReview(id),
);
ep(registryQbnRouter, "get", "/units/:id/fairness-concerns", SEE, null, async ({ id }) =>
  fairnessConcerns(id),
);
ep(
  registryQbnRouter,
  "post",
  "/questions/:id/accessibility-review",
  REVIEW,
  checklist,
  async ({ id, body, actor }) => recordAccessibilityReview(id, body, actor.id),
);
ep(registryQbnRouter, "get", "/questions/:id/accessibility-review", SEE, null, async ({ id }) =>
  latestAccessibilityReview(id),
);
ep(registryQbnRouter, "get", "/units/:id/accessibility-concerns", SEE, null, async ({ id }) =>
  accessibilityConcerns(id),
);
ep(registryQbnRouter, "get", "/import/guide", BANK, null, async () => importColumnGuide());
registryQbnRouter.get(
  "/import/template.csv",
  requireAuth,
  requireRole(...(BANK as unknown as never[])),
  (_req, res) => {
    res.setHeader("Content-Disposition", 'attachment; filename="question-import-template.csv"');
    res.type("text/csv").send(importTemplate().csv);
  },
);
ep(
  registryQbnRouter,
  "post",
  "/import/validate",
  BANK,
  z.object({ csv: z.string().max(2_000_000) }),
  async ({ body }) => validateImport(body.csv),
  200,
);
ep(
  registryQbnRouter,
  "post",
  "/units/:id/bulk-create",
  BANK,
  z.object({ csv: z.string().max(2_000_000) }),
  async ({ id, body, actor }) => bulkCreateQuestions(id, body.csv, actor),
);
ep(registryQbnRouter, "get", "/export/formats", SEE, null, async () => exportFormats());
registryQbnRouter.get(
  "/units/:id/export",
  requireAuth,
  requireRole(...(SEE as unknown as never[])),
  async (req: any, res) => {
    try {
      const r = await exportBank(
        req.params.id,
        String(req.query.format ?? "csv"),
        {
          includeUnapproved: req.query.includeUnapproved === "1",
          tag: req.query.tag ? String(req.query.tag) : undefined,
          topic: req.query.topic ? String(req.query.topic) : undefined,
        },
        { id: req.user.id, role: req.user.role },
      );
      res.setHeader("Content-Disposition", `attachment; filename="${r.filename}"`);
      res.type(r.contentType).send(r.body);
    } catch (e) {
      sendError(res, e);
    }
  },
);
ep(
  registryQbnRouter,
  "post",
  "/units/:id/bulk-edit",
  BANK,
  z.object({
    ids: z.array(z.string()).min(1).max(200),
    difficulty: z.string().optional(),
    topic: z.string().max(80).nullish(),
    marks: z.number().optional(),
    addTags: z.array(z.string()).max(20).optional(),
    removeTags: z.array(z.string()).max(20).optional(),
  }),
  async ({ id, body, actor }) => {
    const { ids, ...change } = body;
    return bulkEditQuestions(id, ids, change as never, actor);
  },
  200,
);
ep(registryQbnRouter, "get", "/units/:id/access", SEE, null, async ({ id }) => listBankAccess(id));
ep(
  registryQbnRouter,
  "post",
  "/units/:id/access",
  [...OFFICE, "EXAMINATION_OFFICER"],
  z.object({ userId: z.string(), level: z.string() }),
  async ({ id, body, actor }) => grantBankAccess(id, body.userId, body.level, actor.id),
);
ep(
  registryQbnRouter,
  "post",
  "/access/:id/revoke",
  [...OFFICE, "EXAMINATION_OFFICER"],
  null,
  async ({ id, actor }) => revokeBankAccess(id, actor.id),
  200,
);
ep(registryQbnRouter, "get", "/assessments/:id/coverage", SEE, null, async ({ id, q }) =>
  validateCoverage(id, q("minShare") ? Number(q("minShare")) : 5),
);
