// A31 SUP — mounted at /api/support-workflow
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import * as S from "../lib/support-workflow-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
const STAFF = ["COUNSELLOR", "REGISTRAR", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"] as const;
const LEAD = ["REGISTRAR", "SUPER_ADMIN"] as const;
const REFERRAL_RECEIVERS = [
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "TRAINER",
  "ICT_ADMIN",
  "COUNSELLOR",
  "LIBRARIAN",
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "SUPER_ADMIN",
] as const;
const actorOf = (req: AuthedRequest) => ({ id: req.user!.id, role: req.user!.role });
export const supportWorkflowRouter = Router();
const wrap =
  (fn: (req: AuthedRequest) => Promise<unknown>, status = 200) =>
  async (req: AuthedRequest, res: any) => {
    try {
      res.status(status).json(await fn(req));
    } catch (e) {
      sendError(res, e);
    }
  };
const bad = (res: any) => res.status(400).json({ message: "Please complete the form." });

supportWorkflowRouter.post(
  "/tickets/:id/escalate",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const p = z.object({ reason: z.string(), toUserId: z.string().nullish() }).safeParse(req.body);
    if (!p.success) return bad(res);
    return wrap((r) => S.escalate(actorOf(r), String(r.params.id), p.data.reason, p.data.toUserId))(
      req,
      res,
    );
  },
);
supportWorkflowRouter.post(
  "/tickets/:id/reassign",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const p = z.object({ toUserId: z.string(), reason: z.string() }).safeParse(req.body);
    if (!p.success) return bad(res);
    return wrap((r) => S.reassign(actorOf(r), String(r.params.id), p.data.toUserId, p.data.reason))(
      req,
      res,
    );
  },
);
supportWorkflowRouter.post("/tickets/:id/reopen", requireAuth, async (req: AuthedRequest, res) => {
  const p = z.object({ reason: z.string() }).safeParse(req.body);
  if (!p.success) return bad(res);
  const staff = (STAFF as readonly string[]).includes(req.user!.role);
  return wrap((r) => S.reopen(actorOf(r), String(r.params.id), p.data.reason, staff))(req, res);
});
supportWorkflowRouter.get(
  "/tickets/:id/referrals",
  requireAuth,
  requireRole(...STAFF),
  wrap((r) => S.ticketReferrals(actorOf(r), String(r.params.id))),
);
supportWorkflowRouter.post(
  "/tickets/:id/referrals",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({ type: z.string(), toUserId: z.string(), note: z.string() })
      .safeParse(req.body);
    if (!p.success) return bad(res);
    return wrap((r) => S.refer(actorOf(r), String(r.params.id), p.data), 201)(req, res);
  },
);
supportWorkflowRouter.get(
  "/tickets/:id/audit",
  requireAuth,
  requireRole(...LEAD),
  wrap((r) => S.audit(actorOf(r), String(r.params.id))),
);
supportWorkflowRouter.get(
  "/referrals/mine",
  requireAuth,
  requireRole(...REFERRAL_RECEIVERS),
  wrap((r) => S.myReferrals(r.user!.id)),
);
supportWorkflowRouter.post(
  "/referrals/:id/decide",
  requireAuth,
  requireRole(...REFERRAL_RECEIVERS),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({ status: z.string(), outcomeNote: z.string().nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res);
    return wrap((r) =>
      S.decideReferral(r.user!.id, String(r.params.id), p.data.status, p.data.outcomeNote),
    )(req, res);
  },
);
supportWorkflowRouter.get(
  "/workload",
  requireAuth,
  requireRole(...STAFF),
  wrap((r) => S.workloadReport(actorOf(r))),
);
supportWorkflowRouter.get(
  "/sla",
  requireAuth,
  requireRole(...STAFF),
  wrap(() => S.getSla()),
);
supportWorkflowRouter.put(
  "/sla",
  requireAuth,
  requireRole(...LEAD),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        urgent: z.number().optional(),
        high: z.number().optional(),
        normal: z.number().optional(),
        low: z.number().optional(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res);
    return wrap((r) => S.saveSla(p.data, r.user!.id))(req, res);
  },
);
supportWorkflowRouter.get(
  "/notices",
  requireAuth,
  wrap((r) =>
    S.listNotices((STAFF as readonly string[]).includes(r.user!.role) && r.query.all === "1"),
  ),
);
supportWorkflowRouter.post(
  "/notices",
  requireAuth,
  requireRole(...LEAD, "COUNSELLOR"),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        title: z.string(),
        body: z.string(),
        startsAt: z.string().datetime(),
        endsAt: z.string().datetime(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res);
    return wrap(
      (r) =>
        S.createNotice(
          { ...p.data, startsAt: new Date(p.data.startsAt), endsAt: new Date(p.data.endsAt) },
          r.user!.id,
        ),
      201,
    )(req, res);
  },
);
supportWorkflowRouter.post(
  "/notices/:id/retract",
  requireAuth,
  requireRole(...LEAD, "COUNSELLOR"),
  wrap((r) => S.retractNotice(String(r.params.id))),
);
