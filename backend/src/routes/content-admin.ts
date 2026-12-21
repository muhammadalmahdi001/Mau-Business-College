// A26 (ADM008 / ADM010) — admin catalogue of learning content and assessments across courses.
// GET  /api/content-admin/courses            per-course lesson and assessment counts (read-only)
// GET  /api/content-admin/courses/:id/lessons   lessons of one course with publish/review state
// POST /api/content-admin/lessons/:id/unpublish   hide a published lesson; reason required; audit entry written
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { prisma } from "../lib/prisma.js";
import {
  CONTENT_ADMIN_ROLES,
  buildCatalogue,
  catalogueTotals,
  unpublishProblem,
} from "../lib/content-admin-rules.js";

export const contentAdminRouter = Router();
const roles = [...CONTENT_ADMIN_ROLES] as string[];

contentAdminRouter.get(
  "/courses",
  requireAuth,
  requireRole(...roles),
  async (_req: AuthedRequest, res) => {
    try {
      const [courses, lessons, assessments] = await Promise.all([
        prisma.course.findMany({ select: { id: true, title: true, publishedAt: true } }),
        prisma.lesson.findMany({
          select: {
            isPublished: true,
            approvalStatus: true,
            module: { select: { courseId: true } },
          },
        }),
        prisma.assessment.findMany({
          select: { courseId: true, isDraft: true, resultsPublished: true },
        }),
      ]);
      const rows = buildCatalogue(
        courses,
        lessons.map((l) => ({
          courseId: l.module.courseId,
          isPublished: l.isPublished,
          approvalStatus: l.approvalStatus,
        })),
        assessments,
      );
      res.json({ courses: rows, totals: catalogueTotals(rows) });
    } catch {
      res.status(500).json({ message: "Could not load the content catalogue." });
    }
  },
);

contentAdminRouter.get(
  "/courses/:id/lessons",
  requireAuth,
  requireRole(...roles),
  async (req: AuthedRequest, res) => {
    try {
      const lessons = await prisma.lesson.findMany({
        where: { module: { courseId: req.params.id } },
        orderBy: [{ module: { order: "asc" } }, { order: "asc" }],
        select: {
          id: true,
          title: true,
          isPublished: true,
          approvalStatus: true,
          module: { select: { title: true } },
        },
      });
      res.json({
        lessons: lessons.map((l) => ({
          id: l.id,
          title: l.title,
          moduleTitle: l.module.title,
          isPublished: l.isPublished,
          approvalStatus: l.approvalStatus,
        })),
      });
    } catch {
      res.status(500).json({ message: "Could not load the lessons." });
    }
  },
);

const UNPUBLISH_ROLES = ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "QA_OFFICER"];
contentAdminRouter.post(
  "/lessons/:id/unpublish",
  requireAuth,
  requireRole(...UNPUBLISH_ROLES),
  async (req: AuthedRequest, res) => {
    const body = z.object({ reason: z.string().max(500) }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ message: "A reason is required." });
    try {
      const lesson = await prisma.lesson.findUnique({
        where: { id: req.params.id },
        select: {
          id: true,
          isPublished: true,
          title: true,
          module: { select: { courseId: true } },
        },
      });
      const problem = unpublishProblem(lesson, body.data.reason);
      if (problem) return res.status(lesson ? 409 : 404).json({ message: problem });
      await prisma.lesson.update({ where: { id: req.params.id }, data: { isPublished: false } });
      await prisma.auditLog
        .create({
          data: {
            userId: req.user!.id,
            action: "LESSON_UNPUBLISHED_BY_ADMIN",
            entityType: "Lesson",
            entityId: req.params.id,
            metadata: { courseId: lesson!.module.courseId, reason: body.data.reason.trim() },
          },
        })
        .catch(() => undefined);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ message: "Could not unpublish the lesson." });
    }
  },
);
