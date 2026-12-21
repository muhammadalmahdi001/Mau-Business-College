// A31 REG — mounted at /api/audit-packs
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { allowed, download, generate, list, verify } from "../lib/audit-pack-service.js";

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
  "QA_OFFICER",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
  "REGISTRAR",
  "EXAMINATION_OFFICER",
  "HR_OFFICER",
] as const;
const actorOf = (r: AuthedRequest) => ({ id: r.user!.id, role: r.user!.role });
export const auditPacksRouter = Router();

auditPacksRouter.get("/allowed", requireAuth, requireRole(...ROLES), (req: AuthedRequest, res) =>
  res.json({ kinds: allowed(req.user!.role) }),
);
auditPacksRouter.get("/", requireAuth, requireRole(...ROLES), async (req: AuthedRequest, res) => {
  try {
    res.json(await list(actorOf(req)));
  } catch (e) {
    sendError(res, e);
  }
});
auditPacksRouter.post("/", requireAuth, requireRole(...ROLES), async (req: AuthedRequest, res) => {
  const p = z
    .object({
      kinds: z.array(z.string()).max(6),
      from: z.string().datetime(),
      to: z.string().datetime(),
      purpose: z.string().max(300),
    })
    .safeParse(req.body);
  if (!p.success) return res.status(400).json({ message: "Please complete the export form." });
  try {
    res
      .status(201)
      .json(
        await generate(actorOf(req), {
          kinds: p.data.kinds,
          from: new Date(p.data.from),
          to: new Date(p.data.to),
          purpose: p.data.purpose,
        }),
      );
  } catch (e) {
    sendError(res, e);
  }
});
auditPacksRouter.get(
  "/:id/download",
  requireAuth,
  requireRole(...ROLES),
  async (req: AuthedRequest, res) => {
    try {
      const r = await download(actorOf(req), String(req.params.id));
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="audit-pack-${String(req.params.id)}.json"`,
      );
      res.setHeader("X-Content-SHA256", r.sha256);
      res.send(r.content);
    } catch (e) {
      sendError(res, e);
    }
  },
);
auditPacksRouter.post(
  "/:id/verify",
  requireAuth,
  requireRole(...ROLES),
  async (req: AuthedRequest, res) => {
    const p = z.object({ sha256: z.string().max(100).nullish() }).safeParse(req.body);
    if (!p.success) return res.status(400).json({ message: "Send the hash you want to check." });
    try {
      res.json(await verify(String(req.params.id), p.data.sha256));
    } catch (e) {
      sendError(res, e);
    }
  },
);
