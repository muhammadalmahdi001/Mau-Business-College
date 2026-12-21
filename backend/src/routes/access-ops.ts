// A32 ACL013-016,021,030 — mounted at /api/access-ops.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { SCOPE_TYPES, PERMISSIONS } from "../lib/access-scope-rules.js";
import { setInherit, listNonInheriting } from "../lib/access-inheritance-service.js";
import { explain } from "../lib/access-coverage-explainer-service.js";
import { createDeny, listDenies, revokeDeny } from "../lib/access-deny-rule-service.js";
import { delegate, endDelegation, listDelegations } from "../lib/access-delegation-service.js";
import { listExpiring, renewGrant, sendExpiryReminders } from "../lib/access-expiry-service.js";
import { decideChange, listChanges, requestChange } from "../lib/access-change-request-service.js";
import {
  closeEmergency,
  grantEmergency,
  listEmergencies,
  reviewEmergency,
} from "../lib/access-emergency-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
const wrap =
  (fn: (req: AuthedRequest, res: any) => Promise<unknown>) =>
  async (req: AuthedRequest, res: any) => {
    try {
      await fn(req, res);
    } catch (e) {
      sendError(res, e);
    }
  };
const bad = (res: any, m: string) => res.status(400).json({ message: m });
const when = z
  .string()
  .datetime()
  .nullish()
  .transform((v) => (v ? new Date(v) : null));
const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"] as const;
const TOP = ["SUPER_ADMIN", "PRINCIPAL"] as const;

export const accessOpsRouter = Router();
// ACL013
accessOpsRouter.get(
  "/inheritance",
  requireAuth,
  requireRole(...ADMIN, "QA_OFFICER", "AUDITOR"),
  wrap(async (_q, res) => res.json(await listNonInheriting())),
);
accessOpsRouter.put(
  "/inheritance/:grantId",
  requireAuth,
  requireRole(...ADMIN),
  wrap(async (req, res) => {
    const p = z.object({ inherit: z.boolean() }).safeParse(req.body);
    if (!p.success) return bad(res, "Say whether the grant should inherit.");
    res.json(await setInherit(String(req.params.grantId), p.data.inherit, req.user!.id));
  }),
);
accessOpsRouter.get(
  "/explain",
  requireAuth,
  requireRole(...ADMIN, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) => {
    const p = z
      .object({
        userId: z.string(),
        type: z.enum(SCOPE_TYPES),
        id: z.string(),
        need: z.enum(PERMISSIONS),
        studentUserId: z.string().optional(),
      })
      .safeParse(req.query);
    if (!p.success)
      return bad(res, "Give the person, the kind of item, its id and the permission.");
    res.json(
      await explain(p.data.userId, p.data.type, p.data.id, p.data.need, p.data.studentUserId),
    );
  }),
);
// ACL014
accessOpsRouter.get(
  "/denials",
  requireAuth,
  requireRole(...ADMIN, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(await listDenies(req.query.userId ? String(req.query.userId) : undefined)),
  ),
);
accessOpsRouter.post(
  "/denials",
  requireAuth,
  requireRole(...ADMIN),
  wrap(async (req, res) => {
    const p = z
      .object({
        userId: z.string(),
        scopeType: z.string(),
        scopeId: z.string(),
        permission: z.string(),
        reason: z.string().max(500),
        expiresAt: when,
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the denial.");
    res.status(201).json(await createDeny(p.data, req.user!.id));
  }),
);
accessOpsRouter.delete(
  "/denials/:id",
  requireAuth,
  requireRole(...ADMIN),
  wrap(async (req, res) => res.json(await revokeDeny(String(req.params.id), req.user!.id))),
);
// ACL015
accessOpsRouter.get(
  "/delegations",
  requireAuth,
  wrap(async (req, res) =>
    res.json(
      await listDelegations({
        userId:
          ["SUPER_ADMIN", "PRINCIPAL", "ICT_ADMIN"].includes(req.user!.role) && req.query.userId
            ? String(req.query.userId)
            : req.user!.id,
      }),
    ),
  ),
);
accessOpsRouter.post(
  "/delegations",
  requireAuth,
  wrap(async (req, res) => {
    const p = z
      .object({
        grantId: z.string(),
        toUserId: z.string(),
        endsAt: z.string().datetime(),
        reason: z.string().max(500),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the delegation.");
    res
      .status(201)
      .json(await delegate({ ...p.data, endsAt: new Date(p.data.endsAt) }, req.user!.id));
  }),
);
accessOpsRouter.delete(
  "/delegations/:id",
  requireAuth,
  wrap(async (req, res) =>
    res.json(await endDelegation(String(req.params.id), req.user!.id, req.user!.role)),
  ),
);
// ACL016
accessOpsRouter.get(
  "/expiring",
  requireAuth,
  requireRole(...ADMIN, "QA_OFFICER"),
  wrap(async (req, res) =>
    res.json(await listExpiring(req.query.days ? Number(req.query.days) : 14)),
  ),
);
accessOpsRouter.post(
  "/expiring/remind",
  requireAuth,
  requireRole(...ADMIN),
  wrap(async (_q, res) => res.json(await sendExpiryReminders())),
);
accessOpsRouter.post(
  "/grants/:id/renew",
  requireAuth,
  requireRole(...ADMIN),
  wrap(async (req, res) => {
    const p = z
      .object({ expiresAt: z.string().datetime(), reason: z.string().max(300) })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Give the new end date and a reason.");
    res.json(
      await renewGrant(
        String(req.params.id),
        new Date(p.data.expiresAt),
        p.data.reason,
        req.user!.id,
      ),
    );
  }),
);
// ACL021
accessOpsRouter.get(
  "/changes",
  requireAuth,
  requireRole(...ADMIN, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(await listChanges(req.query.status ? String(req.query.status) : undefined)),
  ),
);
accessOpsRouter.post(
  "/changes",
  requireAuth,
  requireRole(...ADMIN),
  wrap(async (req, res) => {
    const p = z
      .object({
        grantId: z.string(),
        kind: z.string(),
        newPermission: z.string().nullish(),
        newExpiresAt: when,
        reason: z.string().max(500),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the change request.");
    res.status(201).json(await requestChange(p.data, req.user!.id));
  }),
);
accessOpsRouter.post(
  "/changes/:id/decide",
  requireAuth,
  requireRole(...ADMIN),
  wrap(async (req, res) => {
    const p = z
      .object({ approve: z.boolean(), note: z.string().max(500).nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Say approve or refuse.");
    res.json(
      await decideChange(String(req.params.id), p.data.approve, p.data.note ?? null, {
        id: req.user!.id,
        role: req.user!.role,
      }),
    );
  }),
);
// ACL030
accessOpsRouter.get(
  "/emergency",
  requireAuth,
  requireRole(...TOP, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(await listEmergencies({ needsReview: req.query.needsReview === "1" })),
  ),
);
accessOpsRouter.post(
  "/emergency",
  requireAuth,
  requireRole(...TOP),
  wrap(async (req, res) => {
    const p = z
      .object({
        userId: z.string(),
        scopeType: z.string(),
        scopeId: z.string(),
        permission: z.string(),
        justification: z.string().max(1000),
        expiresAt: z.string().datetime(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the emergency authorisation.");
    res
      .status(201)
      .json(
        await grantEmergency({ ...p.data, expiresAt: new Date(p.data.expiresAt) }, req.user!.id),
      );
  }),
);
accessOpsRouter.post(
  "/emergency/:id/close",
  requireAuth,
  requireRole(...TOP),
  wrap(async (req, res) => res.json(await closeEmergency(String(req.params.id), req.user!.id))),
);
accessOpsRouter.post(
  "/emergency/:id/review",
  requireAuth,
  requireRole(...TOP, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(
      await reviewEmergency(String(req.params.id), String(req.body?.note ?? ""), req.user!.id),
    ),
  ),
);
