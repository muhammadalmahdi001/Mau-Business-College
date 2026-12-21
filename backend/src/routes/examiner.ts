// A18 — external examiners (IAM008, EXT007, EXT011). Rules: lib/examiner-rules.ts. Service: lib/examiner-service.ts.
// Mounted at /api/examiner. Managers appoint and end appointments; an examiner accepts, reads the papers they are
// appointed to, and writes feedback.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import { OUTCOMES } from "../lib/examiner-rules.js";
import {
  appoint,
  confidentialityTerms,
  listAppointments,
  moderationQueue,
  readPaper,
  recordOutcome,
  respond,
  revoke,
  submitFeedback,
} from "../lib/examiner-service.js";
import { listStaffPeople } from "../lib/quality-review-service.js";

export const examinerRouter = Router();
const who = (req: AuthedRequest) => ({ id: req.user!.id, role: req.user!.role });
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });

examinerRouter.get("/terms", requireAuth, (_req, res) =>
  res.json({ terms: confidentialityTerms() }),
);

// Accounts that can be appointed (picker for the exam office).
examinerRouter.get("/examiners", requireAuth, async (req: AuthedRequest, res) => {
  res.json(
    await listStaffPeople(who(req), {
      role: "EXTERNAL_EXAMINER",
      q: typeof req.query.q === "string" ? req.query.q : undefined,
    }),
  );
});

examinerRouter.get("/appointments", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await listAppointments(who(req)));
});

const appointSchema = z.object({
  examinerUserId: z.string().min(1).max(60),
  programmeId: z.string().min(1).max(60).nullable().optional(),
  courseId: z.string().min(1).max(60).nullable().optional(),
  validFrom: z.string().min(8).max(40),
  validTo: z.string().min(8).max(40),
});
examinerRouter.post("/appointments", requireAuth, async (req: AuthedRequest, res) => {
  const p = appointSchema.safeParse(req.body);
  if (!p.success) throw bad("Pick the examiner, the programme or course, and the dates.");
  res.status(201).json(await appoint(who(req), p.data));
});

examinerRouter.post("/appointments/:id/respond", requireAuth, async (req: AuthedRequest, res) => {
  const p = z
    .object({
      conflictOfInterest: z.boolean(),
      conflictNote: z.string().max(2000).nullable().optional(),
      confidentialityAccepted: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!p.success)
    throw bad("Say whether you have a conflict of interest and whether you accept the terms.");
  res.json(await respond(who(req), req.params.id, p.data));
});

examinerRouter.post("/appointments/:id/revoke", requireAuth, async (req: AuthedRequest, res) => {
  const p = z.object({ reason: z.string().max(1000) }).safeParse(req.body);
  if (!p.success) throw bad("Give a reason.");
  res.json(await revoke(who(req), req.params.id, p.data.reason));
});

examinerRouter.get("/queue", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await moderationQueue(who(req)));
});

examinerRouter.get("/assessments/:id/paper", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await readPaper(who(req), req.params.id));
});

examinerRouter.post("/assessments/:id/feedback", requireAuth, async (req: AuthedRequest, res) => {
  const p = z
    .object({ comments: z.string().max(5000), outcome: z.enum(OUTCOMES).optional() })
    .safeParse(req.body);
  if (!p.success) throw bad("Write your comments, and choose an outcome if you are ready to.");
  res.status(201).json(await submitFeedback(who(req), { assessmentId: req.params.id, ...p.data }));
});

examinerRouter.patch("/reviews/:id/outcome", requireAuth, async (req: AuthedRequest, res) => {
  const p = z
    .object({ outcome: z.enum(OUTCOMES), comments: z.string().max(5000).optional() })
    .safeParse(req.body);
  if (!p.success) throw bad("Choose approved or changes requested.");
  res.json(await recordOutcome(who(req), req.params.id, p.data));
});
