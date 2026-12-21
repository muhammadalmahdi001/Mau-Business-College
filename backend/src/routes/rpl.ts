import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { newTrackingCode } from "../lib/rpl-evidence-rules.js";
import {
  addEvidence,
  addEvidenceByCode,
  decideWithEvidence,
  listEvidence,
  publicStatus,
  reviewEvidence,
} from "../lib/rpl-evidence-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}

export const rplRouter = Router();

const applySchema = z.object({
  applicantName: z.string().min(2),
  applicantEmail: z.string().email(),
  programmeSlug: z.string(),
  experienceSummary: z.string().min(10),
});

// Public — someone applying for RPL doesn't need an account yet. This
// mirrors the flow TVETA's RPL guidance describes: evidence in, portfolio
// requested, assessor review, then a recorded decision — never an
// automatic credit award.
rplRouter.post("/apply", async (req, res) => {
  const parsed = applySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Please complete all fields." });

  const programme = await prisma.programme.findUnique({
    where: { slug: parsed.data.programmeSlug },
  });
  if (!programme) return res.status(400).json({ message: "Unknown programme." });

  const application = await prisma.rplApplication.create({
    data: {
      applicantName: parsed.data.applicantName,
      applicantEmail: parsed.data.applicantEmail,
      programmeId: programme.id,
      experienceSummary: parsed.data.experienceSummary,
      trackingCode: newTrackingCode(),
    },
  });
  res
    .status(201)
    .json({
      id: application.id,
      status: application.status,
      trackingCode: application.trackingCode,
    });
});

rplRouter.get(
  "/applications",
  requireAuth,
  requireRole("REGISTRAR", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (_req: AuthedRequest, res) => {
    const applications = await prisma.rplApplication.findMany({
      include: { programme: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(applications);
  },
);

const stageSchema = z.object({
  status: z.enum(["portfolio_requested", "assessing"]),
});

rplRouter.patch(
  "/applications/:id/stage",
  requireAuth,
  requireRole("REGISTRAR", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = stageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid stage." });
    const application = await prisma.rplApplication.update({
      where: { id: req.params.id },
      data: { status: parsed.data.status, assessorId: req.user!.id },
    });
    res.json(application);
  },
);

const decisionSchema = z.object({
  decision: z.enum(["full_credit", "partial_credit", "denied"]),
  creditedUnits: z.array(z.string()).default([]),
});

// A decision always requires a named assessor — RPL credit is never
// awarded by the system on its own.
rplRouter.patch(
  "/applications/:id/decision",
  requireAuth,
  requireRole("PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid decision." });
    try {
      res.json(
        await decideWithEvidence(
          req.params.id,
          parsed.data.decision,
          parsed.data.creditedUnits,
          req.user!.id,
        ),
      );
    } catch (err) {
      sendError(res, err);
    }
  },
);

const evidenceSchema = z.object({
  title: z.string(),
  description: z.string(),
  evidenceUrl: z.string().nullish(),
  fileAssetId: z.string().nullish(),
  competencyId: z.string().nullish(),
});

// Applicant (no account): attach evidence using the tracking code from the application receipt.
rplRouter.post("/track/:code/evidence", async (req, res) => {
  const parsed = evidenceSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ message: "Please complete the evidence form." });
  try {
    res.status(201).json(await addEvidenceByCode(req.params.code, parsed.data));
  } catch (err) {
    sendError(res, err);
  }
});

rplRouter.get("/track/:code", async (req, res) => {
  try {
    res.json(await publicStatus(req.params.code));
  } catch (err) {
    sendError(res, err);
  }
});

const STAFF = ["REGISTRAR", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"] as const;

rplRouter.get(
  "/applications/:id/evidence",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    res.json(await listEvidence(req.params.id));
  },
);

rplRouter.post(
  "/applications/:id/evidence",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const parsed = evidenceSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Please complete the evidence form." });
    try {
      res.status(201).json(await addEvidence(req.params.id, parsed.data, req.user!.id));
    } catch (err) {
      sendError(res, err);
    }
  },
);

const reviewSchema = z.object({
  status: z.enum(["accepted", "rejected"]),
  note: z.string().nullish(),
});

rplRouter.patch(
  "/evidence/:evidenceId/review",
  requireAuth,
  requireRole("PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Choose accept or reject." });
    try {
      res.json(await reviewEvidence(req.params.evidenceId, parsed.data, req.user!.id));
    } catch (err) {
      sendError(res, err);
    }
  },
);
