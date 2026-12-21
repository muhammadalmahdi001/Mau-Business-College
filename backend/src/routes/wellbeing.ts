import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  decideAccommodation,
  myWellbeingRequests,
  staffQueue,
  updateCounselling,
  WellbeingError,
} from "../lib/wellbeing-service.js";
import {
  COUNSELLING_STATUSES,
  ACCOMMODATION_DECISIONS,
  REFERRAL_SERVICES,
} from "../lib/wellbeing-rules.js";

export const wellbeingRouter = Router();

const counsellingSchema = z.object({
  reason: z.string().min(3),
  preferredMode: z.enum(["video_call", "phone", "in_app_chat"]).default("video_call"),
});

wellbeingRouter.post("/counselling", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = counsellingSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ message: "Tell us briefly what this is about." });

  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const request = await prisma.counsellingRequest.create({
    data: { studentId: student.id, ...parsed.data },
  });
  res.status(201).json(request);
});

// A24 (WEL001) — the student sees their own requests and outcomes. Staff notes never leave the server.
wellbeingRouter.get("/mine", requireAuth, async (req: AuthedRequest, res) => {
  const out = await myWellbeingRequests(req.user!.id);
  if (!out) return res.status(404).json({ message: "No student record for this account." });
  res.json(out);
});

wellbeingRouter.get(
  "/referral-services",
  requireAuth,
  requireRole("COUNSELLOR", "SUPER_ADMIN"),
  (_req, res) => res.json(REFERRAL_SERVICES),
);

// A23 (PRV006) + A24 (WEL012): narrowed student fields, audited read, waiting time per request.
wellbeingRouter.get(
  "/counselling",
  requireAuth,
  requireRole("COUNSELLOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    res.json(await staffQueue(req.user!, "counselling"));
  },
);

const counsellingUpdateSchema = z.object({
  status: z.enum(COUNSELLING_STATUSES),
  scheduledAt: z.string().datetime().optional(),
  referredTo: z.enum(REFERRAL_SERVICES).optional(),
  note: z.string().optional(),
});
wellbeingRouter.patch(
  "/counselling/:id",
  requireAuth,
  requireRole("COUNSELLOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = counsellingUpdateSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Check the status, appointment time and referral service." });
    try {
      res.json(await updateCounselling(req.user!, req.params.id, parsed.data));
    } catch (err) {
      if (err instanceof WellbeingError)
        return res.status(err.status).json({ message: err.message });
      throw err;
    }
  },
);

const accommodationSchema = z.object({
  needDescription: z.string().min(3),
});

wellbeingRouter.post("/accommodations", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = accommodationSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ message: "Describe the accommodation you need." });

  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const request = await prisma.accommodationRequest.create({
    data: { studentId: student.id, needDescription: parsed.data.needDescription },
  });
  res.status(201).json(request);
});

wellbeingRouter.get(
  "/accommodations",
  requireAuth,
  requireRole("COUNSELLOR", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    res.json(await staffQueue(req.user!, "accommodations"));
  },
);

// A24 (trap 1): the counsellor reads this list and now decides from it too, so the staff screen and the API agree.
const decisionSchema = z.object({
  status: z.enum(ACCOMMODATION_DECISIONS),
  note: z.string().optional(),
});
wellbeingRouter.patch(
  "/accommodations/:id",
  requireAuth,
  requireRole("COUNSELLOR", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid status." });
    try {
      res.json(
        await decideAccommodation(req.user!, req.params.id, parsed.data.status, parsed.data.note),
      );
    } catch (err) {
      if (err instanceof WellbeingError)
        return res.status(err.status).json({ message: err.message });
      throw err;
    }
  },
);
