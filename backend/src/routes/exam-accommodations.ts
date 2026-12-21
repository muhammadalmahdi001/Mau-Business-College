import { Router, Response } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  grantAccommodation,
  listAccommodations,
  revokeAccommodation,
  sendServiceError,
} from "../lib/exam-service.js";
import {
  CbaError,
  assessCandidate,
  attemptsFor,
  candidateEvidence,
  evidencePortfolio,
  assessmentProgramme,
  getChecklist,
  historyFor,
  myPracticalResults,
  myPracticalRubrics,
  portfolioForStaff,
  saveChecklist,
  studentIdForUser,
} from "../lib/cba-service.js"; // A16

const router = Router();

// EX018 — exam-specific accessibility accommodations.
// Only the assessment's own trainer, or oversight staff, may grant one —
// same rule as everywhere else a trainer acts on their own course's
// assessments (see canTeachCourse in lib/course-access.ts).

const accommodationSchema = z.object({
  studentUserId: z.string().min(1),
  extraTimeMinutes: z.number().int().min(0).max(600),
  notes: z.string().max(2000).optional(),
});

const STAFF = ["TRAINER", "EXAMINATION_OFFICER", "SUPER_ADMIN"] as const;

// A12: all three accommodation routes go through lib/exam-service.ts (enrolment check, results-lock, audit, scoping).
router.post(
  "/assessments/:assessmentId/accommodations",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res: Response, next) => {
    const parsed = accommodationSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Provide studentUserId and extraTimeMinutes (0-600)." });
    try {
      res
        .status(201)
        .json(await grantAccommodation(req.user!, req.params.assessmentId, parsed.data));
    } catch (e) {
      try {
        sendServiceError(res, e);
      } catch (x) {
        next(x);
      }
    }
  },
);

router.get(
  "/assessments/:assessmentId/accommodations",
  requireAuth,
  requireRole(...STAFF, "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"),
  async (req: AuthedRequest, res: Response, next) => {
    try {
      res.json(await listAccommodations(req.user!, req.params.assessmentId));
    } catch (e) {
      try {
        sendServiceError(res, e);
      } catch (x) {
        next(x);
      }
    }
  },
);

router.patch(
  "/accommodations/:id/revoke",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res: Response, next) => {
    try {
      res.json(await revokeAccommodation(req.user!, req.params.id));
    } catch (e) {
      try {
        sendServiceError(res, e);
      } catch (x) {
        next(x);
      }
    }
  },
);

// EX034 — practical/competency (CBET-style) checklists.
// One checklist per assessment; students are scored per-criterion as
// competent/not-yet-competent, never by marks. See
// lib/practical-checklist.ts for the pure outcome computation.

// A16 — all checklist routes go through lib/cba-service.ts (permission, results lock, criteria rules, attempt history,
// competency record, audit). The paths and response shapes the trainer screen already uses are unchanged.
const checklistCriteriaSchema = z.array(
  z.object({
    name: z.string().min(1).max(200),
    description: z.string().max(1000).optional(),
    mandatory: z.boolean(),
    competentWhen: z.string().max(500).optional(),
    notYetWhen: z.string().max(500).optional(),
  }),
);
function cbaFail(res: Response, e: unknown, next: (err?: unknown) => void) {
  if (e instanceof CbaError) return res.status(e.status).json({ message: e.message, code: e.code });
  next(e);
}

router.post(
  "/assessments/:assessmentId/practical-checklist",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res: Response, next) => {
    const parsedCriteria = checklistCriteriaSchema.safeParse(req.body?.criteria);
    if (!parsedCriteria.success || parsedCriteria.data.length === 0) {
      return res
        .status(400)
        .json({ message: "Provide at least one criterion: { name, mandatory }." });
    }
    const extra = z
      .object({
        competencyId: z.string().nullable().optional(),
        instructions: z.string().max(4000).nullable().optional(),
      })
      .safeParse(req.body ?? {});
    if (!extra.success)
      return res.status(400).json({ message: "Invalid competency or instructions." });
    try {
      const { checklist, created } = await saveChecklist(req.user!, req.params.assessmentId, {
        criteria: parsedCriteria.data,
        ...extra.data,
      });
      res.status(created ? 201 : 200).json(checklist);
    } catch (e) {
      cbaFail(res, e, next);
    }
  },
);

router.get(
  "/assessments/:assessmentId/practical-checklist",
  requireAuth,
  requireRole(...STAFF, "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"),
  async (req: AuthedRequest, res: Response, next) => {
    try {
      res.json(await getChecklist(req.user!, req.params.assessmentId));
    } catch (e) {
      cbaFail(res, e, next);
    }
  },
);

const scoreSchema = z.object({
  submissionId: z.string().min(1),
  criteriaCalls: z.array(
    z.object({
      name: z.string().min(1),
      competent: z.boolean(),
      comment: z.string().max(1000).optional(),
      evidenceAssetIds: z.array(z.string()).max(5).optional(), // A16 CBA009 — files that show this criterion was met
    }),
  ),
  feedback: z.string().trim().max(4000).optional(),
  overrideLimit: z.boolean().optional(),
});

router.post(
  "/assessments/:assessmentId/practical-checklist/score",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res: Response, next) => {
    const parsed = scoreSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: "Provide submissionId and criteriaCalls: [{ name, competent }]." });
    }
    try {
      res.status(201).json(await assessCandidate(req.user!, req.params.assessmentId, parsed.data));
    } catch (e) {
      cbaFail(res, e, next);
    }
  },
);

router.get(
  "/assessments/:assessmentId/programme",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res: Response, next) => {
    try {
      res.json(await assessmentProgramme(req.user!, req.params.assessmentId));
    } catch (e) {
      cbaFail(res, e, next);
    }
  },
);

// A16 (CBA016) — every attempt on one submission, oldest first.
router.get(
  "/assessments/:assessmentId/practical-checklist/submissions/:submissionId/attempts",
  requireAuth,
  requireRole(...STAFF, "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"),
  async (req: AuthedRequest, res: Response, next) => {
    try {
      res.json(await attemptsFor(req.user!, req.params.assessmentId, req.params.submissionId));
    } catch (e) {
      cbaFail(res, e, next);
    }
  },
);

// A16 (CBA009) — the candidate's submitted evidence files, so each criterion can point at them.
router.get(
  "/assessments/:assessmentId/practical-checklist/submissions/:submissionId/evidence",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res: Response, next) => {
    try {
      res.json(
        await candidateEvidence(req.user!, req.params.assessmentId, req.params.submissionId),
      );
    } catch (e) {
      cbaFail(res, e, next);
    }
  },
);

// A16 (CBA012/026/027) — the signed-in student's own practical results, competency history and evidence portfolio.
router.get("/practical/mine", requireAuth, async (req: AuthedRequest, res: Response, next) => {
  try {
    res.json(await myPracticalResults(req.user!.id));
  } catch (e) {
    cbaFail(res, e, next);
  }
});
// A29 (CBA019): the marking rubric of my practical tasks, before they are assessed.
router.get(
  "/practical/rubrics/mine",
  requireAuth,
  async (req: AuthedRequest, res: Response, next) => {
    try {
      res.json(await myPracticalRubrics(req.user!.id));
    } catch (e) {
      cbaFail(res, e, next);
    }
  },
);
router.get(
  "/practical/portfolio/mine",
  requireAuth,
  async (req: AuthedRequest, res: Response, next) => {
    try {
      const id = await studentIdForUser(req.user!.id);
      if (!id) return res.status(404).json({ message: "No student record for this account." });
      res.json(await evidencePortfolio(id));
    } catch (e) {
      cbaFail(res, e, next);
    }
  },
);
router.get(
  "/practical/history/mine",
  requireAuth,
  async (req: AuthedRequest, res: Response, next) => {
    try {
      const id = await studentIdForUser(req.user!.id);
      if (!id) return res.status(404).json({ message: "No student record for this account." });
      res.json(
        await historyFor(
          id,
          typeof req.query.competency === "string" ? req.query.competency : undefined,
        ),
      );
    } catch (e) {
      cbaFail(res, e, next);
    }
  },
);
// Staff read of one student's portfolio: only students the reviewer may review (same rule as evidence review).
router.get(
  "/practical/portfolio/:studentId",
  requireAuth,
  requireRole(...STAFF, "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"),
  async (req: AuthedRequest, res: Response, next) => {
    try {
      res.json(await portfolioForStaff(req.user!, req.params.studentId));
    } catch (e) {
      cbaFail(res, e, next);
    }
  },
);

export default router;
