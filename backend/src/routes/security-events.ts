// A31 IAM023/024/025/038 — mounted at /api/security-events
import { Router } from "express";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  myActivity,
  revokeSessions,
  suspiciousFeed,
  userActivityForAdmin,
} from "../lib/security-events-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
export const securityEventsRouter = Router();
securityEventsRouter.get("/mine", requireAuth, async (req: AuthedRequest, res) => {
  try {
    res.json(await myActivity(req.user!.id));
  } catch (e) {
    sendError(res, e);
  }
});
securityEventsRouter.get(
  "/suspicious",
  requireAuth,
  requireRole("SUPER_ADMIN", "ICT_ADMIN"),
  async (req, res) => {
    try {
      res.json(await suspiciousFeed(Number(req.query.days) || 14));
    } catch (e) {
      sendError(res, e);
    }
  },
);
securityEventsRouter.get(
  "/user/:id",
  requireAuth,
  requireRole("SUPER_ADMIN", "ICT_ADMIN"),
  async (req, res) => {
    try {
      res.json(await userActivityForAdmin(String(req.params.id)));
    } catch (e) {
      sendError(res, e);
    }
  },
);
securityEventsRouter.post(
  "/user/:id/revoke-sessions",
  requireAuth,
  requireRole("SUPER_ADMIN", "ICT_ADMIN"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(
        await revokeSessions({ id: req.user!.id, role: req.user!.role }, String(req.params.id)),
      );
    } catch (e) {
      sendError(res, e);
    }
  },
);
