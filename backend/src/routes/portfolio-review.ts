// A23 (PORT012, PORT016) — portfolio review and evidence verification. Mounted at /api/portfolio-review.
import { Router, Response } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  PORTFOLIO_REVIEW_ROLES,
  REVIEW_NOTE_MAX,
  VERIFY_METHODS,
  VERIFY_OUTCOMES,
} from "../lib/portfolio-review-rules.js";
import {
  PortfolioReviewError,
  decideReview,
  pendingForReviewer,
  recordVerification,
  reviewerMayOpen,
  submitForReview,
  verificationHistory,
} from "../lib/portfolio-review-service.js";
import { mediaUrl } from "../lib/signed-url.js";

export const portfolioReviewRouter = Router();

function fail(res: Response, e: unknown) {
  if (e instanceof PortfolioReviewError) return res.status(e.status).json({ message: e.message });
  console.error(e);
  return res.status(500).json({ message: "Something went wrong. Please try again." });
}

// Student: send one of my items for review.
portfolioReviewRouter.post("/items/:id/submit", requireAuth, async (req: AuthedRequest, res) => {
  try {
    res.json(await submitForReview(req.user!.id, req.params.id));
  } catch (e) {
    fail(res, e);
  }
});

// Reviewer queue (trainers: only their own students).
portfolioReviewRouter.get(
  "/pending",
  requireAuth,
  requireRole(...PORTFOLIO_REVIEW_ROLES),
  async (req: AuthedRequest, res) => {
    try {
      res.json(await pendingForReviewer(req.user!));
    } catch (e) {
      fail(res, e);
    }
  },
);

const decisionSchema = z.object({
  decision: z.enum(["approved", "changes_requested"]),
  note: z.string().max(REVIEW_NOTE_MAX).optional(),
});
portfolioReviewRouter.post(
  "/items/:id/review",
  requireAuth,
  requireRole(...PORTFOLIO_REVIEW_ROLES),
  async (req: AuthedRequest, res) => {
    const p = decisionSchema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ message: "Choose approve or request changes." });
    try {
      res.json(await decideReview(req.user!, req.params.id, p.data));
    } catch (e) {
      fail(res, e);
    }
  },
);

const verifySchema = z.object({
  outcome: z.enum(VERIFY_OUTCOMES),
  method: z.enum(VERIFY_METHODS),
  note: z.string().max(REVIEW_NOTE_MAX).optional(),
});
portfolioReviewRouter.post(
  "/items/:id/verify",
  requireAuth,
  requireRole(...PORTFOLIO_REVIEW_ROLES),
  async (req: AuthedRequest, res) => {
    const p = verifySchema.safeParse(req.body);
    if (!p.success)
      return res
        .status(400)
        .json({ message: "Choose the outcome and how the evidence was checked." });
    try {
      res.status(201).json(await recordVerification(req.user!, req.params.id, p.data));
    } catch (e) {
      fail(res, e);
    }
  },
);

// Verification history: the owner or a permitted reviewer.
portfolioReviewRouter.get(
  "/items/:id/verifications",
  requireAuth,
  async (req: AuthedRequest, res) => {
    try {
      res.json(await verificationHistory(req.user!, req.params.id));
    } catch (e) {
      fail(res, e);
    }
  },
);

// Short-lived link to one portfolio evidence file: its owner or a permitted reviewer of the item that holds it.
portfolioReviewRouter.get("/files/:assetId/url", requireAuth, async (req: AuthedRequest, res) => {
  const asset = await prisma.mediaAsset.findUnique({ where: { id: req.params.assetId } });
  const item = asset
    ? await prisma.portfolioItem.findFirst({
        where: { fileAssetIds: { has: asset.id } },
        select: { studentId: true },
      })
    : null;
  if (!asset || !item) return res.status(404).json({ message: "File not found." });
  const allowed =
    asset.ownerUserId === req.user!.id || (await reviewerMayOpen(req.user!, item.studentId));
  if (!allowed) return res.status(403).json({ message: "You don't have access to that file." });
  res.json({
    id: asset.id,
    name: asset.originalName,
    mimeType: asset.mimeType,
    kind: asset.kind,
    sizeBytes: asset.sizeBytes,
    url: mediaUrl(asset.id),
  });
});
