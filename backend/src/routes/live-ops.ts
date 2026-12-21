// A31 LIVE — mounted at /api/live-ops
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import * as S from "../lib/live-session-ops-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
const TEACH = ["TRAINER", "SUPER_ADMIN", "PROGRAMME_COORDINATOR"] as const;
const actorOf = (r: AuthedRequest) => ({ id: r.user!.id, role: r.user!.role });
const wrap =
  (fn: (r: AuthedRequest) => Promise<unknown>, status = 200) =>
  async (req: AuthedRequest, res: any) => {
    try {
      res.status(status).json(await fn(req));
    } catch (e) {
      sendError(res, e);
    }
  };
const bad = (res: any) => res.status(400).json({ message: "Please complete the form." });
export const liveOpsRouter = Router();

liveOpsRouter.get(
  "/:id/cohosts",
  requireAuth,
  requireRole(...TEACH),
  wrap((r) => S.listCohosts(String(r.params.id))),
);
liveOpsRouter.post(
  "/:id/cohosts",
  requireAuth,
  requireRole(...TEACH),
  async (req: AuthedRequest, res) => {
    const p = z.object({ userId: z.string() }).safeParse(req.body);
    if (!p.success) return bad(res);
    return wrap((r) => S.addCohost(actorOf(r), String(r.params.id), p.data.userId), 201)(req, res);
  },
);
liveOpsRouter.delete(
  "/:id/cohosts/:userId",
  requireAuth,
  requireRole(...TEACH),
  wrap((r) => S.removeCohost(actorOf(r), String(r.params.id), String(r.params.userId))),
);

liveOpsRouter.post(
  "/:id/hand",
  requireAuth,
  wrap((r) => S.setHand(actorOf(r), String(r.params.id), true)),
);
liveOpsRouter.delete(
  "/:id/hand",
  requireAuth,
  wrap((r) => S.setHand(actorOf(r), String(r.params.id), false)),
);
liveOpsRouter.get(
  "/:id/hands",
  requireAuth,
  wrap((r) => S.queue(actorOf(r), String(r.params.id))),
);
liveOpsRouter.delete(
  "/:id/hands/:userId",
  requireAuth,
  requireRole(...TEACH),
  wrap((r) => S.lowerHand(actorOf(r), String(r.params.id), String(r.params.userId))),
);

liveOpsRouter.post(
  "/:id/remove",
  requireAuth,
  requireRole(...TEACH),
  async (req: AuthedRequest, res) => {
    const p = z.object({ userId: z.string(), reason: z.string() }).safeParse(req.body);
    if (!p.success) return bad(res);
    return wrap((r) =>
      S.removeParticipant(actorOf(r), String(r.params.id), p.data.userId, p.data.reason),
    )(req, res);
  },
);
liveOpsRouter.delete(
  "/:id/remove/:userId",
  requireAuth,
  requireRole(...TEACH),
  wrap((r) => S.reinstate(actorOf(r), String(r.params.id), String(r.params.userId))),
);

liveOpsRouter.post(
  "/:id/recording/publish",
  requireAuth,
  requireRole(...TEACH),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({ access: z.string(), expiresAt: z.string().datetime().nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res);
    return wrap((r) =>
      S.publishRecording(actorOf(r), String(r.params.id), {
        access: p.data.access,
        expiresAt: p.data.expiresAt ? new Date(p.data.expiresAt) : null,
      }),
    )(req, res);
  },
);
liveOpsRouter.post(
  "/:id/recording/unpublish",
  requireAuth,
  requireRole(...TEACH),
  wrap((r) => S.unpublishRecording(actorOf(r), String(r.params.id))),
);
liveOpsRouter.get(
  "/:id/recording/policy",
  requireAuth,
  requireRole(...TEACH),
  wrap((r) => S.recordingPolicyFor(String(r.params.id))),
);

liveOpsRouter.get(
  "/:id/changes",
  requireAuth,
  requireRole(...TEACH),
  wrap((r) => S.changeHistory(String(r.params.id))),
);

liveOpsRouter.post(
  "/:id/lessons",
  requireAuth,
  requireRole(...TEACH),
  async (req: AuthedRequest, res) => {
    const p = z.object({ lessonId: z.string() }).safeParse(req.body);
    if (!p.success) return bad(res);
    return wrap((r) => S.linkLesson(actorOf(r), String(r.params.id), p.data.lessonId), 201)(
      req,
      res,
    );
  },
);
liveOpsRouter.delete(
  "/:id/lessons/:lessonId",
  requireAuth,
  requireRole(...TEACH),
  wrap((r) => S.unlinkLesson(actorOf(r), String(r.params.id), String(r.params.lessonId))),
);
liveOpsRouter.get(
  "/for-lesson/:lessonId",
  requireAuth,
  wrap((r) => S.sessionsForLesson(String(r.params.lessonId))),
);
