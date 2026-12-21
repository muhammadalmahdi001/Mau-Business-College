import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import { PEER_REVIEW_STAFF } from "../lib/access.js";
import { isEnrolledInCourse, isLearnerRole } from "../lib/course-access.js";
import { peerReviewVerdict } from "../lib/assignment-access.js";
import { loadPeerAllocation } from "../lib/peer-allocation-db.js"; // A10
import { anonymiseReviews, anonymousWork, peerAllocationVerdict } from "../lib/peer-allocation.js";

export const peerReviewRouter = Router();

import {
  editReview,
  flagReview,
  flaggedQueue,
  moderate,
} from "../lib/peer-review-moderation-service.js"; // A30 COL024
function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}

const reviewSchema = z.object({
  submissionId: z.string(),
  score: z.number().min(0).max(100).optional(),
  comment: z.string().min(3),
});

// LMS033 — peer assessment. Deliberately does not touch Submission.score —
// a peer review is feedback, never the official grade. Only a trainer can
// set the grade that counts (see exams.ts).
// A7 (ASN033): before, any signed-in account — any role, any course — could review any submission id, including exam scripts and
// drafts, as often as it liked. Now: handed-in assignment work only, by classmates on the same course or teaching staff, once each,
// never on your own or your group's work. NOTE: there is still no reviewer-allocation step and no screen that shows a student a
// peer's work, so peer review is not yet usable end to end (this row stays "Gap found" in the checklist).
peerReviewRouter.post("/", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ message: "Leave a comment (and optional score) for your peer." });

  const submission = await prisma.submission.findUnique({
    where: { id: parsed.data.submissionId },
    select: {
      studentUserId: true,
      isDraft: true,
      assignmentId: true,
      groupId: true,
      assignment: { select: { courseId: true } },
    },
  });
  const u = req.user!;
  const staff = PEER_REVIEW_STAFF.has(u.role);
  const enrolled =
    !!submission?.assignment &&
    isLearnerRole(u.role) &&
    (await isEnrolledInCourse(u.id, submission.assignment.courseId));
  const myGroups = submission?.assignmentId
    ? await prisma.assignmentGroupMember.findMany({
        where: { studentUserId: u.id, assignmentId: submission.assignmentId },
        select: { groupId: true },
      })
    : [];
  const already = submission
    ? (await prisma.peerReview.count({
        where: { submissionId: parsed.data.submissionId, reviewerUserId: u.id },
      })) > 0
    : false;
  const verdict = peerReviewVerdict({
    reviewerId: u.id,
    reviewerIsStaff: staff,
    reviewerEnrolled: enrolled,
    reviewerGroupIds: new Set(myGroups.map((g) => g.groupId)),
    submission,
    alreadyReviewed: already,
  });
  if (!verdict.ok) return res.status(verdict.status).json({ message: verdict.message });

  // A10 — once peer review is switched on for the assignment, students review only the work they were given, after the deadline
  const alloc = await loadPeerAllocation(submission!.assignmentId!);
  if (alloc?.enabled || !staff) {
    const gate = peerAllocationVerdict({
      enabled: !!alloc?.enabled,
      windowOpen: !!alloc?.windowOpen,
      isStaff: staff,
      allocated: new Set(alloc?.allocation.get(u.id) ?? []),
      submissionId: parsed.data.submissionId,
    });
    if (!gate.ok) return res.status(gate.status).json({ message: gate.message });
  }

  const review = await prisma.peerReview.create({
    data: { ...parsed.data, reviewerUserId: u.id },
  });
  res.status(201).json(review);
});

peerReviewRouter.get("/submission/:submissionId", requireAuth, async (req: AuthedRequest, res) => {
  // KSEC-007 — the author, a reviewer of it, or teaching/exam staff.
  const sub = await prisma.submission.findUnique({
    where: { id: req.params.submissionId },
    select: { studentUserId: true, peerReviews: { select: { reviewerUserId: true } } },
  });
  const u = req.user!;
  if (
    !sub ||
    (sub.studentUserId !== u.id &&
      !sub.peerReviews.some((r) => r.reviewerUserId === u.id) &&
      !PEER_REVIEW_STAFF.has(u.role))
  )
    return res.status(404).json({ message: "Submission not found.", code: "NOT_FOUND" });
  const reviews = await prisma.peerReview.findMany({
    where: {
      submissionId: req.params.submissionId,
      ...(PEER_REVIEW_STAFF.has(u.role) ? {} : { hidden: false }),
    }, // A30: moderators' hidden reviews stay out of student views
    orderBy: { createdAt: "desc" },
  });
  // A10 — the author never learns who wrote a review; staff (and a reviewer reading the thread) still see reviewer ids
  if (!PEER_REVIEW_STAFF.has(u.role) && sub.studentUserId === u.id)
    return res.json(anonymiseReviews(reviews));
  res.json(reviews);
});

// A10 (STU036) — the work this student was given to review for one assignment, without names, with their own review if written.
peerReviewRouter.get("/assigned/:assignmentId", requireAuth, async (req: AuthedRequest, res) => {
  const alloc = await loadPeerAllocation(req.params.assignmentId);
  if (
    !alloc ||
    !isLearnerRole(req.user!.role) ||
    !(await isEnrolledInCourse(req.user!.id, alloc.assignment.courseId))
  )
    return res.status(404).json({ message: "Assignment not found." });
  if (!alloc.enabled)
    return res.json({ enabled: false, open: false, title: alloc.assignment.title, items: [] });
  if (!alloc.windowOpen)
    return res.json({
      enabled: true,
      open: false,
      opensAt:
        alloc.assignment.cutoffAt && alloc.assignment.lateMode !== "NONE"
          ? alloc.assignment.cutoffAt
          : alloc.assignment.dueAt,
      title: alloc.assignment.title,
      items: [],
    });
  const ids = alloc.allocation.get(req.user!.id) ?? [];
  const mine = await prisma.peerReview.findMany({
    where: { reviewerUserId: req.user!.id, submissionId: { in: ids } },
    select: { submissionId: true, score: true, comment: true },
  });
  const by = new Map(mine.map((m) => [m.submissionId, m]));
  const bySub = new Map(alloc.subs.map((x) => [x.id, x]));
  const files = await prisma.mediaAsset.findMany({
    where: { id: { in: ids.flatMap((i) => bySub.get(i)?.fileAssetIds ?? []) } },
    select: { id: true, originalName: true },
  });
  const name = new Map(files.map((f) => [f.id, f.originalName]));
  res.json({
    enabled: true,
    open: true,
    title: alloc.assignment.title,
    perStudent: alloc.assignment.peerReviewsPerStudent,
    items: ids.flatMap((id, i) => {
      const sub = bySub.get(id);
      if (!sub) return [];
      const w = anonymousWork(sub, i);
      return [
        {
          ...w,
          files: w.fileAssetIds.map((f) => ({ assetId: f, name: name.get(f) ?? "File" })),
          myReview: by.get(id) ?? null,
        },
      ];
    }),
  });
});

// A10 (STU036) — reviews other students left on this student's own work for one assignment, anonymised.
peerReviewRouter.get("/received/:assignmentId", requireAuth, async (req: AuthedRequest, res) => {
  const a = await prisma.assignment.findUnique({
    where: { id: req.params.assignmentId },
    select: { courseId: true },
  });
  if (!a || !isLearnerRole(req.user!.role) || !(await isEnrolledInCourse(req.user!.id, a.courseId)))
    return res.status(404).json({ message: "Assignment not found." });
  const groups = await prisma.assignmentGroupMember.findMany({
    where: { assignmentId: req.params.assignmentId, studentUserId: req.user!.id },
    select: { groupId: true },
  });
  const sub = await prisma.submission.findFirst({
    where: {
      assignmentId: req.params.assignmentId,
      isDraft: false,
      OR: [
        { studentUserId: req.user!.id },
        ...(groups.length ? [{ groupId: { in: groups.map((g) => g.groupId) } }] : []),
      ],
    },
    select: { id: true },
  });
  if (!sub) return res.json([]);
  res.json(
    anonymiseReviews(
      await prisma.peerReview.findMany({
        where: { submissionId: sub.id, hidden: false },
        orderBy: { createdAt: "desc" },
      }),
    ),
  );
});

// A30 COL024 — reviewer edits own review (24h, not once reported); author reports; staff moderate.
peerReviewRouter.patch("/:id", requireAuth, async (req: AuthedRequest, res) => {
  const p = z
    .object({ comment: z.string(), score: z.number().min(0).max(100).nullish() })
    .safeParse(req.body);
  if (!p.success) return res.status(400).json({ message: "Leave a comment for your peer." });
  try {
    res.json(await editReview(req.params.id, req.user!.id, p.data));
  } catch (e) {
    sendError(res, e);
  }
});
peerReviewRouter.post("/:id/report", requireAuth, async (req: AuthedRequest, res) => {
  const p = z.object({ reason: z.string() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ message: "Say what is wrong with the review." });
  try {
    res.status(201).json(await flagReview(req.params.id, req.user!.id, p.data.reason));
  } catch (e) {
    sendError(res, e);
  }
});
const MODERATORS = new Set([
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
]);
peerReviewRouter.get("/moderation/queue", requireAuth, async (req: AuthedRequest, res) => {
  if (!MODERATORS.has(req.user!.role)) return res.status(403).json({ message: "Not allowed." });
  res.json(await flaggedQueue());
});
peerReviewRouter.post("/:id/moderate", requireAuth, async (req: AuthedRequest, res) => {
  if (!MODERATORS.has(req.user!.role)) return res.status(403).json({ message: "Not allowed." });
  const p = z.object({ hide: z.boolean(), note: z.string() }).safeParse(req.body);
  if (!p.success)
    return res.status(400).json({ message: "Choose hide or keep, and write a note." });
  try {
    res.json(await moderate(req.params.id, req.user!.id, p.data));
  } catch (e) {
    sendError(res, e);
  }
});
