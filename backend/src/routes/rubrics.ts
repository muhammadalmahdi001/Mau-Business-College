import { Router } from "express";
import { z } from "zod/v3";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  canAccessCourseContent,
  canTeachCourse,
  canViewCourseAsStaff,
  isLearnerRole,
} from "../lib/course-access.js";
import { checkCriteria, rubricLockMessage } from "../lib/rubric-rules.js";

export const rubricsRouter = Router();

const rubricSchema = z.object({
  assessmentId: z.string(),
  criteria: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().max(1000).optional(),
        maxMarks: z.number(),
      }),
    )
    .min(1)
    .max(40),
});

// A11 TRN014: a trainer may set a rubric only on assessments of courses they teach (before, any trainer could
// overwrite any rubric in the college). Examination officers and super admins keep oversight rights.
rubricsRouter.post(
  "/",
  requireAuth,
  requireRole("TRAINER", "EXAMINATION_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = rubricSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid rubric." });

    const assessment = await prisma.assessment.findUnique({
      where: { id: parsed.data.assessmentId },
      select: { id: true, courseId: true, totalMarks: true },
    });
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    if (req.user!.role === "TRAINER" && !(await canTeachCourse(req.user!, assessment.courseId))) {
      return res
        .status(403)
        .json({ message: "You don't teach the course this assessment belongs to." });
    }

    const check = checkCriteria(parsed.data.criteria, assessment.totalMarks);
    if (!check.ok) return res.status(400).json({ message: check.message });

    const existing = await prisma.rubric.findUnique({
      where: { assessmentId: assessment.id },
      select: { id: true },
    });
    if (existing) {
      const marked = await prisma.submission.count({
        where: { assessmentId: assessment.id, criteriaScores: { not: Prisma.DbNull } },
      });
      const lock = rubricLockMessage(marked);
      if (lock) return res.status(409).json({ message: lock });
    }

    const rubric = await prisma.rubric.upsert({
      where: { assessmentId: assessment.id },
      update: { criteria: check.criteria },
      create: { assessmentId: assessment.id, criteria: check.criteria, createdById: req.user!.id },
    });
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          action: existing ? "RUBRIC_UPDATED" : "RUBRIC_CREATED",
          entityType: "Rubric",
          entityId: rubric.id,
          metadata: {
            assessmentId: assessment.id,
            criteria: check.criteria.length,
            total: check.total,
          },
        },
      })
      .catch(() => undefined);
    res.status(existing ? 200 : 201).json(rubric);
  },
);

// Staff who teach or oversee the course read it; learners only for a published assessment of a course they can
// open (before, any signed-in user could read any rubric by assessment id).
rubricsRouter.get("/:assessmentId", requireAuth, async (req: AuthedRequest, res) => {
  const assessment = await prisma.assessment.findUnique({
    where: { id: req.params.assessmentId },
    select: { courseId: true, isDraft: true },
  });
  if (!assessment)
    return res.status(404).json({ message: "No rubric set for this assessment yet." });
  const learner = isLearnerRole(req.user!.role);
  const allowed = learner
    ? !assessment.isDraft && (await canAccessCourseContent(req.user!, assessment.courseId))
    : await canViewCourseAsStaff(req.user!, assessment.courseId);
  if (!allowed) return res.status(404).json({ message: "No rubric set for this assessment yet." });
  const rubric = await prisma.rubric.findUnique({
    where: { assessmentId: req.params.assessmentId },
  });
  if (!rubric) return res.status(404).json({ message: "No rubric set for this assessment yet." });
  res.json(rubric);
});
