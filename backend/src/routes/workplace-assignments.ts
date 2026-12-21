// A31 CBA005 — mounted at /api/workplace-assignments
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  competencyChoices,
  createAssignment,
  listForStaff,
  listForStudent,
  signOff,
  submissionsFor,
  submit,
} from "../lib/workplace-assignment-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
const STAFF = [
  "TRAINER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "EXAMINATION_OFFICER",
  "SUPER_ADMIN",
] as const;
export const workplaceAssignmentsRouter = Router();

workplaceAssignmentsRouter.get(
  "/mine",
  requireAuth,
  requireRole("STUDENT"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await listForStudent(req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
workplaceAssignmentsRouter.post(
  "/:id/submit",
  requireAuth,
  requireRole("STUDENT"),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        narrative: z.string(),
        evidenceUrl: z.string().nullish(),
        fileAssetIds: z.array(z.string()).max(5).optional(),
      })
      .safeParse(req.body);
    if (!p.success) return res.status(400).json({ message: "Please complete the submission." });
    try {
      res.status(201).json(await submit(req.user!.id, String(req.params.id), p.data));
    } catch (e) {
      sendError(res, e);
    }
  },
);

workplaceAssignmentsRouter.get(
  "/competencies",
  requireAuth,
  requireRole(...STAFF),
  async (_req: AuthedRequest, res) => {
    try {
      res.json(await competencyChoices());
    } catch (e) {
      sendError(res, e);
    }
  },
);
workplaceAssignmentsRouter.get(
  "/",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await listForStaff(req.user!.id, req.user!.role));
    } catch (e) {
      sendError(res, e);
    }
  },
);
workplaceAssignmentsRouter.post(
  "/",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        title: z.string(),
        brief: z.string(),
        workplaceContext: z.string().nullish(),
        competencyId: z.string(),
        dueAt: z.string().datetime().nullish(),
        checklistAssessmentId: z.string().nullish(),
        simulationSessionRef: z.string().nullish(),
      })
      .safeParse(req.body);
    if (!p.success)
      return res.status(400).json({ message: "Please complete the assignment form." });
    try {
      res
        .status(201)
        .json(
          await createAssignment(
            { ...p.data, dueAt: p.data.dueAt ? new Date(p.data.dueAt) : null },
            req.user!.id,
          ),
        );
    } catch (e) {
      sendError(res, e);
    }
  },
);
workplaceAssignmentsRouter.get(
  "/:id/submissions",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await submissionsFor(String(req.params.id), req.user!.id, req.user!.role));
    } catch (e) {
      sendError(res, e);
    }
  },
);
workplaceAssignmentsRouter.post(
  "/submissions/:id/sign-off",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const p = z.object({ outcome: z.string(), feedback: z.string() }).safeParse(req.body);
    if (!p.success) return res.status(400).json({ message: "Give an outcome and a comment." });
    try {
      res.json(await signOff(String(req.params.id), p.data, req.user!.id, req.user!.role));
    } catch (e) {
      sendError(res, e);
    }
  },
);
