import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { DEFAULT_SETTING, evaluationState, isEarliestResponse, settingProblems, submissionBlock, summarise, MAX_COMMENT_LENGTH } from "../lib/course-evaluation.js";
import { enrolledStudentFor, getEvaluationSetting } from "../lib/course-evaluation-db.js";
import { hiddenIds } from "../lib/feedback-moderation-service.js"; // A35 FDB016
import { courseCommentAccess } from "../lib/feedback-confidentiality-service.js"; // A35 FDB015
import { ACTION_STATUSES, actionSummary, checkNewAction, orderActions, transitionProblem, type ActionStatus } from "../lib/improvement-actions.js";

// QA roles that configure and read course evaluations.
const EVALUATION_ROLES = ["QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "SUPER_ADMIN", "ICT_ADMIN"];
// A22 (QA017): oversight roles the Course Evaluations page lists may read evaluations and improvement plans; only EVALUATION_ROLES change anything.
const EVALUATION_READ_ROLES = [...EVALUATION_ROLES, "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGULATORY_INSPECTOR", "HR_OFFICER"];

export const feedbackRouter = Router();

const feedbackSchema = z.object({
  courseId: z.string(),
  type: z.enum(["course", "trainer"]),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(MAX_COMMENT_LENGTH).optional(),
});

// LMS031/QA032 — course surveys. One submission per student per course per
// type, so a student can rate the course once and the trainer once, but
// can't flood either.
feedbackRouter.post("/", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Rate from 1 to 5." });

  // A6b (CRS041): only a student enrolled in this course may rate it, and only while its evaluation is open.
  const mine = await enrolledStudentFor(req.user!.id, parsed.data.courseId);
  if (!mine) return res.status(403).json({ message: "Only students enrolled in this course can rate it." });

  const existing = await prisma.courseFeedback.findFirst({
    where: { courseId: parsed.data.courseId, studentId: mine.studentId, type: parsed.data.type },
  });
  const setting = await getEvaluationSetting(parsed.data.courseId);
  const block = submissionBlock(setting, new Date(), { type: parsed.data.type, comment: parsed.data.comment }, { hasTrainer: !!mine.course.trainerId, alreadySubmitted: !!existing });
  if (block) return res.status(block.status).json({ message: block.message });

  const feedback = await prisma.courseFeedback.create({
    data: { ...parsed.data, comment: parsed.data.comment || null, studentId: mine.studentId },
  });
  // A10 — two requests at once both pass the check above; keep the earliest, drop this one if it lost
  const rows = await prisma.courseFeedback.findMany({ where: { courseId: parsed.data.courseId, studentId: mine.studentId, type: parsed.data.type }, select: { id: true, createdAt: true } });
  if (!isEarliestResponse(rows, feedback.id)) {
    await prisma.courseFeedback.delete({ where: { id: feedback.id } }).catch(() => undefined);
    return res.status(409).json({ message: "You've already submitted this feedback." });
  }
  // The audit row records that feedback was given, never the rating or who it is about, so it cannot identify the response.
  await prisma.auditLog.create({ data: { userId: req.user!.id, action: "COURSE_EVALUATION_SUBMITTED", entityType: "Course", entityId: parsed.data.courseId, metadata: { type: parsed.data.type } } }).catch(() => undefined);
  res.status(201).json({ id: feedback.id, type: feedback.type });
});

// A6b (CRS041) — what the student's evaluation form needs: is it open, what does it ask, what has this student already sent.
feedbackRouter.get("/course/:courseId/mine", requireAuth, async (req: AuthedRequest, res) => {
  const mine = await enrolledStudentFor(req.user!.id, req.params.courseId);
  if (!mine) return res.status(404).json({ message: "Course not found." });
  const setting = await getEvaluationSetting(req.params.courseId);
  const state = evaluationState(setting, new Date());
  const given = await prisma.courseFeedback.findMany({ where: { courseId: req.params.courseId, studentId: mine.studentId }, select: { type: true } });
  res.json({
    open: state.open, reason: state.reason, closesAt: setting.closesAt,
    askTrainerRating: setting.askTrainerRating && !!mine.course.trainerId, allowComments: setting.allowComments,
    submitted: given.map((g) => g.type),
  });
});

// A6b (CRS041) — every live course with its evaluation status and response counts, so QA can configure a course before any
// feedback exists (courses-with-feedback only lists courses that already have responses).
feedbackRouter.get("/courses", requireAuth, requireRole(...EVALUATION_READ_ROLES), async (_req: AuthedRequest, res) => {
  const [courses, grouped, settings] = await Promise.all([
    prisma.course.findMany({ where: { isTemplate: false, archivedAt: null }, include: { unit: { select: { code: true } }, trainer: { select: { fullName: true } } }, orderBy: { title: "asc" }, take: 1000 }),
    prisma.courseFeedback.groupBy({ by: ["courseId"], _count: { _all: true } }),
    prisma.courseEvaluationSetting.findMany(),
  ]);
  const counts = new Map(grouped.map((g) => [g.courseId, g._count._all]));
  const byCourse = new Map(settings.map((x) => [x.courseId, x]));
  const now = new Date();
  res.json(courses.map((c) => {
    const st = byCourse.get(c.id);
    const state = evaluationState(st ? { enabled: st.enabled, opensAt: st.opensAt, closesAt: st.closesAt, askTrainerRating: st.askTrainerRating, allowComments: st.allowComments, minResponses: st.minResponses } : DEFAULT_SETTING, now);
    return { id: c.id, title: c.title, unitCode: c.unit.code, trainerName: c.trainer?.fullName ?? null, responses: counts.get(c.id) ?? 0, open: state.open, reason: state.reason };
  }));
});

// A6b (CRS041) — evaluation settings for a course (QA / programme staff).
feedbackRouter.get("/course/:courseId/settings", requireAuth, requireRole(...EVALUATION_READ_ROLES), async (req: AuthedRequest, res) => {
  const course = await prisma.course.findUnique({ where: { id: req.params.courseId }, select: { id: true, title: true } });
  if (!course) return res.status(404).json({ message: "Course not found." });
  res.json({ course, settings: await getEvaluationSetting(course.id) });
});

const settingsSchema = z.object({
  enabled: z.boolean().optional(),
  opensAt: z.string().datetime().nullable().optional(),
  closesAt: z.string().datetime().nullable().optional(),
  askTrainerRating: z.boolean().optional(),
  allowComments: z.boolean().optional(),
  minResponses: z.number().int().min(1).max(50).optional(),
}).refine((d) => Object.keys(d).length > 0, { message: "Nothing to change." });

feedbackRouter.put("/course/:courseId/settings", requireAuth, requireRole(...EVALUATION_ROLES), async (req: AuthedRequest, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Check the evaluation settings (minimum responses is 1 to 50; dates must be ISO dates)." });
  const course = await prisma.course.findUnique({ where: { id: req.params.courseId }, select: { id: true } });
  if (!course) return res.status(404).json({ message: "Course not found." });
  const current = await getEvaluationSetting(course.id);
  const input = {
    ...parsed.data,
    ...(parsed.data.opensAt !== undefined ? { opensAt: parsed.data.opensAt ? new Date(parsed.data.opensAt) : null } : {}),
    ...(parsed.data.closesAt !== undefined ? { closesAt: parsed.data.closesAt ? new Date(parsed.data.closesAt) : null } : {}),
  };
  const problems = settingProblems(current, input as never);
  if (problems.length) return res.status(400).json({ message: problems.join(" ") });
  const data = { ...input, updatedById: req.user!.id };
  const saved = await prisma.courseEvaluationSetting.upsert({ where: { courseId: course.id }, create: { courseId: course.id, ...data }, update: data });
  await prisma.auditLog.create({ data: { userId: req.user!.id, action: "COURSE_EVALUATION_CONFIGURED", entityType: "Course", entityId: course.id, metadata: { changes: parsed.data } } }).catch(() => undefined);
  res.json({ settings: await getEvaluationSetting(saved.courseId) });
});

// QA033/QA034 — a browsable list of every course that has at least one
// feedback submission, so QA/programme staff can find a course to inspect
// without already knowing its ID. The per-course summary route below
// existed with zero way to reach it from an admin UI; this is the missing
// entry point. Counts are cheap aggregates only — no rating averages here,
// so a low count is never mistaken for a low score at a glance.
feedbackRouter.get(
  "/courses-with-feedback",
  requireAuth,
  requireRole(...EVALUATION_READ_ROLES),
  async (_req: AuthedRequest, res) => {
    const grouped = await prisma.courseFeedback.groupBy({
      by: ["courseId", "type"],
      _count: { _all: true },
    });
    const courseIds = [...new Set(grouped.map((g) => g.courseId))];
    const courses = await prisma.course.findMany({
      where: { id: { in: courseIds } },
      include: { unit: { select: { code: true } }, trainer: { select: { fullName: true } } },
    });

    const rows = courses.map((c) => {
      const courseCount = grouped.find((g) => g.courseId === c.id && g.type === "course")?._count._all ?? 0;
      const trainerCount = grouped.find((g) => g.courseId === c.id && g.type === "trainer")?._count._all ?? 0;
      return {
        id: c.id,
        title: c.title,
        unitCode: c.unit.code,
        trainerName: c.trainer?.fullName ?? null,
        courseFeedbackCount: courseCount,
        trainerFeedbackCount: trainerCount,
      };
    });
    res.json(rows);
  }
);

// QA033/QA034 — aggregated, anonymized view for QA/programme staff. Never
// exposes which student gave which rating. A6b (CRS041): nothing but the count
// is shown until the course's minimum number of responses is reached.
feedbackRouter.get(
  "/course/:courseId/summary",
  requireAuth,
  requireRole(...EVALUATION_READ_ROLES),
  async (req: AuthedRequest, res) => {
    const feedbackAll = await prisma.courseFeedback.findMany({ where: { courseId: req.params.courseId }, select: { id: true, type: true, rating: true, comment: true } });
    const setting = await getEvaluationSetting(req.params.courseId);
    // A35 FDB015/FDB016: comments only for those allowed to read them, and never a comment a moderator hid (ratings still count)
    const hidden = await hiddenIds("course_feedback", feedbackAll.map((f) => f.id)); const access = await courseCommentAccess(req.params.courseId, { id: req.user!.id, role: req.user!.role });
    const feedback = feedbackAll.map((f) => ({ ...f, comment: access.mayReadComments && !hidden.has(f.id) ? f.comment : null }));
    const summary = (type: "course" | "trainer") => summarise(feedback.filter((f) => f.type === type), setting.minResponses);
    res.json({ course: summary("course"), trainer: summary("trainer"), settings: { enabled: setting.enabled, minResponses: setting.minResponses } });
  }
);

// A14 (FDB017) — improvement action plans for a course: what QA decided to change after reading the evaluation, who owns it,
// when it is due, and what came of it. Staff who may read the evaluation may keep the plan; every change is audit-logged.
const actionSchema = z.object({
  title: z.string().min(1).max(300),
  detail: z.string().max(5000).nullish(),
  source: z.string().max(1000).nullish(),
  ownerName: z.string().max(300).nullish(),
  dueDate: z.coerce.date().nullish(),
});

feedbackRouter.get("/course/:courseId/actions", requireAuth, requireRole(...EVALUATION_READ_ROLES), async (req: AuthedRequest, res) => {
  const rows = await prisma.courseImprovementAction.findMany({ where: { courseId: req.params.courseId }, take: 500 });
  res.json({ summary: actionSummary(rows), actions: orderActions(rows) });
});

feedbackRouter.post("/course/:courseId/actions", requireAuth, requireRole(...EVALUATION_ROLES), async (req: AuthedRequest, res) => {
  const parsed = actionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Give the action a title." });
  const problem = checkNewAction({ ...parsed.data, dueDate: parsed.data.dueDate ?? null });
  if (problem) return res.status(problem.status).json({ message: problem.message });
  const course = await prisma.course.findUnique({ where: { id: req.params.courseId }, select: { id: true } });
  if (!course) return res.status(404).json({ message: "Course not found." });
  const d = parsed.data;
  const action = await prisma.courseImprovementAction.create({
    data: { courseId: course.id, title: d.title.trim(), detail: d.detail?.trim() || null, source: d.source?.trim() || null, ownerName: d.ownerName?.trim() || null, dueDate: d.dueDate ?? null, createdById: req.user!.id },
  });
  await prisma.auditLog.create({ data: { userId: req.user!.id, action: "IMPROVEMENT_ACTION_CREATED", entityType: "Course", entityId: course.id, metadata: { actionId: action.id } } }).catch(() => undefined);
  res.status(201).json(action);
});

const actionUpdateSchema = z.object({ status: z.enum(ACTION_STATUSES), outcomeNote: z.string().max(5000).nullish() });
feedbackRouter.patch("/actions/:id", requireAuth, requireRole(...EVALUATION_ROLES), async (req: AuthedRequest, res) => {
  const parsed = actionUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Choose a status." });
  const existing = await prisma.courseImprovementAction.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: "Action not found." });
  const problem = transitionProblem(existing.status as ActionStatus, parsed.data.status, parsed.data.outcomeNote);
  if (problem) return res.status(problem.status).json({ message: problem.message });
  const closing = parsed.data.status === "DONE" || parsed.data.status === "DROPPED";
  const updated = await prisma.courseImprovementAction.update({
    where: { id: existing.id },
    data: { status: parsed.data.status, outcomeNote: closing ? parsed.data.outcomeNote!.trim() : existing.outcomeNote, completedAt: closing ? new Date() : null },
  });
  await prisma.auditLog.create({ data: { userId: req.user!.id, action: "IMPROVEMENT_ACTION_UPDATED", entityType: "Course", entityId: existing.courseId, metadata: { actionId: existing.id, from: existing.status, to: parsed.data.status } } }).catch(() => undefined);
  res.json(updated);
});
