import { Router } from "express";
import { appealReviewerConflict } from "../lib/exam-rules.js"; // A30 APL014
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { APPEAL_OUTCOMES } from "../lib/exam-rules.js";
import { mayDecide } from "../lib/appeal-case-assignment-service.js"; // A40 APL009
import { notifyOutcome } from "../lib/appeal-outcome-notification-service.js"; // A40 APL013
import { redactList } from "../lib/appeal-confidentiality-service.js"; // A40 APL015
import { decideExamAppeal, fileAssignmentAppeal, fileExamAppeal, notifyAppealStaff, sendServiceError } from "../lib/exam-service.js";

export const appealsRouter = Router();

const appealSchema = z.object({
  type: z.enum(["grade", "disciplinary", "examination", "fee", "admission", "credit_transfer", "rpl"]),
  reason: z.string().min(10),
  evidenceUrl: z.string().url().optional(),
});

// A12 (EXM034): an appeal against a published examination result is tied to the assessment and the student's own submission.
appealsRouter.post("/exam", requireAuth, async (req: AuthedRequest, res, next) => {
  const p = z.object({ assessmentId: z.string().min(1), reason: z.string().min(10).max(4000), evidenceUrl: z.string().url().optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ message: "Pick the assessment and describe your reason (at least 10 characters)." });
  try { res.status(201).json(await fileExamAppeal(req.user!, p.data)); } catch (e) { try { sendServiceError(res, e); } catch (x) { next(x); } }
});

// A21 (ASN054): a student asks for a review of a graded assignment; the decision uses the same outcome + corrected-mark path as exams.
appealsRouter.post("/assignment", requireAuth, async (req: AuthedRequest, res, next) => {
  const p = z.object({ assignmentId: z.string().min(1), reason: z.string().min(10).max(4000), evidenceUrl: z.string().url().optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ message: "Pick the assignment and describe your reason (at least 10 characters)." });
  try { res.status(201).json(await fileAssignmentAppeal(req.user!, p.data)); } catch (e) { try { sendServiceError(res, e); } catch (x) { next(x); } }
});

appealsRouter.patch("/:id/exam-decision", requireAuth, requireRole("REGISTRAR", "EXAMINATION_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  const p = z.object({ outcome: z.enum(APPEAL_OUTCOMES as unknown as [string, ...string[]]), decision: z.string().min(2).max(2000), proposedScore: z.number().min(0).nullable().optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ message: "Give an outcome and a decision." });
  try { await mayDecide(req.user!, req.params.id); const out = await decideExamAppeal(req.user!, req.params.id, p.data); await notifyOutcome(req.params.id).catch(() => undefined); res.json(out); } catch (e) { try { sendServiceError(res, e); } catch (x) { next(x); } }
});

appealsRouter.post("/", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = appealSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Describe your appeal and the reason for it." });
  if (parsed.data.type === "examination" || parsed.data.type === "grade") return res.status(400).json({ message: "Appeals about a result are filed against the assessment — use the exam appeal form.", code: "USE_EXAM_APPEAL" });

  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const appeal = await prisma.appeal.create({
    data: { studentId: student.id, ...parsed.data },
  });
  await prisma.auditLog.create({ data: { userId: req.user!.id, action: "APPEAL_FILED", entityType: "Appeal", entityId: appeal.id } }).catch(() => undefined);
  await notifyAppealStaff(parsed.data.type, `A ${parsed.data.type.replace("_", " ")} appeal was filed`, parsed.data.reason);
  res.status(201).json(appeal);
});

appealsRouter.get("/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const appeals = await prisma.appeal.findMany({
    where: { studentId: student.id },
    orderBy: { createdAt: "desc" },
  });
  res.json(appeals);
});

appealsRouter.get(
  "/",
  requireAuth,
  // A22 (APL001): QA and the regulatory inspector may read the list (the page lists them); only the decision routes below are restricted further.
  requireRole("REGISTRAR", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "SUPER_ADMIN", "QA_OFFICER", "REGULATORY_INSPECTOR"),
  async (req: AuthedRequest, res) => {
    const appeals = await prisma.appeal.findMany({
      include: { student: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(await redactList(req.user!, appeals));
  }
);

const decisionSchema = z.object({ decision: z.string().min(2) });

appealsRouter.patch(
  "/:id/decision",
  requireAuth,
  requireRole("REGISTRAR", "EXAMINATION_OFFICER", "FINANCE_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Provide a decision." });

    const existing = await prisma.appeal.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Appeal not found." });
    if (existing.status === "decided") return res.status(409).json({ message: "This appeal was already decided." });
    if (existing.assessmentId || existing.assignmentId) return res.status(400).json({ message: "Result appeals are decided with an outcome — use the exam decision.", code: "USE_EXAM_DECISION" });
    // A30 APL014 — same conflict rule as result appeals: nobody decides their own appeal
    const appellant = await prisma.student.findUnique({ where: { id: existing.studentId }, select: { userId: true } });
    const conflict = appealReviewerConflict({ deciderId: req.user!.id, markerId: null, studentUserId: appellant?.userId ?? "" });
    if (conflict) return res.status(403).json({ message: conflict, code: "REVIEWER_CONFLICT" });
    // finance officers decide fee appeals only
    if (req.user!.role === "FINANCE_OFFICER" && existing.type !== "fee") return res.status(403).json({ message: "Finance officers decide fee appeals only." });
    { const g = await mayDecide(req.user!, req.params.id).catch((e: Error) => e); if (g !== true) return res.status(403).json({ message: (g as Error).message }); } // A40 APL009
    const appeal = await prisma.appeal.update({
      where: { id: req.params.id },
      data: {
        status: "decided",
        decision: parsed.data.decision,
        decidedById: req.user!.id,
        decidedAt: new Date(),
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: "APPEAL_DECIDED",
        entityType: "Appeal",
        entityId: appeal.id,
      },
    });

    const owner = await prisma.student.findUnique({ where: { id: appeal.studentId }, select: { userId: true } });
    if (owner) await prisma.notification.create({ data: { userId: owner.userId, channel: "in_app", title: "Your appeal has been decided", body: parsed.data.decision.slice(0, 500), sentAt: new Date() } }).catch(() => undefined);
    await notifyOutcome(appeal.id).catch(() => undefined); // A40 APL013 (once only)
    res.json(appeal);
  }
);
