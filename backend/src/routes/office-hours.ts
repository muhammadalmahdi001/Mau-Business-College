// A24 (LIVE026, LIVE027, CAL009, SUP032) — /api/office-hours. Slots are published through /api/trainer-self/office-hours (TP028).
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  availability,
  BookingError,
  bookConsultation,
  cancelBooking,
  myBookings,
  recordOutcome,
  trainerBookings,
} from "../lib/office-hour-booking-service.js";
import type { Response } from "express";

export const officeHoursRouter = Router();

const fail = (res: Response, err: unknown) => {
  if (err instanceof BookingError) return res.status(err.status).json({ message: err.message });
  throw err;
};

officeHoursRouter.get(
  "/availability/:trainerUserId",
  requireAuth,
  requireRole("STUDENT"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await availability(req.user!, req.params.trainerUserId));
    } catch (e) {
      fail(res, e);
    }
  },
);

const bookSchema = z.object({
  slotId: z.string().min(1),
  startsAt: z.string().datetime(),
  topic: z.string(),
});
officeHoursRouter.post(
  "/book",
  requireAuth,
  requireRole("STUDENT"),
  async (req: AuthedRequest, res) => {
    const parsed = bookSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Choose a time and say what you want to discuss." });
    try {
      res.status(201).json(await bookConsultation(req.user!, parsed.data));
    } catch (e) {
      fail(res, e);
    }
  },
);

officeHoursRouter.get(
  "/mine",
  requireAuth,
  requireRole("STUDENT"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await myBookings(req.user!));
    } catch (e) {
      fail(res, e);
    }
  },
);

officeHoursRouter.get(
  "/trainer",
  requireAuth,
  requireRole("TRAINER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    res.json(await trainerBookings(req.user!));
  },
);

officeHoursRouter.post(
  "/:id/cancel",
  requireAuth,
  requireRole("STUDENT", "TRAINER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await cancelBooking(req.user!, req.params.id));
    } catch (e) {
      fail(res, e);
    }
  },
);

officeHoursRouter.patch(
  "/:id/outcome",
  requireAuth,
  requireRole("TRAINER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ status: z.enum(["completed", "no_show"]) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Choose completed or no-show." });
    try {
      res.json(await recordOutcome(req.user!, req.params.id, parsed.data.status));
    } catch (e) {
      fail(res, e);
    }
  },
);
