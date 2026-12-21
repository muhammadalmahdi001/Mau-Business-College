// A31 ANA — mounted at /api/analytics-compare
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  accessLog,
  compare,
  filterOptions,
  getThresholds,
  saveThresholds,
} from "../lib/analytics-compare-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
const VIEW = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "REGISTRAR",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
] as const;
const actorOf = (r: AuthedRequest) => ({ id: r.user!.id, role: r.user!.role });
export const analyticsCompareRouter = Router();
analyticsCompareRouter.get("/options", requireAuth, requireRole(...VIEW), async (_req, res) => {
  try {
    res.json(await filterOptions());
  } catch (e) {
    sendError(res, e);
  }
});
analyticsCompareRouter.get(
  "/cohorts",
  requireAuth,
  requireRole(...VIEW),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await compare(actorOf(req), "cohorts", req.query));
    } catch (e) {
      sendError(res, e);
    }
  },
);
analyticsCompareRouter.get(
  "/courses",
  requireAuth,
  requireRole(...VIEW),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await compare(actorOf(req), "courses", req.query));
    } catch (e) {
      sendError(res, e);
    }
  },
);
analyticsCompareRouter.get("/thresholds", requireAuth, requireRole(...VIEW), async (_req, res) => {
  try {
    res.json(await getThresholds());
  } catch (e) {
    sendError(res, e);
  }
});
analyticsCompareRouter.put(
  "/thresholds",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER"),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        minGroupSize: z.number().optional(),
        lowAttendancePercent: z.number().optional(),
        atRiskScorePercent: z.number().optional(),
        lowCompletionPercent: z.number().optional(),
      })
      .safeParse(req.body);
    if (!p.success) return res.status(400).json({ message: "Those thresholds are not valid." });
    try {
      res.json(await saveThresholds(actorOf(req), p.data));
    } catch (e) {
      sendError(res, e);
    }
  },
);
analyticsCompareRouter.get(
  "/access-log",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL", "AUDITOR"),
  async (req, res) => {
    try {
      res.json(await accessLog(Number(req.query.days) || 30));
    } catch (e) {
      sendError(res, e);
    }
  },
);
