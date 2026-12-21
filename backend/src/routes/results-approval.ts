import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { advanceProblem } from "../lib/results-approval-rules.js";
import { canTeachCourse } from "../lib/course-access.js";
import { finalizeCourseResults, getCourseProcessingStatus } from "../lib/results-processing.js";

// ---------------------------------------------------------------------------
// RG027 — Results approval. `ResultsApprovalChain` (examiner1 → examiner2
// → QA officer, with a comment and timestamp recorded at every stage) has
// existed in the schema since Batch 44, but nothing ever created, read, or
// advanced one — a dead model exactly like EX004's learning-outcomes.ts was
// a dead file before Batch 48. This is that wiring. It sits alongside, and
// does not replace, TP032's simpler Assessment.resultsSubmittedForApprovalAt
// single-approval flag: this is the real multi-stage sign-off the tracking
// doc calls out as missing, and reaching the final PUBLISHED stage here
// also sets Assessment.resultsApprovedAt so every existing screen that
// already reads that single flag keeps working without changes.
// ---------------------------------------------------------------------------

export const resultsApprovalRouter = Router();

const STAGE_ORDER = ["SUBMITTED", "EXAMINER_1", "EXAMINER_2", "QA_OFFICER", "PUBLISHED"] as const;

resultsApprovalRouter.post(
  "/:assessmentId/submit",
  requireAuth,
  requireRole("TRAINER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const assessment = await prisma.assessment.findUnique({
      where: { id: req.params.assessmentId },
    });
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    // A12 (EXM030): a trainer can only send their own course's results into the chain
    if (req.user!.role === "TRAINER" && !(await canTeachCourse(req.user!, assessment.courseId)))
      return res
        .status(403)
        .json({ message: "You can only submit results for courses you teach." });
    // Reuses TP032's own "all submissions graded" gate rather than
    // duplicating that check here — a trainer must already have used the
    // existing Submit-for-approval action before this richer chain starts.
    if (!assessment.resultsSubmittedForApprovalAt) {
      return res
        .status(400)
        .json({ message: "Submit this assessment for approval from the gradebook first." });
    }

    const existing = await prisma.resultsApprovalChain.findUnique({
      where: { assessmentId: assessment.id },
    });
    if (existing) {
      // A chain that was sent back can be resubmitted once the trainer has fixed what the reviewer flagged. Before this the
      // route answered 409 for ever, so "reject" was a dead end that another examiner could simply approve past.
      if (
        existing.currentStage === "SUBMITTED" &&
        existing.rejectionReason &&
        !existing.isApproved
      ) {
        const restarted = await prisma.resultsApprovalChain.update({
          where: { id: existing.id },
          data: {
            submittedBy: req.user!.id,
            submittedAt: new Date(),
            rejectionReason: null,
            examiner1Id: null,
            examiner1At: null,
            examiner1Comment: null,
            examiner2Id: null,
            examiner2At: null,
            examiner2Comment: null,
          },
        });
        await prisma.auditLog
          .create({
            data: {
              userId: req.user!.id,
              action: "RESULTS_APPROVAL_RESUBMITTED",
              entityType: "Assessment",
              entityId: assessment.id,
              metadata: { previousRejection: existing.rejectionReason },
            },
          })
          .catch(() => undefined);
        return res.json(restarted);
      }
      return res
        .status(409)
        .json({ message: "Results for this assessment are already in the approval chain." });
    }

    const chain = await prisma.resultsApprovalChain.create({
      data: {
        assessmentId: assessment.id,
        submittedBy: assessment.resultsSubmittedById ?? req.user!.id,
        currentStage: "SUBMITTED",
      },
    });
    // A23 (TRN023): starting the chain is audited and tells the first examiners that results are waiting (it did neither).
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          action: "RESULTS_APPROVAL_SUBMITTED",
          entityType: "Assessment",
          entityId: assessment.id,
          metadata: { title: assessment.title },
        },
      })
      .catch(() => undefined);
    const officers = await prisma.user.findMany({
      where: { role: "EXAMINATION_OFFICER" },
      select: { id: true },
      take: 50,
    });
    if (officers.length)
      await prisma.notification
        .createMany({
          data: officers.map((o) => ({
            userId: o.id,
            channel: "in_app",
            title: `Results waiting: ${assessment.title}`.slice(0, 120),
            body: "A trainer submitted results for examiner review.",
            sentAt: new Date(),
          })),
        })
        .catch(() => undefined);

    res.status(201).json(chain);
  },
);

// Chains waiting on the caller's role to act next. EXAMINATION_OFFICER
// covers both examiner stages (a real institution would name two distinct
// examiners; this app has one EXAMINATION_OFFICER role, so the same role
// clears both stages in sequence — still two distinct, separately-recorded
// sign-offs, just not two distinct role names).
resultsApprovalRouter.get(
  "/pending",
  requireAuth,
  requireRole("EXAMINATION_OFFICER", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const stageForRole =
      req.user!.role === "QA_OFFICER"
        ? ["EXAMINER_2"]
        : req.user!.role === "SUPER_ADMIN" || req.user!.role === "REGISTRAR"
          ? ["SUBMITTED", "EXAMINER_1", "EXAMINER_2"]
          : ["SUBMITTED", "EXAMINER_1"];

    // Batch 53 bug fix: this used to select `unit` directly off Assessment
    // (`assessment: { select: { ..., unit: {...} } }`), but Assessment has
    // no `unit` relation — only `course`, which itself has `unit`. Prisma
    // rejects an unknown field in a select, so this route 500'd on every
    // real call; it could never have returned a single chain. Fixed by
    // going through `course.unit` and reshaping to the same response shape
    // the frontend already expects, so no client change is needed.
    const chains = await prisma.resultsApprovalChain.findMany({
      where: { currentStage: { in: stageForRole } },
      include: {
        assessment: {
          select: {
            id: true,
            title: true,
            type: true,
            totalMarks: true,
            courseId: true,
            course: { select: { unit: { select: { code: true, title: true } } } },
          },
        },
      },
      orderBy: { submittedAt: "asc" },
    });

    // Chains sent back to the trainer wait for a resubmission, not for an examiner.
    const actionable = chains.filter(
      (c) => !(c.currentStage === "SUBMITTED" && c.rejectionReason && !c.isApproved),
    );
    res.json(
      actionable.map((c) => ({
        ...c,
        assessment: {
          id: c.assessment.id,
          title: c.assessment.title,
          type: c.assessment.type,
          totalMarks: c.assessment.totalMarks,
          courseId: c.assessment.courseId,
          unit: c.assessment.course.unit,
        },
      })),
    );
  },
);

resultsApprovalRouter.get(
  "/:assessmentId",
  requireAuth,
  requireRole("TRAINER", "EXAMINATION_OFFICER", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const chain = await prisma.resultsApprovalChain.findUnique({
      where: { assessmentId: req.params.assessmentId },
      include: {
        examiner1: { select: { email: true } },
        examiner2: { select: { email: true } },
        qaOfficer: { select: { email: true } },
      },
    });
    if (!chain)
      return res.status(404).json({ message: "No approval chain for this assessment yet." });
    // A12: chain comments are internal — a trainer sees only chains of courses they teach
    if (req.user!.role === "TRAINER") {
      const a = await prisma.assessment.findUnique({
        where: { id: req.params.assessmentId },
        select: { courseId: true },
      });
      if (!a || !(await canTeachCourse(req.user!, a.courseId)))
        return res
          .status(403)
          .json({ message: "You can only view approval chains for courses you teach." });
    }
    res.json(chain);
  },
);

const advanceSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  comment: z.string().min(3),
});

resultsApprovalRouter.patch(
  "/:id/advance",
  requireAuth,
  requireRole("EXAMINATION_OFFICER", "QA_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = advanceSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide a decision and a comment." });

    const chain = await prisma.resultsApprovalChain.findUnique({
      where: { id: req.params.id },
      include: { assessment: { select: { courseId: true } } },
    });
    if (!chain) return res.status(404).json({ message: "Approval chain not found." });
    if (chain.currentStage === "PUBLISHED")
      return res.status(409).json({ message: "Results are already published." });

    // Reject at any stage sends it back to the start — the trainer has to
    // resubmit after fixing whatever the reviewer flagged, never a silent
    // "stay where it was" state that could be re-approved without a fix.
    if (parsed.data.decision === "reject") {
      const updated = await prisma.resultsApprovalChain.update({
        where: { id: chain.id },
        data: {
          currentStage: "SUBMITTED",
          rejectionReason: parsed.data.comment,
          isApproved: false,
        },
      });
      await prisma.auditLog
        .create({
          data: {
            userId: req.user!.id,
            action: "RESULTS_APPROVAL_REJECTED",
            entityType: "Assessment",
            entityId: chain.assessmentId,
            metadata: { fromStage: chain.currentStage, comment: parsed.data.comment },
          },
        })
        .catch(() => undefined);
      return res.json(updated);
    }

    // A21 QA011: one pure rule decides whether this person may take the next step (separation of duties incl. the final sign-off)
    const blocked = advanceProblem(
      {
        currentStage: chain.currentStage,
        submittedBy: chain.submittedBy,
        examiner1Id: chain.examiner1Id,
        examiner2Id: chain.examiner2Id,
        rejectionReason: chain.rejectionReason,
        isApproved: chain.isApproved,
      },
      req.user!,
    );
    if (blocked)
      return res
        .status(blocked.includes("sent back") ? 409 : 403)
        .json({
          message: blocked,
          ...(blocked.includes("sent back") ? { code: "SENT_BACK" } : {}),
        });

    // Sent back and not yet resubmitted: nobody can approve until the trainer has fixed the marks and resubmitted.
    if (chain.currentStage === "SUBMITTED" && chain.rejectionReason && !chain.isApproved) {
      return res
        .status(409)
        .json({
          message:
            "These results were sent back to the trainer. They must be fixed and resubmitted first.",
          code: "SENT_BACK",
        });
    }

    if (chain.currentStage === "SUBMITTED") {
      if (chain.submittedBy === req.user!.id) {
        return res
          .status(403)
          .json({
            message: "The trainer who submitted results can't also act as their first examiner.",
          });
      }
      // A21: only move the chain if nobody else moved it since we read it (two examiners clicking at once)
      const moved = await prisma.resultsApprovalChain.updateMany({
        where: { id: chain.id, currentStage: "SUBMITTED" },
        data: {
          currentStage: "EXAMINER_1",
          examiner1Id: req.user!.id,
          examiner1At: new Date(),
          examiner1Comment: parsed.data.comment,
        },
      });
      if (!moved.count)
        return res
          .status(409)
          .json({
            message: "Someone else just acted on this chain. Reload to see where it is now.",
            code: "STALE_STAGE",
          });
      return res.json(await prisma.resultsApprovalChain.findUnique({ where: { id: chain.id } }));
    }

    if (chain.currentStage === "EXAMINER_1") {
      if (chain.examiner1Id === req.user!.id) {
        return res.status(403).json({ message: "The first examiner can't also be the second." });
      }
      const moved = await prisma.resultsApprovalChain.updateMany({
        where: { id: chain.id, currentStage: "EXAMINER_1" },
        data: {
          currentStage: "EXAMINER_2",
          examiner2Id: req.user!.id,
          examiner2At: new Date(),
          examiner2Comment: parsed.data.comment,
        },
      });
      if (!moved.count)
        return res
          .status(409)
          .json({
            message: "Someone else just acted on this chain. Reload to see where it is now.",
            code: "STALE_STAGE",
          });
      return res.json(await prisma.resultsApprovalChain.findUnique({ where: { id: chain.id } }));
    }

    if (chain.currentStage === "EXAMINER_2") {
      if (req.user!.role !== "QA_OFFICER" && req.user!.role !== "SUPER_ADMIN") {
        return res.status(403).json({ message: "Only a QA officer can give the final sign-off." });
      }
      const [updated] = await prisma.$transaction([
        prisma.resultsApprovalChain.update({
          where: { id: chain.id },
          data: {
            currentStage: "PUBLISHED",
            qaOfficerId: req.user!.id,
            qaOfficerAt: new Date(),
            qaOfficerComment: parsed.data.comment,
            isApproved: true,
          },
        }),
        prisma.assessment.update({
          where: { id: chain.assessmentId },
          data: {
            resultsApprovedAt: new Date(),
            resultsApprovedById: req.user!.id,
            resultsApprovalNote: parsed.data.comment,
          },
        }),
      ]);

      // RG025 — a QA-officer sign-off is exactly the trigger point for
      // turning approved marks into final academic records. Best-effort:
      // if this course has other assessments still pending approval,
      // finalizeCourseResults() correctly no-ops (returns all-zero counts)
      // rather than writing a partial grade, and a genuine failure here
      // must not undo the sign-off that already happened above.
      let resultsProcessing = null;
      try {
        resultsProcessing = await finalizeCourseResults(chain.assessment.courseId);
      } catch (err) {
        console.error("RG025 finalizeCourseResults failed after publish:", err);
      }

      return res.json({ ...updated, resultsProcessing });
    }

    res.status(409).json({ message: "This chain is not in a state that can be advanced." });
  },
);

// RG025 — course-level results processing status and a manual finalize
// action. The automatic path above covers a normal QA sign-off; this
// covers the edge cases: an assessment approved through the older single-
// flag path (TP032, no ResultsApprovalChain at all), a submission graded
// late after the chain already published, or a registrar/exam officer who
// wants to force a recompute after a results amendment (RG026).
resultsApprovalRouter.get(
  "/course/:courseId/status",
  requireAuth,
  requireRole("TRAINER", "EXAMINATION_OFFICER", "QA_OFFICER", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const status = await getCourseProcessingStatus(req.params.courseId);
    if (!status) return res.status(404).json({ message: "Course not found." });
    res.json(status);
  },
);

const finalizeSchema = z.object({ force: z.boolean().optional() });

resultsApprovalRouter.post(
  "/course/:courseId/finalize",
  requireAuth,
  requireRole("EXAMINATION_OFFICER", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = finalizeSchema.safeParse(req.body ?? {});
    const force = parsed.success ? Boolean(parsed.data.force) : false;

    try {
      const result = await finalizeCourseResults(req.params.courseId, { force });

      await prisma.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "RESULTS_PROCESSING_FINALIZED",
          entityType: "Course",
          entityId: req.params.courseId,
          metadata: result,
        },
      });

      return res.json(result);
    } catch (err) {
      return res
        .status(404)
        .json({ message: err instanceof Error ? err.message : "Could not finalize results." });
    }
  },
);
