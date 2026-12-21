// A32 GRD — mounted at /api/grade-ops.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { decideOverride, listOverrides, requestOverride } from "../lib/grade-override-service.js";
import { commitImport, listImports, previewImport } from "../lib/grade-import-service.js";
import { reconcileAssessment, reconcileCourse } from "../lib/grade-reconciliation-service.js";
import { candidates, reviewBorderline } from "../lib/borderline-review-service.js";
import { listMissing, recordTreatment } from "../lib/missing-assessment-service.js";
import {
  decideConsideration,
  listConsiderations,
  requestConsideration,
} from "../lib/special-consideration-service.js";
import { clearLink, linkCase, listLinks } from "../lib/grade-integrity-link-service.js";
import { listReassessments, recordReassessment } from "../lib/reassessment-result-service.js";
import { lockGrades, lockReport, unlockGrades } from "../lib/grade-lock-service.js";
import {
  decideReopen,
  listReopenings,
  requestReopen,
  sweepReopenings,
} from "../lib/grade-reopening-service.js";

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
const actorOf = (r: AuthedRequest) => ({ id: r.user!.id, role: r.user!.role });
const OFFICE = ["EXAMINATION_OFFICER", "REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"] as const;
const MARKERS = [...OFFICE, "TRAINER", "PROGRAMME_COORDINATOR"] as const;

export const gradeOpsRouter = Router();
// GRD014
gradeOpsRouter.get(
  "/overrides",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(await listOverrides(req.query.status ? String(req.query.status) : undefined)),
  ),
);
gradeOpsRouter.post(
  "/overrides",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({ submissionId: z.string(), newScore: z.number(), reason: z.string().max(1000) })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the override.");
    res.status(201).json(await requestOverride(p.data, actorOf(req)));
  }),
);
gradeOpsRouter.post(
  "/overrides/:id/decide",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({ approve: z.boolean(), note: z.string().max(500).nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Say approve or refuse.");
    res.json(
      await decideOverride(
        String(req.params.id),
        p.data.approve,
        p.data.note ?? null,
        actorOf(req),
      ),
    );
  }),
);
// GRD024
gradeOpsRouter.get(
  "/imports",
  requireAuth,
  requireRole(...MARKERS),
  wrap(async (req, res) =>
    res.json(
      await listImports(req.query.assessmentId ? String(req.query.assessmentId) : undefined),
    ),
  ),
);
gradeOpsRouter.post(
  "/imports/preview",
  requireAuth,
  requireRole(...MARKERS),
  wrap(async (req, res) => {
    const p = z
      .object({ assessmentId: z.string(), csv: z.string().min(3).max(400_000) })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Choose the assessment and paste the CSV.");
    res.status(201).json(await previewImport(p.data.assessmentId, p.data.csv, actorOf(req)));
  }),
);
gradeOpsRouter.post(
  "/imports/:id/commit",
  requireAuth,
  requireRole(...MARKERS),
  wrap(async (req, res) =>
    res.json(
      await commitImport(String(req.params.id), req.body?.allowPartial === true, actorOf(req)),
    ),
  ),
);
// GRD025
gradeOpsRouter.get(
  "/reconcile/assessment/:id",
  requireAuth,
  requireRole(...MARKERS, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) => res.json(await reconcileAssessment(String(req.params.id)))),
);
gradeOpsRouter.get(
  "/reconcile/course/:id",
  requireAuth,
  requireRole(...MARKERS, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) => res.json(await reconcileCourse(String(req.params.id)))),
);
// GRD033
gradeOpsRouter.get(
  "/borderline/:assessmentId",
  requireAuth,
  requireRole(...OFFICE, "TRAINER"),
  wrap(async (req, res) => res.json(await candidates(String(req.params.assessmentId)))),
);
gradeOpsRouter.post(
  "/borderline/:submissionId/review",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({ decision: z.string(), newScore: z.number().nullish(), note: z.string().max(1000) })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the review.");
    res
      .status(201)
      .json(await reviewBorderline(String(req.params.submissionId), p.data, req.user!.id));
  }),
);
// GRD034
gradeOpsRouter.get(
  "/missing/:assessmentId",
  requireAuth,
  requireRole(...MARKERS),
  wrap(async (req, res) => res.json(await listMissing(String(req.params.assessmentId)))),
);
gradeOpsRouter.post(
  "/missing",
  requireAuth,
  requireRole(...OFFICE, "TRAINER"),
  wrap(async (req, res) => {
    const p = z
      .object({
        assessmentId: z.string(),
        studentUserId: z.string(),
        treatment: z.string(),
        reason: z.string().max(500),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the form.");
    res.status(201).json(await recordTreatment(p.data, req.user!.id));
  }),
);
// GRD035
gradeOpsRouter.get(
  "/considerations",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER"),
  wrap(async (req, res) =>
    res.json(await listConsiderations(req.query.status ? String(req.query.status) : undefined)),
  ),
);
gradeOpsRouter.post(
  "/considerations",
  requireAuth,
  requireRole(...MARKERS),
  wrap(async (req, res) => {
    const p = z
      .object({
        assessmentId: z.string(),
        studentUserId: z.string(),
        kind: z.string(),
        evidenceNote: z.string().max(2000),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the request.");
    res.status(201).json(await requestConsideration(p.data, req.user!.id));
  }),
);
gradeOpsRouter.post(
  "/considerations/mine",
  requireAuth,
  requireRole("STUDENT"),
  wrap(async (req, res) => {
    const p = z
      .object({ assessmentId: z.string(), kind: z.string(), evidenceNote: z.string().max(2000) })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the request.");
    res
      .status(201)
      .json(await requestConsideration({ ...p.data, studentUserId: req.user!.id }, req.user!.id));
  }),
);
gradeOpsRouter.post(
  "/considerations/:id/decide",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({
        approve: z.boolean(),
        outcome: z.string().nullish(),
        note: z.string().max(500).nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Say approve or refuse.");
    res.json(await decideConsideration(String(req.params.id), p.data, req.user!.id));
  }),
);
// GRD036
gradeOpsRouter.get(
  "/integrity-links",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER"),
  wrap(async (req, res) =>
    res.json(await listLinks(req.query.status ? String(req.query.status) : undefined)),
  ),
);
gradeOpsRouter.post(
  "/integrity-links",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({
        submissionId: z.string(),
        caseId: z.string(),
        effect: z.string(),
        capPercent: z.number().nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the link.");
    res.status(201).json(await linkCase(p.data, req.user!.id));
  }),
);
gradeOpsRouter.post(
  "/integrity-links/:id/clear",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => res.json(await clearLink(String(req.params.id), req.user!.id))),
);
// GRD037
gradeOpsRouter.get(
  "/reassessments/:assessmentId",
  requireAuth,
  requireRole(...MARKERS, "QA_OFFICER"),
  wrap(async (req, res) => res.json(await listReassessments(String(req.params.assessmentId)))),
);
gradeOpsRouter.post(
  "/reassessments",
  requireAuth,
  requireRole(...OFFICE, "TRAINER"),
  wrap(async (req, res) => {
    const p = z
      .object({
        assessmentId: z.string(),
        studentUserId: z.string(),
        attemptScore: z.number(),
        capAtPass: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the form.");
    res.status(201).json(await recordReassessment(p.data, req.user!.id));
  }),
);
// GRD039
gradeOpsRouter.get(
  "/locks/:assessmentId/report",
  requireAuth,
  requireRole(...MARKERS, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) => res.json(await lockReport(String(req.params.assessmentId)))),
);
gradeOpsRouter.post(
  "/locks/:assessmentId",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) =>
    res
      .status(201)
      .json(
        await lockGrades(
          String(req.params.assessmentId),
          String(req.body?.reason ?? ""),
          req.user!.id,
        ),
      ),
  ),
);
gradeOpsRouter.delete(
  "/locks/:assessmentId",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) =>
    res.json(await unlockGrades(String(req.params.assessmentId), req.user!.id)),
  ),
);
// GRD040
gradeOpsRouter.get(
  "/reopenings",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(await listReopenings(req.query.status ? String(req.query.status) : undefined)),
  ),
);
gradeOpsRouter.post(
  "/reopenings",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({ assessmentId: z.string(), reason: z.string().max(1000) })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Give the assessment and the reason.");
    res.status(201).json(await requestReopen(p.data.assessmentId, p.data.reason, req.user!.id));
  }),
);
gradeOpsRouter.post(
  "/reopenings/sweep",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (_q, res) => res.json(await sweepReopenings())),
);
gradeOpsRouter.post(
  "/reopenings/:id/decide",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({ approve: z.boolean(), note: z.string().max(500).nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Say approve or refuse.");
    res.json(
      await decideReopen(String(req.params.id), p.data.approve, p.data.note ?? null, actorOf(req)),
    );
  }),
);
