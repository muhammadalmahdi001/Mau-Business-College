// A31 CMP — mounted at /api/competency-map
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import * as S from "../lib/curriculum-map-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
const EDIT = ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"] as const;
const READ = [
  "SUPER_ADMIN",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
  "TRAINER",
  "EXAMINATION_OFFICER",
] as const;
export const competencyMapRouter = Router();
const wrap =
  (fn: (req: AuthedRequest) => Promise<unknown>, status = 200) =>
  async (req: AuthedRequest, res: any) => {
    try {
      res.status(status).json(await fn(req));
    } catch (e) {
      sendError(res, e);
    }
  };
const bodyErr = (res: any) => res.status(400).json({ message: "Please complete the form." });

competencyMapRouter.get(
  "/competencies",
  requireAuth,
  requireRole(...READ),
  wrap(() => S.listCompetencies()),
);
competencyMapRouter.get(
  "/competencies/:id",
  requireAuth,
  requireRole(...READ),
  wrap((r) => S.getMap(String(r.params.id))),
);
competencyMapRouter.post(
  "/competencies/:id/elements",
  requireAuth,
  requireRole(...EDIT),
  async (req: AuthedRequest, res) => {
    const p = z.object({ text: z.string() }).safeParse(req.body);
    if (!p.success) return bodyErr(res);
    return wrap((r) => S.addElement(String(r.params.id), p.data.text, r.user!.id), 201)(req, res);
  },
);
competencyMapRouter.post(
  "/elements/:id/move",
  requireAuth,
  requireRole(...EDIT),
  async (req: AuthedRequest, res) => {
    const p = z.object({ position: z.number().int().min(1) }).safeParse(req.body);
    if (!p.success) return bodyErr(res);
    return wrap((r) => S.moveElement(String(r.params.id), p.data.position))(req, res);
  },
);
competencyMapRouter.delete(
  "/elements/:id",
  requireAuth,
  requireRole(...EDIT),
  wrap((r) => S.deleteElement(String(r.params.id))),
);
competencyMapRouter.post(
  "/elements/:id/criteria",
  requireAuth,
  requireRole(...EDIT),
  async (req: AuthedRequest, res) => {
    const p = z.object({ text: z.string(), kind: z.string() }).safeParse(req.body);
    if (!p.success) return bodyErr(res);
    return wrap((r) => S.addCriterion(String(r.params.id), p.data), 201)(req, res);
  },
);
competencyMapRouter.delete(
  "/criteria/:id",
  requireAuth,
  requireRole(...EDIT),
  wrap((r) => S.deleteCriterion(String(r.params.id))),
);
competencyMapRouter.post(
  "/criteria/:id/assessments",
  requireAuth,
  requireRole(...EDIT),
  async (req: AuthedRequest, res) => {
    const p = z.object({ assessmentId: z.string() }).safeParse(req.body);
    if (!p.success) return bodyErr(res);
    return wrap((r) => S.linkAssessment(String(r.params.id), p.data.assessmentId, r.user!.id), 201)(
      req,
      res,
    );
  },
);
competencyMapRouter.delete(
  "/criteria/:id/assessments/:assessmentId",
  requireAuth,
  requireRole(...EDIT),
  wrap((r) => S.unlinkAssessment(String(r.params.id), String(r.params.assessmentId))),
);
competencyMapRouter.post(
  "/competencies/:id/assessors",
  requireAuth,
  requireRole(...EDIT),
  async (req: AuthedRequest, res) => {
    const p = z.object({ userId: z.string() }).safeParse(req.body);
    if (!p.success) return bodyErr(res);
    return wrap((r) => S.addAssessor(String(r.params.id), p.data.userId, r.user!.id), 201)(
      req,
      res,
    );
  },
);
competencyMapRouter.delete(
  "/assessors/:id",
  requireAuth,
  requireRole(...EDIT),
  wrap((r) => S.removeAssessor(String(r.params.id))),
);
competencyMapRouter.get(
  "/history",
  requireAuth,
  requireRole(...READ),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({ studentId: z.string().min(1), competencyId: z.string().min(1) })
      .safeParse(req.query);
    if (!p.success) return res.status(400).json({ message: "Say which student and competency." });
    return wrap(() => S.statusHistory(p.data.studentId, p.data.competencyId))(req, res);
  },
);
competencyMapRouter.get(
  "/programmes/:id/export.csv",
  requireAuth,
  requireRole("SUPER_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "QA_OFFICER"),
  async (req, res) => {
    try {
      const csv = await S.exportCsv(String(req.params.id));
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="curriculum-map.csv"');
      res.send(csv);
    } catch (e) {
      sendError(res, e);
    }
  },
);
