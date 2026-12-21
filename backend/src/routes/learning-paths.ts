// LMS021 — Learning paths. A programme coordinator (or super admin) defines
// a real, ordered sequence of units for a programme — a recommended (or, at
// the UI's discretion, suggested-not-required) route through the curriculum.
// This is distinct from LMS020's hard prerequisite gate (Unit.prerequisiteUnitIds,
// enforced server-side at registration): a path can recommend an order
// without blocking a student who registers out of sequence.
import { bestStatusByUnit, pathInScope, pathProgress } from "../lib/learning-path-progress.js";
import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { canReadPath, pathStepProblems, publishProblems } from "../lib/learning-path-rules.js";

export const learningPathsRouter = Router();

const COORDINATOR_ROLES = ["PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "SUPER_ADMIN"];

const stepSchema = z.object({
  unitId: z.string(),
  isOptional: z.boolean().default(false),
  note: z.string().max(500).nullable().optional(),
});
const pathSchema = z.object({
  programmeId: z.string(),
  title: z.string().min(2).max(200),
  description: z.string().max(2000).nullable().optional(),
  steps: z.array(stepSchema).min(1).max(60),
});

learningPathsRouter.post(
  "/",
  requireAuth,
  requireRole(...COORDINATOR_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = pathSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Invalid learning path.", issues: parsed.error.issues?.slice(0, 3) });
    const d = parsed.data;

    // A6b (CRS042): duplicates, foreign units, prerequisite order and all-optional paths are rejected with a specific reason.
    const units = await prisma.unit.findMany({
      where: { id: { in: d.steps.map((s) => s.unitId) } },
      select: { id: true, code: true, programmeId: true, prerequisiteUnitIds: true },
    });
    const problems = pathStepProblems(d.steps, units, d.programmeId);
    if (problems.length) return res.status(400).json({ message: problems.join(" ") });

    const path = await prisma.$transaction(async (tx) => {
      const p = await tx.learningPath.create({
        data: {
          programmeId: d.programmeId,
          title: d.title,
          description: d.description ?? null,
          createdById: req.user!.id,
        },
      });
      await tx.learningPathStep.createMany({
        data: d.steps.map((s, i) => ({
          pathId: p.id,
          unitId: s.unitId,
          order: i + 1,
          isOptional: s.isOptional,
          note: s.note ?? null,
        })),
      });
      return p;
    });
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          action: "LEARNING_PATH_CREATED",
          entityType: "LearningPath",
          entityId: path.id,
          metadata: { programmeId: d.programmeId, steps: d.steps.length },
        },
      })
      .catch(() => undefined);
    res.status(201).json(path);
  },
);

// A6b (CRS042) — edit a path's title, description and steps (it could only be deleted and rebuilt before).
learningPathsRouter.patch(
  "/:id",
  requireAuth,
  requireRole(...COORDINATOR_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = pathSchema.omit({ programmeId: true }).partial().safeParse(req.body);
    if (!parsed.success || Object.keys(parsed.data).length === 0)
      return res.status(400).json({ message: "Provide a title, description or steps to change." });
    const existing = await prisma.learningPath.findUnique({
      where: { id: req.params.id },
      select: { id: true, programmeId: true },
    });
    if (!existing) return res.status(404).json({ message: "Learning path not found." });
    const d = parsed.data;
    if (d.steps) {
      const units = await prisma.unit.findMany({
        where: { id: { in: d.steps.map((s) => s.unitId) } },
        select: { id: true, code: true, programmeId: true, prerequisiteUnitIds: true },
      });
      const problems = pathStepProblems(d.steps, units, existing.programmeId);
      if (problems.length) return res.status(400).json({ message: problems.join(" ") });
    }
    await prisma.$transaction(async (tx) => {
      await tx.learningPath.update({
        where: { id: existing.id },
        data: {
          ...(d.title !== undefined ? { title: d.title } : {}),
          ...(d.description !== undefined ? { description: d.description } : {}),
        },
      });
      if (d.steps) {
        await tx.learningPathStep.deleteMany({ where: { pathId: existing.id } });
        await tx.learningPathStep.createMany({
          data: d.steps.map((s, i) => ({
            pathId: existing.id,
            unitId: s.unitId,
            order: i + 1,
            isOptional: s.isOptional ?? false,
            note: s.note ?? null,
          })),
        });
      }
    });
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          action: "LEARNING_PATH_EDITED",
          entityType: "LearningPath",
          entityId: existing.id,
          metadata: { fields: Object.keys(d) },
        },
      })
      .catch(() => undefined);
    res.json(
      await prisma.learningPath.findUnique({
        where: { id: existing.id },
        include: {
          steps: {
            include: { unit: { select: { id: true, code: true, title: true, semester: true } } },
            orderBy: { order: "asc" },
          },
        },
      }),
    );
  },
);

learningPathsRouter.get("/programme/:programmeId", requireAuth, async (req: AuthedRequest, res) => {
  const staff = canReadPath(req.user!.role, false); // drafts are for staff only (employers included in "not staff")
  const paths = await prisma.learningPath.findMany({
    where: { programmeId: req.params.programmeId, ...(staff ? {} : { isPublished: true }) },
    include: {
      steps: {
        include: { unit: { select: { id: true, code: true, title: true, semester: true } } },
        orderBy: { order: "asc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  res.json(paths);
});

async function pathVisibleTo(
  user: { id: string; role: string },
  programmeId: string,
): Promise<boolean> {
  if (user.role !== "STUDENT" && user.role !== "ALUMNUS") return true;
  const st = await prisma.student.findUnique({
    where: { userId: user.id },
    select: { programmeId: true },
  });
  return pathInScope(user.role, programmeId, st?.programmeId ?? null);
}

learningPathsRouter.get("/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    select: { id: true, programmeId: true },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const paths = await prisma.learningPath.findMany({
    where: { programmeId: student.programmeId, isPublished: true },
    include: {
      steps: {
        include: { unit: { select: { id: true, code: true, title: true } } },
        orderBy: { order: "asc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  if (paths.length === 0) return res.json([]);

  const allUnitIds = paths.flatMap((p) => p.steps.map((s) => s.unitId));
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId: student.id, unitId: { in: allUnitIds } },
    select: { unitId: true, status: true },
  });
  const statusByUnit = bestStatusByUnit(enrollments);

  res.json(
    paths.map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      progress: pathProgress(p.steps, statusByUnit),
      steps: p.steps.map((s) => ({
        unitId: s.unitId,
        code: s.unit.code,
        title: s.unit.title,
        order: s.order,
        isOptional: s.isOptional,
        status: statusByUnit.get(s.unitId) ?? "not_registered",
      })),
    })),
  );
});

learningPathsRouter.get("/:id", requireAuth, async (req: AuthedRequest, res) => {
  const path = await prisma.learningPath.findUnique({
    where: { id: req.params.id },
    include: {
      steps: {
        include: { unit: { select: { id: true, code: true, title: true, semester: true } } },
        orderBy: { order: "asc" },
      },
    },
  });
  if (!path || !canReadPath(req.user!.role, path.isPublished))
    return res.status(404).json({ message: "Learning path not found." });
  if (!(await pathVisibleTo(req.user!, path.programmeId)))
    return res.status(404).json({ message: "Learning path not found." });
  res.json(path);
});

learningPathsRouter.patch(
  "/:id/publish",
  requireAuth,
  requireRole(...COORDINATOR_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ isPublished: z.boolean() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid." });
    const existing = await prisma.learningPath.findUnique({
      where: { id: req.params.id },
      include: { steps: { orderBy: { order: "asc" } } },
    });
    if (!existing) return res.status(404).json({ message: "Learning path not found." });
    if (parsed.data.isPublished) {
      // A6b (CRS042): re-check at publish time, because unit prerequisites may have changed since the path was drafted.
      const units = await prisma.unit.findMany({
        where: { id: { in: existing.steps.map((s) => s.unitId) } },
        select: { id: true, code: true, programmeId: true, prerequisiteUnitIds: true },
      });
      const problems = publishProblems(existing.steps, units, existing.programmeId);
      if (problems.length) return res.status(409).json({ message: problems.join(" ") });
    }
    const path = await prisma.learningPath.update({
      where: { id: existing.id },
      data: { isPublished: parsed.data.isPublished },
    });
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          action: parsed.data.isPublished ? "LEARNING_PATH_PUBLISHED" : "LEARNING_PATH_UNPUBLISHED",
          entityType: "LearningPath",
          entityId: path.id,
          metadata: {},
        },
      })
      .catch(() => undefined);
    res.json(path);
  },
);

learningPathsRouter.delete(
  "/:id",
  requireAuth,
  requireRole(...COORDINATOR_ROLES),
  async (req: AuthedRequest, res) => {
    const existing = await prisma.learningPath.findUnique({
      where: { id: req.params.id },
      select: { id: true, title: true, isPublished: true },
    });
    if (!existing) return res.status(404).json({ message: "Learning path not found." });
    await prisma.learningPath.delete({ where: { id: existing.id } });
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          action: "LEARNING_PATH_DELETED",
          entityType: "LearningPath",
          entityId: existing.id,
          metadata: { title: existing.title, wasPublished: existing.isPublished },
        },
      })
      .catch(() => undefined);
    res.status(204).send();
  },
);

// A student's own progress against a path: which of its units they've
// completed (Enrollment.status = "completed"), so the UI can show "3 of 6".
learningPathsRouter.get("/:id/my-progress", requireAuth, async (req: AuthedRequest, res) => {
  const path = await prisma.learningPath.findUnique({
    where: { id: req.params.id },
    include: {
      steps: {
        include: { unit: { select: { id: true, code: true, title: true } } },
        orderBy: { order: "asc" },
      },
    },
  });
  if (!path || !canReadPath(req.user!.role, path.isPublished))
    return res.status(404).json({ message: "Learning path not found." });

  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    select: { id: true, programmeId: true },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  if (!pathInScope(req.user!.role, path.programmeId, student.programmeId))
    return res.status(404).json({ message: "Learning path not found." });

  const enrollments = await prisma.enrollment.findMany({
    where: { studentId: student.id, unitId: { in: path.steps.map((s) => s.unitId) } },
    select: { unitId: true, status: true },
  });
  const statusByUnit = bestStatusByUnit(enrollments);

  res.json({
    path: { id: path.id, title: path.title },
    progress: pathProgress(path.steps, statusByUnit),
    steps: path.steps.map((s) => ({
      unitId: s.unitId,
      code: s.unit.code,
      title: s.unit.title,
      order: s.order,
      isOptional: s.isOptional,
      status: statusByUnit.get(s.unitId) ?? "not_registered",
    })),
  });
});
