// A6b (CMP014, CMP015, CMP023–CMP026, CMP028, CMP033) — curriculum coverage, competency completion, evidence sufficiency
// and outcome-attainment reports. Calculations live in lib/curriculum-coverage.ts.
import { Router, type Response } from "express";
import { requireAuth, requireRole, type AuthedRequest } from "../middleware/auth.js";
import {
  CurriculumError,
  competencyCompletionReport,
  evidenceSufficiencyReport,
  outcomeAttainmentReport,
  programmeCoverageReport,
  unitCoverageReport,
} from "../lib/curriculum-coverage-db.js";
import { assertUnitAccess } from "../lib/learning-outcomes-db.js";

export const curriculumReportsRouter = Router();

const PROGRAMME_ROLES = [
  "REGISTRAR",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
const UNIT_ROLES = [...PROGRAMME_ROLES, "EXAMINATION_OFFICER", "TRAINER"] as const;

function fail(res: Response, err: unknown) {
  if (err instanceof CurriculumError)
    return res.status(err.status).json({ message: err.message, code: err.code });
  throw err;
}
const intParam = (v: unknown, def: number, min: number, max: number) => {
  const n = typeof v === "string" && /^\d{1,3}$/.test(v) ? Number(v) : def;
  return Math.min(max, Math.max(min, n));
};

// CMP023/CMP025 — programme coverage: every unit's outcome coverage, competencies no unit teaches.
curriculumReportsRouter.get(
  "/programmes/:id/coverage",
  requireAuth,
  requireRole(...PROGRAMME_ROLES),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await programmeCoverageReport(req.params.id));
    } catch (err) {
      return fail(res, err);
    }
  },
);

// CMP014/CMP026/CMP015 — competency completion for the programme's active students, plus the cohort-level gaps.
curriculumReportsRouter.get(
  "/programmes/:id/competency-completion",
  requireAuth,
  requireRole(...PROGRAMME_ROLES),
  async (req: AuthedRequest, res) => {
    try {
      res.json(
        await competencyCompletionReport(
          req.params.id,
          intParam(req.query.gapThreshold, 50, 1, 100),
        ),
      );
    } catch (err) {
      return fail(res, err);
    }
  },
);

// CMP028 — evidence sufficiency review: which "competent"/"advanced" records lack verification or enough accepted evidence.
curriculumReportsRouter.get(
  "/programmes/:id/evidence-sufficiency",
  requireAuth,
  requireRole(...PROGRAMME_ROLES),
  async (req: AuthedRequest, res) => {
    try {
      res.json(
        await evidenceSufficiencyReport(req.params.id, intParam(req.query.minEvidence, 1, 1, 10)),
      );
    } catch (err) {
      return fail(res, err);
    }
  },
);

// CMP024 — unit coverage dashboard (a trainer sees only units they teach).
curriculumReportsRouter.get(
  "/units/:id/coverage",
  requireAuth,
  requireRole(...UNIT_ROLES),
  async (req: AuthedRequest, res) => {
    try {
      await assertUnitAccess(req.user!, req.params.id, false);
      res.json(await unitCoverageReport(req.params.id));
    } catch (err) {
      return fail(res, err);
    }
  },
);

// CMP033 — how students actually performed on the questions mapped to each outcome.
curriculumReportsRouter.get(
  "/units/:id/outcome-attainment",
  requireAuth,
  requireRole(...UNIT_ROLES),
  async (req: AuthedRequest, res) => {
    try {
      await assertUnitAccess(req.user!, req.params.id, false);
      res.json(await outcomeAttainmentReport(req.params.id));
    } catch (err) {
      return fail(res, err);
    }
  },
);
