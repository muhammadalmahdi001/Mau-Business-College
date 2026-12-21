// A31 EXTN016 / EXTN018 — mounted at /api/institution-config
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { cloneProgramme, listWorkflows, saveSettings } from "../lib/institution-config-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
export const institutionConfigRouter = Router();

institutionConfigRouter.get(
  "/workflows",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR"),
  async (_req, res) => {
    try {
      res.json(await listWorkflows());
    } catch (e) {
      sendError(res, e);
    }
  },
);
institutionConfigRouter.put(
  "/workflows/:id/settings",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR"),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({ disabledStageOrders: z.array(z.number().int()).max(50) })
      .safeParse(req.body);
    if (!p.success) return res.status(400).json({ message: "Send the list of stages to disable." });
    try {
      res.json(await saveSettings(String(req.params.id), p.data.disabledStageOrders, req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
institutionConfigRouter.post(
  "/programmes/:id/clone",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR"),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({ name: z.string(), slug: z.string(), durationSemesters: z.number().int().nullish() })
      .safeParse(req.body);
    if (!p.success)
      return res
        .status(400)
        .json({ message: "Give a name and a short name for the new programme." });
    try {
      res.status(201).json(await cloneProgramme(String(req.params.id), p.data, req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
