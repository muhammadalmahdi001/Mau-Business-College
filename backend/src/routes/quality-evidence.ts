// A31 FDB020 — mounted at /api/quality-evidence
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { addEvidence, listEvidence, removeEvidence } from "../lib/quality-evidence-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
const ROLES = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
] as const;
const MANAGERS = new Set(["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"]);
export const qualityEvidenceRouter = Router();

qualityEvidenceRouter.get("/", requireAuth, requireRole(...ROLES), async (req, res) => {
  const p = z.object({ targetType: z.string(), targetId: z.string().min(1) }).safeParse(req.query);
  if (!p.success)
    return res.status(400).json({ message: "Say which record to list evidence for." });
  try {
    res.json(await listEvidence(p.data.targetType, p.data.targetId));
  } catch (e) {
    sendError(res, e);
  }
});
qualityEvidenceRouter.post(
  "/",
  requireAuth,
  requireRole(...ROLES),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        targetType: z.string(),
        targetId: z.string(),
        title: z.string(),
        url: z.string().nullish(),
        fileAssetId: z.string().nullish(),
        note: z.string().nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return res.status(400).json({ message: "Please complete the evidence form." });
    try {
      res.status(201).json(await addEvidence(p.data, req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
qualityEvidenceRouter.delete(
  "/:id",
  requireAuth,
  requireRole(...ROLES),
  async (req: AuthedRequest, res) => {
    try {
      res.json(
        await removeEvidence(String(req.params.id), req.user!.id, MANAGERS.has(req.user!.role)),
      );
    } catch (e) {
      sendError(res, e);
    }
  },
);
