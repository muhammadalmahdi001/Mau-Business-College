import { Router, type Response } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, type AuthedRequest } from "../middleware/auth.js";
import { BLOOM_LEVELS } from "../lib/curriculum-coverage.js";
import { CurriculumError } from "../lib/curriculum-coverage-db.js";
import { createBlueprint, deleteBlueprint, updateBlueprint } from "../lib/question-bank-service.js";
import {
  createOutcome,
  deleteOutcome,
  listOutcomes,
  mapQuestion,
  questionsForOutcome,
  updateOutcome,
} from "../lib/learning-outcomes-db.js";

const router = Router();

// EX004 — Learning-outcome mapping: CRUD for formal learning outcomes per unit
// and blueprint-based exam generation (EX007)

// A6b (CMP003/CMP012): validated, unit-scoped, {message} errors. Trainers act only on units they teach.
const outcomeSchema = z.object({
  code: z.string().trim().min(1),
  description: z
    .string()
    .trim()
    .min(5, "Describe what the student should be able to do (at least 5 characters).")
    .max(1000),
  level: z.enum(BLOOM_LEVELS).default("understand"),
});
const outcomePatchSchema = outcomeSchema.partial();

function fail(res: Response, err: unknown) {
  if (err instanceof CurriculumError)
    return res.status(err.status).json({ message: err.message, code: err.code });
  throw err;
}
const zmsg = (e: z.ZodError) => e.issues.map((i) => i.message).join(" ");
const WRITERS = ["TRAINER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "SUPER_ADMIN"] as const;
const READERS = [...WRITERS, "QA_OFFICER", "EXAMINATION_OFFICER"] as const;

router.post(
  "/:unitId/learning-outcomes",
  requireAuth,
  requireRole(...WRITERS),
  async (req: AuthedRequest, res) => {
    const parsed = outcomeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: zmsg(parsed.error) });
    try {
      res.status(201).json(await createOutcome(req.user!, req.params.unitId, parsed.data));
    } catch (err) {
      return fail(res, err);
    }
  },
);

router.get("/:unitId/learning-outcomes", requireAuth, async (req: AuthedRequest, res) => {
  try {
    res.json(await listOutcomes(req.user!, req.params.unitId));
  } catch (err) {
    return fail(res, err);
  }
});

router.patch(
  "/learning-outcomes/:outcomeId",
  requireAuth,
  requireRole(...WRITERS),
  async (req: AuthedRequest, res) => {
    const parsed = outcomePatchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: zmsg(parsed.error) });
    try {
      res.json(await updateOutcome(req.user!, req.params.outcomeId, parsed.data));
    } catch (err) {
      return fail(res, err);
    }
  },
);

router.delete(
  "/learning-outcomes/:outcomeId",
  requireAuth,
  requireRole(...WRITERS),
  async (req: AuthedRequest, res) => {
    try {
      res.json({
        message: "Learning outcome deleted",
        ...(await deleteOutcome(req.user!, req.params.outcomeId)),
      });
    } catch (err) {
      return fail(res, err);
    }
  },
);

// Map (or, with learningOutcomeId null, unmap) a question to a learning outcome of its own unit.
router.patch(
  "/questions/:questionId/map-outcome",
  requireAuth,
  requireRole(...WRITERS),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({ learningOutcomeId: z.string().min(1).nullable() })
      .safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Choose a learning outcome (or null to unmap)." });
    try {
      res.json(await mapQuestion(req.user!, req.params.questionId, parsed.data.learningOutcomeId));
    } catch (err) {
      return fail(res, err);
    }
  },
);

router.get(
  "/learning-outcomes/:outcomeId/questions",
  requireAuth,
  requireRole(...READERS),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await questionsForOutcome(req.user!, req.params.outcomeId));
    } catch (err) {
      return fail(res, err);
    }
  },
);

// Exam blueprints (QBN031-034). A12: validated by lib/question-bank-service.ts — counts, marks and the topic / outcome / difficulty
// distributions must agree with each other; deletion is refused once assessments were drawn from the blueprint.
const count = z.number().int().min(0).max(200);
const topicW = z.array(z.object({ topic: z.string().min(1).max(100), count: count })).max(50);
const outcomeW = z.array(z.object({ learningOutcomeId: z.string().min(1), count: count })).max(50);
const diffMix = z.object({ easy: count, medium: count, hard: count });
const blueprintSchema = z.object({
  name: z.string().trim().min(2).max(200),
  description: z.string().max(2000).nullable().optional(),
  totalMarks: z.number().int().positive().max(1000).optional(),
  durationMinutes: z.number().int().positive().max(600).optional(),
  passMarks: z.number().int().min(1).max(1000).optional(),
  rememberCount: count.optional(),
  understandCount: count.optional(),
  applyCount: count.optional(),
  analyzeCount: count.optional(),
  evaluateCount: count.optional(),
  topicWeights: topicW.nullable().optional(),
  outcomeWeights: outcomeW.nullable().optional(),
  difficultyMix: diffMix.nullable().optional(),
});

router.post(
  "/programmes/:programmeId/blueprints",
  requireAuth,
  requireRole("EXAMINATION_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const p = blueprintSchema.safeParse(req.body);
    if (!p.success)
      return res.status(400).json({ message: p.error.issues[0]?.message ?? "Invalid blueprint." });
    try {
      res
        .status(201)
        .json(await createBlueprint(req.user!, req.params.programmeId, p.data as never));
    } catch (err) {
      return fail(res, err);
    }
  },
);

router.get(
  "/programmes/:programmeId/blueprints",
  requireAuth,
  requireRole(
    "EXAMINATION_OFFICER",
    "SUPER_ADMIN",
    "TRAINER",
    "QA_OFFICER",
    "PROGRAMME_COORDINATOR",
    "DEPARTMENT_HEAD",
  ),
  async (req, res) => {
    res.json(
      await prisma.examBlueprint.findMany({
        where: { programmeId: req.params.programmeId },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
    );
  },
);

router.patch(
  "/blueprints/:blueprintId",
  requireAuth,
  requireRole("EXAMINATION_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const p = blueprintSchema.partial().safeParse(req.body);
    if (!p.success)
      return res.status(400).json({ message: p.error.issues[0]?.message ?? "Invalid blueprint." });
    try {
      res.json(await updateBlueprint(req.user!, req.params.blueprintId, p.data as never));
    } catch (err) {
      return fail(res, err);
    }
  },
);

router.delete(
  "/blueprints/:blueprintId",
  requireAuth,
  requireRole("EXAMINATION_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    try {
      await deleteBlueprint(req.user!, req.params.blueprintId);
      res.json({ message: "Blueprint deleted" });
    } catch (err) {
      return fail(res, err);
    }
  },
);

export default router;
