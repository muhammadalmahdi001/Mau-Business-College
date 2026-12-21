// A18 — quality reviews (QA001-006, 010, 015, 017-019, 023-026, 030; CMP034; DASH010).
// Rules: lib/quality-review-rules.ts. Service: lib/quality-review-service.ts. Mounted at /api/quality-reviews.
// Service errors carry a status and message, which the shared error handler turns into the JSON response.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import { sendCsv, csvFileName } from "../lib/csv-export.js";
import { toCsv } from "../lib/quiz-engine.js";
import {
  EVENT_CSV_HEAD,
  REVIEW_CSV_HEAD,
  REVIEW_KINDS,
  STATUSES,
  mayView,
} from "../lib/quality-review-rules.js";
import {
  addCorrectiveAction,
  addEvidence,
  assignReview,
  createReview,
  decisionHistory,
  exportRows,
  getReview,
  listReviews,
  listStaffPeople,
  qualityDashboard,
  searchSubjects,
  searchEvidence,
  takeAction,
  updateCorrectiveAction,
} from "../lib/quality-review-service.js";

export const qualityReviewsRouter = Router();

const bad = (message: string) => Object.assign(new Error(message), { status: 400 });
const who = (req: AuthedRequest) => ({ id: req.user!.id, role: req.user!.role });

// The kinds the form offers, with the checklist codes each one answers.
qualityReviewsRouter.get("/kinds", requireAuth, (req: AuthedRequest, res) => {
  if (!mayView(req.user!.role))
    return res.status(403).json({ message: "Your role cannot see quality reviews." });
  res.json({
    kinds: REVIEW_KINDS.map((k) => ({
      key: k.key,
      label: k.label,
      subjectType: k.subjectType,
      codes: k.codes,
      description: k.description,
    })),
    statuses: STATUSES,
  });
});

// Staff picker for reviewers and action owners.
qualityReviewsRouter.get("/people", requireAuth, async (req: AuthedRequest, res) => {
  res.json(
    await listStaffPeople(who(req), {
      role: typeof req.query.role === "string" ? req.query.role : undefined,
      q: typeof req.query.q === "string" ? req.query.q : undefined,
    }),
  );
});

qualityReviewsRouter.get("/subjects", requireAuth, async (req: AuthedRequest, res) => {
  res.json(
    await searchSubjects(
      who(req),
      String(req.query.type ?? ""),
      String(req.query.q ?? "").slice(0, 80),
    ),
  );
});

qualityReviewsRouter.get("/dashboard", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await qualityDashboard(who(req)));
});

const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  kind: z.string().max(60).optional(),
  assigneeId: z.string().max(60).optional(),
  mine: z.enum(["1", "true"]).optional(),
  open: z.enum(["1", "true"]).optional(),
  overdue: z.enum(["1", "true"]).optional(),
  subjectType: z.string().max(30).optional(),
  subjectId: z.string().max(60).optional(),
});

qualityReviewsRouter.get("/", requireAuth, async (req: AuthedRequest, res) => {
  const q = listQuery.safeParse(req.query);
  if (!q.success) throw bad("Those filters are not valid.");
  const f = q.data;
  res.json(
    await listReviews(who(req), {
      status: f.status,
      kind: f.kind,
      assigneeId: f.mine ? req.user!.id : f.assigneeId,
      open: !!f.open,
      overdue: !!f.overdue,
      subjectType: f.subjectType,
      subjectId: f.subjectId,
    }),
  );
});

// QA019 — evidence repository search.
qualityReviewsRouter.get("/evidence", requireAuth, async (req: AuthedRequest, res) => {
  res.json(
    await searchEvidence(
      who(req),
      String(req.query.q ?? "").slice(0, 100),
      typeof req.query.kind === "string" ? req.query.kind : undefined,
    ),
  );
});

// QA025, QA030 — the register or its event trail as a spreadsheet.
qualityReviewsRouter.get("/export.csv", requireAuth, async (req: AuthedRequest, res) => {
  const part = req.query.part === "events" ? "events" : "reviews";
  const status =
    typeof req.query.status === "string" &&
    (STATUSES as readonly string[]).includes(req.query.status)
      ? req.query.status
      : undefined;
  const kind = typeof req.query.kind === "string" ? req.query.kind : undefined;
  const out = await exportRows(who(req), { status, kind });
  const head = part === "events" ? EVENT_CSV_HEAD : REVIEW_CSV_HEAD;
  const rows = part === "events" ? out.events : out.reviews;
  sendCsv(
    res,
    csvFileName(`quality-review-${part}-${new Date().toISOString().slice(0, 10)}`),
    toCsv([head, ...rows] as (string | number | null)[][]),
  );
});

// QA023 — decision history for one thing.
qualityReviewsRouter.get(
  "/history/:subjectType/:subjectId",
  requireAuth,
  async (req: AuthedRequest, res) => {
    res.json(await decisionHistory(who(req), req.params.subjectType, req.params.subjectId));
  },
);

const createSchema = z.object({
  kind: z.string().min(1).max(60),
  subjectId: z.string().min(1).max(60),
  title: z.string().trim().min(3).max(200),
  scope: z.string().max(2000).optional(),
  dueDate: z.string().max(40).nullable().optional(),
  nextReviewDue: z.string().max(40).nullable().optional(),
  assigneeId: z.string().max(60).nullable().optional(),
});

qualityReviewsRouter.post("/", requireAuth, async (req: AuthedRequest, res) => {
  const p = createSchema.safeParse(req.body);
  if (!p.success)
    throw bad("Choose the review type and the item under review, and give it a title.");
  res.status(201).json(await createReview(who(req), p.data));
});

// Declared before the /:id routes so the word "corrective-actions" is never read as a review id.
qualityReviewsRouter.patch(
  "/corrective-actions/:actionId",
  requireAuth,
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        status: z.enum(["open", "in_progress", "verified", "closed"]),
        evidenceUrl: z.string().max(2000).optional(),
      })
      .safeParse(req.body);
    if (!p.success) throw bad("Choose a status for the action.");
    res.json(await updateCorrectiveAction(who(req), req.params.actionId, p.data));
  },
);

qualityReviewsRouter.get("/:id", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await getReview(who(req), req.params.id));
});

qualityReviewsRouter.patch("/:id/assign", requireAuth, async (req: AuthedRequest, res) => {
  const p = z.object({ assigneeId: z.string().min(1).max(60) }).safeParse(req.body);
  if (!p.success) throw bad("Pick the reviewer.");
  res.json(await assignReview(who(req), req.params.id, p.data.assigneeId));
});

qualityReviewsRouter.post("/:id/action", requireAuth, async (req: AuthedRequest, res) => {
  const p = z
    .object({ action: z.string().max(30), note: z.string().max(4000).optional() })
    .safeParse(req.body);
  if (!p.success) throw bad("Say what you want to do with this review.");
  res.json(await takeAction(who(req), req.params.id, p.data.action, p.data.note));
});

qualityReviewsRouter.post("/:id/evidence", requireAuth, async (req: AuthedRequest, res) => {
  const p = z
    .object({
      title: z.string().max(200),
      url: z.string().max(2000),
      description: z.string().max(2000).optional(),
    })
    .safeParse(req.body);
  if (!p.success) throw bad("Give the evidence a title and a link.");
  res.status(201).json(await addEvidence(who(req), req.params.id, p.data));
});

qualityReviewsRouter.post(
  "/:id/corrective-actions",
  requireAuth,
  async (req: AuthedRequest, res) => {
    const p = z
      .object({
        description: z.string().max(2000),
        assignedToId: z.string().min(1).max(60),
        dueDate: z.string().max(40).nullable().optional(),
      })
      .safeParse(req.body);
    if (!p.success) throw bad("Describe the action and name its owner.");
    res.status(201).json(await addCorrectiveAction(who(req), req.params.id, p.data));
  },
);
