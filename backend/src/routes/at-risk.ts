// A25 (DASH027 / ANA014 / ANA015 / AI035) — at-risk learning alerts for teaching and course oversight staff.
// GET  /api/at-risk              the caller's own scope (trainer: courses they teach; oversight: every live course)
// GET  /api/at-risk?courseId=…   one course (403 when it is outside the caller's scope)
// POST /api/at-risk/notify       send the in-app alert now for the caller's own scope (the daily job does every course; it needs REMINDER_SCHEDULER_ENABLED=true)
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { COURSE_REPORT_ROLES } from "../lib/report-rules.js";
import { riskOverview, sendRiskAlerts } from "../lib/at-risk-service.js";
import { prisma } from "../lib/prisma.js";

export const atRiskRouter = Router();
const roles = [...COURSE_REPORT_ROLES] as string[];
const handle = (res: { status: (n: number) => { json: (b: unknown) => unknown } }, e: unknown) => {
  const err = e as { status?: number; message?: string };
  return res
    .status(err.status ?? 500)
    .json({ message: err.status ? err.message : "Could not compute at-risk alerts." });
};

atRiskRouter.get("/", requireAuth, requireRole(...roles), async (req: AuthedRequest, res) => {
  const q = z.object({ courseId: z.string().min(1).max(60).optional() }).safeParse(req.query);
  if (!q.success) return res.status(400).json({ message: "Invalid course." });
  try {
    res.json(await riskOverview(req.user!, q.data));
  } catch (e) {
    handle(res, e);
  }
});

atRiskRouter.post(
  "/notify",
  requireAuth,
  requireRole(...roles),
  async (req: AuthedRequest, res) => {
    try {
      const mine = await riskOverview(req.user!);
      if (!mine.courses.length)
        return res.json({
          courses: 0,
          coursesWithRisk: 0,
          candidates: 0,
          created: 0,
          skipped: 0,
          muted: 0,
        });
      const out = await sendRiskAlerts(mine.courses.map((c) => c.courseId));
      await prisma.auditLog
        .create({
          data: {
            userId: req.user!.id,
            action: "AT_RISK_ALERT_SENT",
            entityType: "Course",
            entityId: mine.courses[0].courseId,
            metadata: { courses: mine.courses.length, created: out.created },
          },
        })
        .catch(() => undefined);
      res.json(out);
    } catch (e) {
      handle(res, e);
    }
  },
);
