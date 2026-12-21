// A32 EXM — mounted at /api/exam-ops. Thin: auth + validation here, the services own the behaviour.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { getExamPolicy, saveExamPolicy } from "../lib/exam-policy-service.js";
import { accessLog } from "../lib/exam-access-log-service.js";
import { listIncidents, reportIncident } from "../lib/exam-incident-report-service.js";
import {
  addEntry,
  closeIncident,
  reopenIncident,
  trail,
} from "../lib/exam-incident-investigation-service.js";
import { decideTime, listTimeRequests, requestTime } from "../lib/exam-time-approval-service.js";
import { getRestriction, setRestriction } from "../lib/exam-content-restriction-service.js";
import { listHolds, releaseResult, withholdResult } from "../lib/exam-result-hold-service.js";
import {
  consumeExport,
  decideExport,
  listExports,
  requestExport,
} from "../lib/exam-export-control-service.js";
import {
  grantBankAccess,
  listBankGrants,
  revokeBankAccess,
} from "../lib/exam-bank-access-service.js";
import { examAuditTrail } from "../lib/exam-audit-trail-service.js";
import { retentionHistory, runRetention } from "../lib/exam-retention-service.js";
import { securityReview } from "../lib/exam-security-review-service.js";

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
const OFFICE = ["EXAMINATION_OFFICER", "SUPER_ADMIN", "PRINCIPAL"] as const;
const STAFF = [...OFFICE, "TRAINER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"] as const;

export const examOpsRouter = Router();
// EXM045 policy
examOpsRouter.get(
  "/policy",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER"),
  wrap(async (_q, res) => res.json(await getExamPolicy())),
);
examOpsRouter.put(
  "/policy",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => res.json(await saveExamPolicy(req.body, req.user!.id))),
);
// EXM019 / EXM040
examOpsRouter.get(
  "/access-log",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(
      await accessLog({
        assessmentId: req.query.assessmentId ? String(req.query.assessmentId) : undefined,
        userId: req.query.userId ? String(req.query.userId) : undefined,
        deniedOnly: req.query.denied === "1",
        hours: req.query.hours ? Number(req.query.hours) : undefined,
      }),
    ),
  ),
);
examOpsRouter.get(
  "/audit-trail/:assessmentId",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) => res.json(await examAuditTrail(String(req.params.assessmentId)))),
);
// EXM018 / EXM038
examOpsRouter.get(
  "/incidents",
  requireAuth,
  requireRole(...STAFF, "QA_OFFICER"),
  wrap(async (req, res) =>
    res.json(
      await listIncidents({
        status: req.query.status ? String(req.query.status) : undefined,
        assessmentId: req.query.assessmentId ? String(req.query.assessmentId) : undefined,
      }),
    ),
  ),
);
examOpsRouter.post(
  "/incidents",
  requireAuth,
  requireRole(...STAFF),
  wrap(async (req, res) => {
    const p = z
      .object({
        assessmentId: z.string(),
        studentId: z.string().nullish(),
        category: z.string(),
        severity: z.string(),
        description: z.string().max(2000),
        location: z.string().max(200).nullish(),
        occurredAt: when,
        witnesses: z.string().max(500).nullish(),
        sessionId: z.string().nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the incident form.");
    res.status(201).json(await reportIncident(p.data, req.user!.id));
  }),
);
examOpsRouter.get(
  "/incidents/:id/trail",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER"),
  wrap(async (req, res) => res.json(await trail(String(req.params.id)))),
);
examOpsRouter.post(
  "/incidents/:id/entries",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z.object({ kind: z.string(), body: z.string().max(4000) }).safeParse(req.body);
    if (!p.success) return bad(res, "Write the record.");
    res
      .status(201)
      .json(await addEntry(String(req.params.id), p.data.kind, p.data.body, req.user!.id));
  }),
);
examOpsRouter.post(
  "/incidents/:id/close",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z.object({ resolution: z.string().max(2000) }).safeParse(req.body);
    if (!p.success) return bad(res, "Record the resolution.");
    res.json(await closeIncident(String(req.params.id), p.data.resolution, req.user!.id));
  }),
);
examOpsRouter.post(
  "/incidents/:id/reopen",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) =>
    res.json(
      await reopenIncident(String(req.params.id), String(req.body?.reason ?? ""), req.user!.id),
    ),
  ),
);
// EXM023
examOpsRouter.get(
  "/time-requests",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER"),
  wrap(async (req, res) =>
    res.json(await listTimeRequests(req.query.status ? String(req.query.status) : undefined)),
  ),
);
examOpsRouter.post(
  "/time-requests",
  requireAuth,
  requireRole(...STAFF),
  wrap(async (req, res) => {
    const p = z
      .object({
        assessmentId: z.string(),
        studentUserId: z.string(),
        minutes: z.number().int(),
        reason: z.string().max(1000),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the request.");
    res.status(201).json(await requestTime(p.data, req.user!.id));
  }),
);
examOpsRouter.post(
  "/time-requests/:id/decide",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({ approve: z.boolean(), note: z.string().max(500).nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Say approve or refuse.");
    res.json(
      await decideTime(String(req.params.id), p.data.approve, p.data.note ?? null, req.user!.id),
    );
  }),
);
// EXM025
examOpsRouter.get(
  "/restriction/:assessmentId",
  requireAuth,
  requireRole(...STAFF),
  wrap(async (req, res) =>
    res.json((await getRestriction(String(req.params.assessmentId))) ?? null),
  ),
);
examOpsRouter.put(
  "/restriction/:assessmentId",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z.object({ level: z.string(), releaseAt: when }).safeParse(req.body);
    if (!p.success) return bad(res, "Pick who may open the paper.");
    res.json(
      await setRestriction(
        String(req.params.assessmentId),
        p.data.level,
        p.data.releaseAt,
        req.user!.id,
      ),
    );
  }),
);
// EXM032
examOpsRouter.get(
  "/result-holds",
  requireAuth,
  requireRole(...OFFICE, "REGISTRAR"),
  wrap(async (req, res) =>
    res.json(await listHolds(req.query.status ? String(req.query.status) : undefined)),
  ),
);
examOpsRouter.post(
  "/result-holds",
  requireAuth,
  requireRole(...OFFICE, "REGISTRAR"),
  wrap(async (req, res) => {
    const p = z
      .object({
        assessmentId: z.string(),
        studentUserId: z.string(),
        reasonCode: z.string(),
        note: z.string().max(500).nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Pick a reason.");
    res.status(201).json(await withholdResult(p.data, req.user!.id));
  }),
);
examOpsRouter.post(
  "/result-holds/:id/release",
  requireAuth,
  requireRole(...OFFICE, "REGISTRAR"),
  wrap(async (req, res) =>
    res.json(
      await releaseResult(String(req.params.id), String(req.body?.note ?? ""), req.user!.id),
    ),
  ),
);
// EXM041
examOpsRouter.get(
  "/exports",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER"),
  wrap(async (req, res) =>
    res.json(await listExports(req.query.status ? String(req.query.status) : undefined)),
  ),
);
examOpsRouter.post(
  "/exports",
  requireAuth,
  requireRole(...STAFF),
  wrap(async (req, res) => {
    const p = z
      .object({
        assessmentId: z.string(),
        kind: z.string(),
        copies: z.number().int(),
        reason: z.string().max(500),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the request.");
    res.status(201).json(await requestExport(p.data, req.user!.id));
  }),
);
examOpsRouter.post(
  "/exports/:id/decide",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({ approve: z.boolean(), note: z.string().max(500).nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Say approve or refuse.");
    res.json(
      await decideExport(String(req.params.id), p.data.approve, p.data.note ?? null, req.user!.id),
    );
  }),
);
examOpsRouter.post(
  "/exports/:id/use",
  requireAuth,
  requireRole(...STAFF),
  wrap(async (req, res) => res.json(await consumeExport(String(req.params.id), req.user!.id))),
);
// EXM043
examOpsRouter.get(
  "/bank-grants",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (_q, res) => res.json(await listBankGrants())),
);
examOpsRouter.post(
  "/bank-grants",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({ userId: z.string(), unitId: z.string(), permission: z.string(), expiresAt: when })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the grant.");
    res.status(201).json(await grantBankAccess(p.data, req.user!.id));
  }),
);
examOpsRouter.delete(
  "/bank-grants/:id",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => res.json(await revokeBankAccess(String(req.params.id), req.user!.id))),
);
// EXM049 / EXM050
examOpsRouter.get(
  "/retention",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER"),
  wrap(async (_q, res) => res.json(await retentionHistory())),
);
examOpsRouter.post(
  "/retention/run",
  requireAuth,
  requireRole("SUPER_ADMIN", "EXAMINATION_OFFICER"),
  wrap(async (req, res) => res.json(await runRetention(req.body?.dryRun !== false, req.user!.id))),
);
examOpsRouter.get(
  "/security-review",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(await securityReview(req.query.days ? Number(req.query.days) : 30)),
  ),
);
