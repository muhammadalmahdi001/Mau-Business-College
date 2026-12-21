// A32 ENR — mounted at /api/enrolment-ops. Thin: every route does auth + validation, the services own the behaviour.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { prisma } from "../lib/prisma.js";
import { changeStatus, history } from "../lib/enrolment-status-history-service.js";
import { clearWindow, getWindow, setWindow } from "../lib/enrolment-window-service.js";
import {
  holdReasonList,
  liftHold,
  listHolds,
  placeHold,
} from "../lib/enrolment-access-hold-service.js";
import {
  decideCourseAccess,
  decisionLog,
  getPolicy,
  savePolicy,
} from "../lib/enrolment-access-policy-service.js";
import {
  decideLateRequest,
  listLateRequests,
  requestLateEnrolment,
} from "../lib/enrolment-late-service.js";
import {
  listExceptions,
  raiseException,
  resolveException,
} from "../lib/enrolment-exception-service.js";
import {
  grantAuditAccess,
  listAuditAccess,
  revokeAuditAccess,
} from "../lib/enrolment-audit-access-service.js";
import { allocate, allocationSummary, members } from "../lib/enrolment-allocation-service.js";
import { transferCourse } from "../lib/enrolment-transfer-service.js";
import {
  openFailures,
  raiseAlerts,
  resolveFailure,
} from "../lib/enrolment-sync-failure-service.js";
import { retryFailure } from "../lib/enrolment-sync-retry-service.js";
import { repairWithdrawals } from "../lib/enrolment-withdrawal-sync-service.js";
import { reconciliationReport } from "../lib/enrolment-reconcile-service.js";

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
const bad = (res: any, msg: string) => res.status(400).json({ message: msg });
const date = z
  .string()
  .datetime()
  .nullish()
  .transform((v) => (v ? new Date(v) : null));

export const enrolmentOpsRouter = Router();
const REG = ["REGISTRAR", "SUPER_ADMIN", "PRINCIPAL"] as const;
const OPS = ["REGISTRAR", "SUPER_ADMIN", "PRINCIPAL", "ICT_ADMIN"] as const;

// ENR013 — status history and controlled status change
enrolmentOpsRouter.get(
  "/history/:enrollmentId",
  requireAuth,
  requireRole(...OPS, "PROGRAMME_COORDINATOR", "QA_OFFICER"),
  wrap(async (req, res) => res.json(await history(String(req.params.enrollmentId)))),
);
enrolmentOpsRouter.post(
  "/status/:enrollmentId",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => {
    const p = z
      .object({ to: z.string(), reason: z.string().max(500).nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Choose the new status.");
    res.json(
      await changeStatus(String(req.params.enrollmentId), p.data.to, req.user!.id, p.data.reason),
    );
  }),
);

// ENR012 — dates
enrolmentOpsRouter.get(
  "/window/:enrollmentId",
  requireAuth,
  requireRole(...OPS),
  wrap(async (req, res) => res.json((await getWindow(String(req.params.enrollmentId))) ?? null)),
);
enrolmentOpsRouter.put(
  "/window/:enrollmentId",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => {
    const p = z.object({ startsAt: date, endsAt: date }).safeParse(req.body);
    if (!p.success) return bad(res, "Dates must be valid.");
    res.json(await setWindow(String(req.params.enrollmentId), p.data, req.user!.id));
  }),
);
enrolmentOpsRouter.delete(
  "/window/:enrollmentId",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) =>
    res.json(await clearWindow(String(req.params.enrollmentId), req.user!.id)),
  ),
);

// ENR018/019/028 — suspend, restore, explain
enrolmentOpsRouter.get(
  "/hold-reasons",
  requireAuth,
  requireRole(...OPS),
  wrap(async (_req, res) => res.json(holdReasonList())),
);
enrolmentOpsRouter.get(
  "/holds",
  requireAuth,
  requireRole(...OPS),
  wrap(async (req, res) =>
    res.json(
      await listHolds({
        status: req.query.status ? String(req.query.status) : undefined,
        enrollmentId: req.query.enrollmentId ? String(req.query.enrollmentId) : undefined,
      }),
    ),
  ),
);
enrolmentOpsRouter.post(
  "/holds/:enrollmentId",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => {
    const p = z
      .object({
        reasonCode: z.string(),
        staffNote: z.string().max(500).nullish(),
        studentMessage: z.string().max(500).nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Pick a reason.");
    res.status(201).json(await placeHold(String(req.params.enrollmentId), p.data, req.user!.id));
  }),
);
enrolmentOpsRouter.post(
  "/holds/:id/lift",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => {
    const p = z.object({ note: z.string().max(500) }).safeParse(req.body);
    if (!p.success) return bad(res, "Say why access is being restored.");
    res.json(await liftHold(String(req.params.id), p.data.note, req.user!.id));
  }),
);
// ENR028 — the student's own view of why a course is closed to them
enrolmentOpsRouter.get(
  "/my-access/:courseId",
  requireAuth,
  wrap(async (req, res) => {
    const d = await decideCourseAccess(req.user!.id, String(req.params.courseId), { log: false });
    res.json({ allowed: d.allowed, message: d.studentMessage, reason: d.reasonCode });
  }),
);

// ENR027/029 — institution policy and the decision log
enrolmentOpsRouter.get(
  "/policy",
  requireAuth,
  requireRole(...OPS, "QA_OFFICER"),
  wrap(async (_req, res) => res.json(await getPolicy())),
);
enrolmentOpsRouter.put(
  "/policy",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL", "REGISTRAR"),
  wrap(async (req, res) => res.json(await savePolicy(req.body, req.user!.id))),
);
enrolmentOpsRouter.get(
  "/access-log",
  requireAuth,
  requireRole(...OPS, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(
      await decisionLog({
        courseId: req.query.courseId ? String(req.query.courseId) : undefined,
        userId: req.query.userId ? String(req.query.userId) : undefined,
        hours: req.query.hours ? Number(req.query.hours) : undefined,
      }),
    ),
  ),
);

// ENR015 — late enrolment
enrolmentOpsRouter.get(
  "/late",
  requireAuth,
  requireRole(...REG, "PROGRAMME_COORDINATOR"),
  wrap(async (req, res) =>
    res.json(await listLateRequests(req.query.status ? String(req.query.status) : undefined)),
  ),
);
enrolmentOpsRouter.post(
  "/late",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => {
    const p = z
      .object({
        studentId: z.string(),
        unitId: z.string(),
        courseId: z.string().nullish(),
        semester: z.string().min(2),
        reason: z.string().max(1000),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the late-enrolment form.");
    res.status(201).json(await requestLateEnrolment(p.data, req.user!.id));
  }),
);
enrolmentOpsRouter.post(
  "/late/mine",
  requireAuth,
  requireRole("STUDENT"),
  wrap(async (req, res) => {
    const p = z
      .object({
        unitId: z.string(),
        courseId: z.string().nullish(),
        semester: z.string().min(2),
        reason: z.string().max(1000),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the form.");
    const st = await prisma.student.findUnique({
      where: { userId: req.user!.id },
      select: { id: true },
    });
    if (!st) return res.status(404).json({ message: "No student record for this account." });
    res.status(201).json(await requestLateEnrolment({ ...p.data, studentId: st.id }, req.user!.id));
  }),
);
enrolmentOpsRouter.post(
  "/late/:id/decide",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => {
    const p = z
      .object({ approve: z.boolean(), note: z.string().max(500).nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Say whether to approve or refuse.");
    res.json(
      await decideLateRequest(
        String(req.params.id),
        p.data.approve,
        p.data.note ?? null,
        req.user!.id,
      ),
    );
  }),
);

// ENR025 — exceptions
enrolmentOpsRouter.get(
  "/exceptions",
  requireAuth,
  requireRole(...OPS),
  wrap(async (req, res) =>
    res.json(await listExceptions(req.query.status ? String(req.query.status) : undefined)),
  ),
);
enrolmentOpsRouter.post(
  "/exceptions",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => {
    const p = z
      .object({
        studentId: z.string(),
        unitId: z.string(),
        kind: z.string(),
        reason: z.string().max(1000),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the exception form.");
    res.status(201).json(await raiseException(p.data, req.user!.id));
  }),
);
enrolmentOpsRouter.post(
  "/exceptions/:id/resolve",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => {
    const p = z.object({ note: z.string().max(1000) }).safeParse(req.body);
    if (!p.success) return bad(res, "Record the outcome.");
    res.json(await resolveException(String(req.params.id), p.data.note, req.user!.id));
  }),
);

// ENR017 — audit access
enrolmentOpsRouter.get(
  "/audit-access",
  requireAuth,
  requireRole(...REG, "QA_OFFICER"),
  wrap(async (_req, res) => res.json(await listAuditAccess())),
);
enrolmentOpsRouter.post(
  "/audit-access",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => {
    const p = z
      .object({
        auditorUserId: z.string(),
        studentId: z.string().nullish(),
        courseId: z.string().nullish(),
        purpose: z.string().max(500),
        expiresAt: z.string().datetime(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the audit access form.");
    res
      .status(201)
      .json(
        await grantAuditAccess({ ...p.data, expiresAt: new Date(p.data.expiresAt) }, req.user!.id),
      );
  }),
);
enrolmentOpsRouter.delete(
  "/audit-access/:id",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => res.json(await revokeAuditAccess(String(req.params.id), req.user!.id))),
);

// ENR006 — class and cohort allocation
enrolmentOpsRouter.get(
  "/allocation/summary",
  requireAuth,
  requireRole(...OPS, "PROGRAMME_COORDINATOR"),
  wrap(async (req, res) =>
    res.json(await allocationSummary(req.query.unitId ? String(req.query.unitId) : undefined)),
  ),
);
enrolmentOpsRouter.get(
  "/allocation/members",
  requireAuth,
  requireRole(...OPS, "PROGRAMME_COORDINATOR", "TRAINER"),
  wrap(async (req, res) => {
    if (!req.query.cohortCode) return bad(res, "Give a cohort code.");
    res.json(
      await members(
        String(req.query.cohortCode),
        req.query.classGroup ? String(req.query.classGroup) : undefined,
      ),
    );
  }),
);
enrolmentOpsRouter.put(
  "/allocation/:enrollmentId",
  requireAuth,
  requireRole(...REG, "PROGRAMME_COORDINATOR"),
  wrap(async (req, res) => {
    const p = z
      .object({
        cohortCode: z.string().max(20).nullish(),
        classGroup: z.string().max(30).nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Check the cohort and class names.");
    res.json(await allocate(String(req.params.enrollmentId), p.data, req.user!.id));
  }),
);

// ENR008 — transfer between courses of a unit
enrolmentOpsRouter.post(
  "/transfer/:enrollmentId",
  requireAuth,
  requireRole(...REG),
  wrap(async (req, res) => {
    const p = z.object({ toCourseId: z.string(), reason: z.string().max(500) }).safeParse(req.body);
    if (!p.success) return bad(res, "Choose the new course and give a reason.");
    res.json(
      await transferCourse(
        String(req.params.enrollmentId),
        p.data.toCourseId,
        p.data.reason,
        req.user!.id,
      ),
    );
  }),
);

// ENR007/014/030 — sync repair, alerts, reconciliation
enrolmentOpsRouter.get(
  "/sync/failures",
  requireAuth,
  requireRole(...OPS),
  wrap(async (_req, res) => res.json(await openFailures())),
);
enrolmentOpsRouter.post(
  "/sync/failures/:id/retry",
  requireAuth,
  requireRole(...OPS),
  wrap(async (req, res) => res.json(await retryFailure(String(req.params.id)))),
);
enrolmentOpsRouter.post(
  "/sync/failures/:id/resolve",
  requireAuth,
  requireRole(...OPS),
  wrap(async (req, res) => res.json(await resolveFailure(String(req.params.id), req.user!.id))),
);
enrolmentOpsRouter.post(
  "/sync/alerts/run",
  requireAuth,
  requireRole(...OPS),
  wrap(async (_req, res) => res.json(await raiseAlerts())),
);
enrolmentOpsRouter.post(
  "/sync/repair-withdrawals",
  requireAuth,
  requireRole(...OPS),
  wrap(async (_req, res) => res.json(await repairWithdrawals())),
);
enrolmentOpsRouter.get(
  "/reconciliation",
  requireAuth,
  requireRole(...OPS, "QA_OFFICER"),
  wrap(async (req, res) =>
    res.json(
      await reconciliationReport({
        unitId: req.query.unitId ? String(req.query.unitId) : undefined,
      }),
    ),
  ),
);
