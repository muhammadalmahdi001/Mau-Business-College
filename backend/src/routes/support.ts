import { Router, type Response } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { idempotent } from "../lib/idempotency.js";
import { studentTicketView } from "../lib/learning-support.js"; // A10
import {
  SupportError,
  assignableStaff,
  createTicket,
  getOwnThread,
  getThread,
  listForStaff,
  raiserReply,
  responseTimes,
  staffReply,
  updateTicket,
} from "../lib/support-service.js"; // A16
import { pushTicket } from "../lib/support-bridge-service.js"; // A30 SUP001
import { MAX_MESSAGE, TICKET_PRIORITIES, TICKET_STATUSES } from "../lib/support-rules.js";

export const supportRouter = Router();

// A16 — staff who can open the helpdesk. COUNSELLOR/REGISTRAR/SUPER_ADMIN see every ticket; ICT_ADMIN sees technical
// tickets and its own assignments; QA_OFFICER sees only what is assigned to it (support-rules.staffTicketFilter).
const STAFF = ["COUNSELLOR", "REGISTRAR", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"] as const;

function fail(res: Response, err: unknown) {
  if (err instanceof SupportError)
    return res.status(err.status).json({ message: err.message, code: err.code });
  throw err;
}

const ticketSchema = z.object({
  subject: z.string().trim().min(2).max(200),
  body: z.string().trim().min(2).max(5000),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  category: z.enum(["learning_support", "technical", "academic_appeal", "other"]).optional(), // A10
  courseId: z.string().optional(), // A10 — which of the student's courses a learning-support request is about
});

supportRouter.post("/tickets", requireAuth, idempotent(), async (req: AuthedRequest, res) => {
  const parsed = ticketSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Fill in a subject and details." });
  try {
    const created = await createTicket(req.user!, parsed.data); // A10 — no assignee or AI-handling fields back to the student
    void pushTicket(created.id); // A30 SUP001 — best-effort copy to the shared support service; never blocks the student
    res.status(201).json(created);
  } catch (err) {
    return fail(res, err);
  }
});

// KFEAT-006 — a person's own cases and their current state.
supportRouter.get("/tickets/mine", requireAuth, async (req: AuthedRequest, res) => {
  const tickets = await prisma.helpdeskTicket.findMany({
    where: { raisedById: req.user!.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      subject: true,
      status: true,
      priority: true,
      createdAt: true,
      resolvedAt: true,
      rating: true,
    },
  });
  res.json(tickets.map(studentTicketView));
});

// A16 (SUP007) — one of my tickets with the public replies on it.
supportRouter.get("/tickets/mine/:id", requireAuth, async (req: AuthedRequest, res) => {
  try {
    res.json(await getOwnThread(req.user!.id, req.params.id));
  } catch (err) {
    return fail(res, err);
  }
});

supportRouter.post("/tickets/mine/:id/messages", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ body: z.string().trim().min(1).max(MAX_MESSAGE) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Write a message first." });
  try {
    const m = await raiserReply(req.user!.id, req.params.id, parsed.data.body);
    res.status(201).json({ id: m.id, createdAt: m.createdAt });
  } catch (err) {
    return fail(res, err);
  }
});

// KFEAT-088 — the person who raised a RESOLVED ticket rates it once (1-5).
const ratingSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
});
supportRouter.post("/tickets/:id/rating", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = ratingSchema.safeParse(req.body);
  if (!parsed.success)
    return res
      .status(400)
      .json({ message: "Rating must be a whole number from 1 to 5.", code: "BAD_REQUEST" });
  const t = await prisma.helpdeskTicket.findFirst({
    where: { id: req.params.id, raisedById: req.user!.id },
  }); // someone else's id == missing
  if (!t) return res.status(404).json({ message: "Ticket not found.", code: "NOT_FOUND" });
  if (t.status !== "resolved")
    return res
      .status(409)
      .json({ message: "You can rate a ticket once it is resolved.", code: "CONFLICT" });
  if (t.rating !== null)
    return res
      .status(409)
      .json({ message: "This ticket has already been rated.", code: "CONFLICT" });
  const updated = await prisma.helpdeskTicket.update({
    where: { id: t.id },
    data: { rating: parsed.data.rating, ratingComment: parsed.data.comment, ratedAt: new Date() },
    select: { id: true, rating: true },
  });
  res.json(updated);
});

// ---- staff side -----------------------------------------------------------------------------------------------

const listQuery = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  category: z.enum(["learning_support", "technical", "academic_appeal", "other"]).optional(),
  assignedToId: z.string().optional(),
  mine: z.enum(["true", "false"]).optional(),
});

supportRouter.get(
  "/tickets",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const q = listQuery.safeParse(req.query);
    if (!q.success) return res.status(400).json({ message: "Unknown filter." });
    res.json(await listForStaff(req.user!, { ...q.data, mine: q.data.mine === "true" }));
  },
);

// Declared before /tickets/:id so "response-times" and "staff" are not read as ticket ids.
supportRouter.get(
  "/tickets/response-times",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 90));
    res.json(await responseTimes(req.user!, days));
  },
);

supportRouter.get("/staff", requireAuth, requireRole(...STAFF), async (_req, res) => {
  res.json(await assignableStaff());
});

supportRouter.get(
  "/tickets/:id",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await getThread(req.user!, req.params.id));
    } catch (err) {
      return fail(res, err);
    }
  },
);

const messageSchema = z.object({
  body: z.string().trim().min(1).max(MAX_MESSAGE),
  internal: z.boolean().optional(),
});
supportRouter.post(
  "/tickets/:id/messages",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const parsed = messageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Write a message first." });
    try {
      res
        .status(201)
        .json(await staffReply(req.user!, req.params.id, parsed.data.body, parsed.data.internal));
    } catch (err) {
      return fail(res, err);
    }
  },
);

const updateSchema = z
  .object({
    status: z.enum(TICKET_STATUSES).optional(),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    assignedToId: z.string().nullable().optional(),
    resolutionNote: z.string().trim().max(2000).optional(),
  })
  .refine((v) => v.status || v.priority || v.assignedToId !== undefined, "Nothing to update.");

supportRouter.patch(
  "/tickets/:id",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Invalid update.", code: "BAD_REQUEST" });
    try {
      res.json(await updateTicket(req.user!, req.params.id, parsed.data));
    } catch (err) {
      return fail(res, err);
    }
  },
);
