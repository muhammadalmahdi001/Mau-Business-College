// A31 DASH015-029 — mounted at /api/dashboard-widgets (students)
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  getPrefs,
  markAnnouncementRead,
  savePrefs,
  widgets,
} from "../lib/dashboard-widgets-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
export const dashboardWidgetsRouter = Router();
dashboardWidgetsRouter.get(
  "/",
  requireAuth,
  requireRole("STUDENT"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await widgets(req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
dashboardWidgetsRouter.get(
  "/preferences",
  requireAuth,
  requireRole("STUDENT"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await getPrefs(req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
dashboardWidgetsRouter.put(
  "/preferences",
  requireAuth,
  requireRole("STUDENT"),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        hidden: z.array(z.string()).optional(),
        density: z.string().optional(),
        textScale: z.string().optional(),
      })
      .safeParse(req.body);
    if (!p.success)
      return res.status(400).json({ message: "Those display settings are not valid." });
    try {
      res.json(await savePrefs(req.user!.id, p.data));
    } catch (e) {
      sendError(res, e);
    }
  },
);
dashboardWidgetsRouter.post(
  "/announcements/:id/read",
  requireAuth,
  requireRole("STUDENT"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await markAnnouncementRead(req.user!.id, String(req.params.id)));
    } catch (e) {
      sendError(res, e);
    }
  },
);
