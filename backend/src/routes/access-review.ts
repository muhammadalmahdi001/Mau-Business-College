// A19 (ADM031) — user access review. Rules: lib/access-review-rules.ts. Service: lib/access-review-service.ts. Mounted at /api/access-review.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import { sendCsv, csvFileName } from "../lib/csv-export.js";
import { toCsv } from "../lib/quiz-engine.js";
import { DECISIONS, FLAG_LABEL } from "../lib/access-review-rules.js";
import { decisionHistory, listForReview, recordDecision } from "../lib/access-review-service.js";

export const accessReviewRouter = Router();
const who = (req: AuthedRequest) => ({ id: req.user!.id, role: req.user!.role });
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });

accessReviewRouter.get("/", requireAuth, async (req: AuthedRequest, res) => {
  res.json(
    await listForReview(who(req), {
      staleDays: Number(req.query.staleDays) || undefined,
      onlyFlagged: req.query.flagged === "true",
    }),
  );
});

accessReviewRouter.get("/export.csv", requireAuth, async (req: AuthedRequest, res) => {
  const out = await listForReview(who(req), {
    staleDays: Number(req.query.staleDays) || undefined,
  });
  sendCsv(
    res,
    csvFileName("access-review"),
    toCsv([
      [
        "Email",
        "Role",
        "Active",
        "Last sign-in",
        "Days inactive",
        "MFA",
        "Flags",
        "Last review",
        "Last decision",
      ],
      ...out.rows.map((r) => [
        r.email,
        r.role,
        r.isActive ? "yes" : "no",
        r.lastLoginAt?.toISOString() ?? "never",
        r.daysInactive,
        r.mfaEnabled ? "yes" : "no",
        r.flags.map((f) => FLAG_LABEL[f]).join("; "),
        r.lastReviewAt?.toISOString() ?? "",
        r.lastDecision ?? "",
      ]),
    ]),
  );
});

const decisionBody = z.object({
  decision: z.enum(DECISIONS),
  note: z.string().max(500).optional(),
});
accessReviewRouter.post("/:userId/decision", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = decisionBody.safeParse(req.body);
  if (!parsed.success) throw bad("Choose keep or deactivate, with a note of up to 500 characters.");
  res
    .status(201)
    .json(
      await recordDecision(
        who(req),
        req.params.userId,
        parsed.data.decision,
        parsed.data.note ?? "",
      ),
    );
});

accessReviewRouter.get("/:userId/history", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await decisionHistory(who(req), req.params.userId));
});
