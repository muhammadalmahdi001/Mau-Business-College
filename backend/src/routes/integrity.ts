import { Router } from "express";
import type { Role } from "@prisma/client";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  CASE_VIEW_ROLES,
  CASE_ASSIGN_ROLES,
  CASE_DECIDE_ROLES,
  CASE_OPEN_ROLES,
  CASE_ASSIGNEE_ROLES,
} from "../lib/integrity-case-rules.js";
import { openCase, assignCase, decideCase, caseTimeline } from "../lib/integrity-case-service.js";
import { visible as visibleCases } from "../lib/case-confidentiality-service.js";
import { openCase as openCaseFor } from "../lib/a45-int-kit.js";

export const integrityRouter = Router();

const caseSchema = z.object({
  studentId: z.string(),
  submissionId: z.string().optional(),
  raisedBy: z.enum(["AI_FLAG", "TRAINER", "EXAMINER"]),
  description: z.string().min(5),
});

// Note: an AI_FLAG case is opened for human review — it is never itself a finding. Nothing here auto-applies a sanction.
// A27: business rules live in lib/integrity-case-rules.ts, writes in lib/integrity-case-service.ts (errors carry `status`).
const send = (res: any, e: unknown) => {
  const status = (e as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({ message: status === 500 ? "Could not complete the request." : (e as Error).message });
};

integrityRouter.post(
  "/cases",
  requireAuth,
  requireRole(...CASE_OPEN_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = caseSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid case details." });
    try {
      res.status(201).json(await openCase(req.user!, parsed.data));
    } catch (e) {
      send(res, e);
    }
  },
);

// A45 INT017: the list is reduced to what each caller may see (full, summary or none).
integrityRouter.get(
  "/cases",
  requireAuth,
  requireRole(...CASE_VIEW_ROLES),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await visibleCases(req.user!, req.query.mine === "1"));
    } catch (e) {
      send(res, e);
    }
  },
);

// INT012 — who can be assigned.
integrityRouter.get(
  "/assignees",
  requireAuth,
  requireRole(...CASE_ASSIGN_ROLES),
  async (_req: AuthedRequest, res) => {
    res.json(
      await prisma.user.findMany({
        where: { role: { in: [...CASE_ASSIGNEE_ROLES] as Role[] } },
        select: { id: true, email: true, role: true },
        orderBy: { email: "asc" },
      }),
    );
  },
);

integrityRouter.patch(
  "/cases/:id/assign",
  requireAuth,
  requireRole(...CASE_ASSIGN_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ assigneeUserId: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Choose who to assign the case to." });
    try {
      res.json(await assignCase(req.user!, req.params.id, parsed.data.assigneeUserId));
    } catch (e) {
      send(res, e);
    }
  },
);

const decisionSchema = z.object({
  status: z.enum(["dismissed", "upheld", "appealed"]),
  sanction: z.string().max(500).optional(),
  note: z.string().min(1).max(2000),
});

// A decision needs a named human, a recorded reason, and (for upheld) a sanction.
integrityRouter.patch(
  "/cases/:id/decision",
  requireAuth,
  requireRole(...CASE_DECIDE_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Choose a decision and record the reason." });
    try {
      res.json(
        await decideCase(
          req.user!,
          req.params.id,
          parsed.data.status,
          parsed.data.sanction,
          parsed.data.note,
        ),
      );
    } catch (e) {
      send(res, e);
    }
  },
);

// INT018 — full trail of one case.
integrityRouter.get(
  "/cases/:id/timeline",
  requireAuth,
  requireRole(...CASE_VIEW_ROLES),
  async (req: AuthedRequest, res) => {
    try {
      await openCaseFor(req.user!, req.params.id, "full", "timeline");
      res.json(await caseTimeline(req.params.id));
    } catch (e) {
      send(res, e);
    }
  },
);
