import { Router, Request, Response } from "express";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { openCaseFromExamFlag } from "../lib/integrity-case-service.js";
import { CASE_OPEN_ROLES } from "../lib/integrity-case-rules.js";
import {
  listLiveSessions,
  logActivity,
  readSessionActivity,
  readSessionFlags,
  reviewFlag,
  runEnvironmentCheck,
  sendServiceError,
} from "../lib/exam-service.js";

const router = Router();

// EX013 / EX016 — exam session security: browser/environment checks and the activity log.
// ADVISORY ONLY: nothing here locks a student out; flags are collected for examiner review.
// A12: every route is a thin wrapper over lib/exam-service.ts, which owns the rules:
//   - a student may only check / log against their own, still-open session; staff are scoped to the assessment's course;
//   - the same advisory flag is not re-recorded on each re-check, and both the flag and the event logs are capped per session;
//   - reviewing a flag is audited and a flag cannot be "reviewed" twice or through another session's URL;
//   - errors come back as { message } like the rest of the API.
const STAFF_ROLES = [
  "EXAMINATION_OFFICER",
  "TRAINER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "SUPER_ADMIN",
];

const wrap =
  (fn: (req: AuthedRequest, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response, next: (e?: unknown) => void) => {
    try {
      await fn(req as AuthedRequest, res);
    } catch (err) {
      try {
        sendServiceError(res, err);
      } catch (e) {
        next(e);
      }
    }
  };

// A28 EXM044: who is sitting an exam right now, with flag and activity signals (declared before /:sessionId routes).
router.get(
  "/live",
  requireAuth,
  requireRole(...STAFF_ROLES),
  wrap(async (req, res) => res.json({ sessions: await listLiveSessions(req.user!) })),
);

router.post(
  "/:sessionId/check",
  requireAuth,
  wrap(async (req, res) =>
    res.json(await runEnvironmentCheck(req.user!, req.params.sessionId, req.body ?? {})),
  ),
);

router.get(
  "/:sessionId/flags",
  requireAuth,
  requireRole(...STAFF_ROLES),
  wrap(async (req, res) => res.json(await readSessionFlags(req.user!, req.params.sessionId))),
);

router.patch(
  "/:sessionId/flags/:flagId/review",
  requireAuth,
  requireRole(...STAFF_ROLES),
  wrap(async (req, res) => {
    const note = typeof req.body?.note === "string" ? req.body.note : undefined;
    res.json(await reviewFlag(req.user!, req.params.sessionId, req.params.flagId, note));
  }),
);

// A28 INT025: escalate a flag to an integrity case (trainer, examination office, super admin only).
router.post(
  "/:sessionId/flags/:flagId/escalate",
  requireAuth,
  requireRole(...CASE_OPEN_ROLES),
  wrap(async (req, res) => {
    const note = typeof req.body?.note === "string" ? req.body.note : undefined;
    res
      .status(201)
      .json(await openCaseFromExamFlag(req.user!, req.params.sessionId, req.params.flagId, note));
  }),
);

router.post(
  "/:sessionId/activity",
  requireAuth,
  wrap(async (req, res) =>
    res.status(201).json(await logActivity(req.user!, req.params.sessionId, req.body?.eventType)),
  ),
);

router.get(
  "/:sessionId/activity",
  requireAuth,
  requireRole(...STAFF_ROLES),
  wrap(async (req, res) => res.json(await readSessionActivity(req.user!, req.params.sessionId))),
);

export default router;
