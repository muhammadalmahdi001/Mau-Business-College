// A18 (ENR005) — enrolment requests and approval. Mounted at /api/enrolment-requests.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import {
  cancel,
  decide,
  listRequests,
  requestEnrolment,
} from "../lib/enrolment-approval-service.js";
import { REQUEST_STATUSES } from "../lib/enrolment-approval-rules.js";

export const enrolmentRequestsRouter = Router();
const who = (req: AuthedRequest) => ({ id: req.user!.id, role: req.user!.role });
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });

enrolmentRequestsRouter.get("/", requireAuth, async (req: AuthedRequest, res) => {
  const s =
    typeof req.query.status === "string" &&
    (REQUEST_STATUSES as readonly string[]).includes(req.query.status)
      ? req.query.status
      : undefined;
  res.json(await listRequests(who(req), s));
});

enrolmentRequestsRouter.post("/", requireAuth, async (req: AuthedRequest, res) => {
  const p = z
    .object({
      studentId: z.string().max(60).optional(),
      studentNumber: z.string().max(40).optional(),
      unitId: z.string().min(1).max(60),
      courseId: z.string().max(60).nullable().optional(),
      semester: z.string().min(2).max(30),
      reason: z.string().max(1000).optional(),
    })
    .safeParse(req.body);
  if (!p.success) throw bad("Choose the unit and the semester.");
  res.status(201).json(await requestEnrolment(who(req), p.data));
});

enrolmentRequestsRouter.post("/:id/decision", requireAuth, async (req: AuthedRequest, res) => {
  const p = z
    .object({
      decision: z.enum(["approve", "reject"]),
      note: z.string().max(1000).optional(),
      overridePrerequisite: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!p.success) throw bad("Choose approve or reject.");
  res.json(
    await decide(
      who(req),
      req.params.id,
      p.data.decision,
      p.data.note,
      p.data.overridePrerequisite,
    ),
  );
});

enrolmentRequestsRouter.post("/:id/cancel", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await cancel(who(req), req.params.id));
});
