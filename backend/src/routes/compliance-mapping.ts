// A18 (CMP035, REG008, REG009) — mounted at /api/compliance-mapping.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import {
  addMapping,
  complianceGaps,
  listMappings,
  removeMapping,
  setSource,
} from "../lib/compliance-mapping-service.js";

export const complianceMappingRouter = Router();
const who = (req: AuthedRequest) => ({ id: req.user!.id, role: req.user!.role });
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });

complianceMappingRouter.get("/gaps", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await complianceGaps(who(req)));
});

complianceMappingRouter.get("/", requireAuth, async (req: AuthedRequest, res) => {
  const s = (k: string) =>
    typeof req.query[k] === "string" ? (req.query[k] as string).slice(0, 60) : undefined;
  res.json(
    await listMappings(who(req), {
      requirementId: s("requirementId"),
      targetType: s("targetType"),
      targetId: s("targetId"),
    }),
  );
});

complianceMappingRouter.post(
  "/requirements/:id/mappings",
  requireAuth,
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        targetType: z.string().max(20),
        targetId: z.string().min(1).max(60),
        note: z.string().max(500).optional(),
      })
      .safeParse(req.body);
    if (!p.success) throw bad("Choose what the requirement applies to.");
    res.status(201).json(await addMapping(who(req), req.params.id, p.data));
  },
);

complianceMappingRouter.delete("/mappings/:id", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await removeMapping(who(req), req.params.id));
});

complianceMappingRouter.patch(
  "/requirements/:id/source",
  requireAuth,
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        sourceDocument: z.string().max(300).nullable().optional(),
        sourceVersion: z.string().max(60).nullable().optional(),
        effectiveFrom: z.string().max(40).nullable().optional(),
      })
      .safeParse(req.body);
    if (!p.success) throw bad("Give the source document, version or effective date.");
    res.json(await setSource(who(req), req.params.id, p.data));
  },
);
