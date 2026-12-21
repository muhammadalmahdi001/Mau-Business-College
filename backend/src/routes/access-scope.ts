// A31 ACL — mounted at /api/access-scope
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  createGrant,
  decide,
  denialBursts,
  effective,
  listGrants,
  reviewGrant,
  reviewQueue,
  revoke,
} from "../lib/access-scope-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
export const accessScopeRouter = Router();
accessScopeRouter.get(
  "/grants",
  requireAuth,
  requireRole("SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"),
  async (req, res) => {
    try {
      res.json(
        await listGrants({
          userId: req.query.userId ? String(req.query.userId) : undefined,
          status: req.query.status ? String(req.query.status) : undefined,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  },
);
accessScopeRouter.post(
  "/grants",
  requireAuth,
  requireRole("SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        userId: z.string(),
        scopeType: z.string(),
        scopeId: z.string(),
        permission: z.string(),
        expiresAt: z.string().datetime().nullish(),
        note: z.string().max(300).nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return res.status(400).json({ message: "Please complete the access form." });
    try {
      res
        .status(201)
        .json(
          await createGrant(
            { ...p.data, expiresAt: p.data.expiresAt ? new Date(p.data.expiresAt) : null },
            req.user!.id,
          ),
        );
    } catch (e) {
      sendError(res, e);
    }
  },
);
accessScopeRouter.post(
  "/grants/:id/approve",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await decide(String(req.params.id), true, req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
accessScopeRouter.post(
  "/grants/:id/reject",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await decide(String(req.params.id), false, req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
accessScopeRouter.delete(
  "/grants/:id",
  requireAuth,
  requireRole("SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await revoke(String(req.params.id), req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
accessScopeRouter.get(
  "/effective/:userId",
  requireAuth,
  requireRole("SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"),
  async (req, res) => {
    try {
      res.json(await effective(String(req.params.userId)));
    } catch (e) {
      sendError(res, e);
    }
  },
);
accessScopeRouter.get(
  "/review",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL", "REGISTRAR"),
  async (_req, res) => {
    try {
      res.json(await reviewQueue());
    } catch (e) {
      sendError(res, e);
    }
  },
);
accessScopeRouter.post(
  "/review/:id",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL", "REGISTRAR"),
  async (req: AuthedRequest, res) => {
    const p = z.object({ keep: z.boolean() }).safeParse(req.body);
    if (!p.success)
      return res.status(400).json({ message: "Say whether to keep or remove this access." });
    try {
      res.json(await reviewGrant(String(req.params.id), p.data.keep, req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
accessScopeRouter.get(
  "/denials",
  requireAuth,
  requireRole("SUPER_ADMIN", "ICT_ADMIN"),
  async (req, res) => {
    try {
      res.json(await denialBursts(Number(req.query.hours) || 24));
    } catch (e) {
      sendError(res, e);
    }
  },
);
