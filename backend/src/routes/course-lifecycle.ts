// A5 — course lifecycle: archive/restore (CRS003/004/040), templates and controlled duplication (CRS005/006),
// co-trainers, manager, replacement and ownership transfer (CRS016/017/018/035), change history and revision restore
// (CRS033/034), cross-course reuse (CRS039), retirement policy (CRS040) and the access/audit trail (CRS036).
// Mounted at /api/courses BEFORE coursesRouter so these literal paths win over GET /:id.
import {
  gateCourseRevision,
  markCourseRevisionApplied,
} from "../lib/course-revision-approval-service.js"; // A34 QA029
import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { canTeachCourse, canViewCourseAsStaff, isLearnerRole } from "../lib/course-access.js";
import {
  activeEnrolmentCount,
  activeEnrolmentCounts,
  copyModules,
  recordRevision,
} from "../lib/course-ops.js";
import { retirementDue, revertPatch, validateCourseSchedule } from "../lib/course-lifecycle.js";
import { notifyOnce } from "../lib/reminder-jobs.js";
import { emitPortalEvent } from "../integration/events.js";

export const courseLifecycleRouter = Router();

const ADMIN_COURSE_ROLES = ["SUPER_ADMIN", "ICT_ADMIN", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"];
const OVERSIGHT_READ_ROLES = [
  ...ADMIN_COURSE_ROLES,
  "REGISTRAR",
  "QA_OFFICER",
  "AUDITOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
];

type Res = { status: (n: number) => { json: (b: unknown) => unknown } };

async function loadCourse(id: string) {
  return prisma.course.findUnique({ where: { id } });
}

/** Archived courses are read-only history: every lifecycle change except restore is refused. */
function refuseIfArchived(course: { archivedAt: Date | null }, res: Res): boolean {
  if (course.archivedAt) {
    res
      .status(409)
      .json({
        message: "This course is archived. Restore it before changing it.",
        code: "ARCHIVED",
      });
    return true;
  }
  return false;
}

// ----------------------------------------------------------------- archive / restore (CRS003, CRS004)
courseLifecycleRouter.post(
  "/:id/archive",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ reason: z.string().trim().min(3).max(500) }).safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Give a reason for archiving (at least 3 characters)." });
    const course = await loadCourse(req.params.id);
    if (!course) return res.status(404).json({ message: "Course not found." });
    if (course.archivedAt)
      return res.status(409).json({ message: "This course is already archived." });
    const active = await activeEnrolmentCount(course.id, course.unitId);
    const force = req.query.force === "true";
    if (active > 0 && !force) {
      return res.status(409).json({
        message: `${active} learner(s) are still enrolled. Archiving keeps their records and results but stops new registrations and hides the course from the catalogue. Confirm to continue.`,
        activeEnrolments: active,
        code: "HAS_ACTIVE_ENROLMENTS",
      });
    }
    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.course.update({
        where: { id: course.id },
        data: { archivedAt: now, archivedById: req.user!.id, archiveReason: parsed.data.reason },
      });
      await recordRevision(tx, {
        courseId: course.id,
        action: "ARCHIVED",
        userId: req.user!.id,
        changes: { archivedAt: { from: null, to: now.toISOString() } },
        note: parsed.data.reason,
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "COURSE_ARCHIVED",
          entityType: "Course",
          entityId: course.id,
          metadata: { reason: parsed.data.reason, activeEnrolments: active },
        },
      });
      return u;
    });
    res.json(updated);
  },
);

courseLifecycleRouter.post(
  "/:id/restore",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES),
  async (req: AuthedRequest, res) => {
    const course = await loadCourse(req.params.id);
    if (!course) return res.status(404).json({ message: "Course not found." });
    if (!course.archivedAt)
      return res.status(409).json({ message: "This course is not archived." });
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.course.update({
        where: { id: course.id },
        data: { archivedAt: null, archivedById: null, archiveReason: null },
      });
      await recordRevision(tx, {
        courseId: course.id,
        action: "RESTORED",
        userId: req.user!.id,
        changes: { archivedAt: { from: course.archivedAt!.toISOString(), to: null } },
        note: course.archiveReason,
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "COURSE_RESTORED",
          entityType: "Course",
          entityId: course.id,
          metadata: { wasArchivedFor: course.archiveReason },
        },
      });
      return u;
    });
    res.json(updated);
  },
);

// ----------------------------------------------------------------- retirement policy (CRS040)
const retireQuery = z.object({ months: z.coerce.number().int().min(1).max(120).default(24) });

async function retirementCandidates(months: number) {
  const now = new Date();
  const courses = await prisma.course.findMany({
    where: { archivedAt: null, isTemplate: false, endDate: { not: null } },
    select: {
      id: true,
      title: true,
      endDate: true,
      archivedAt: true,
      isTemplate: true,
      unitId: true,
      unit: { select: { code: true } },
    },
  });
  const counts = await activeEnrolmentCounts(courses);
  return courses.filter((c) => retirementDue(c, counts.get(c.id) ?? 0, now, months));
}

courseLifecycleRouter.get(
  "/admin/retirement-candidates",
  requireAuth,
  requireRole(...OVERSIGHT_READ_ROLES),
  async (req, res) => {
    const q = retireQuery.safeParse(req.query);
    if (!q.success) return res.status(400).json({ message: "months must be between 1 and 120." });
    const list = await retirementCandidates(q.data.months);
    res.json({
      months: q.data.months,
      count: list.length,
      courses: list.map((c) => ({
        id: c.id,
        title: c.title,
        unitCode: c.unit.code,
        endDate: c.endDate,
      })),
    });
  },
);

courseLifecycleRouter.post(
  "/admin/retire-due",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES),
  async (req: AuthedRequest, res) => {
    const q = retireQuery.safeParse(req.body ?? {});
    if (!q.success) return res.status(400).json({ message: "months must be between 1 and 120." });
    const list = await retirementCandidates(q.data.months);
    const now = new Date();
    const reason = `Retired by policy: ended more than ${q.data.months} months ago with no active learners.`;
    for (const c of list) {
      await prisma.$transaction(async (tx) => {
        await tx.course.update({
          where: { id: c.id },
          data: { archivedAt: now, archivedById: req.user!.id, archiveReason: reason },
        });
        await recordRevision(tx, {
          courseId: c.id,
          action: "ARCHIVED",
          userId: req.user!.id,
          changes: { archivedAt: { from: null, to: now.toISOString() } },
          note: reason,
        });
        await tx.auditLog.create({
          data: {
            userId: req.user!.id,
            action: "COURSE_RETIRED_BY_POLICY",
            entityType: "Course",
            entityId: c.id,
            metadata: { months: q.data.months },
          },
        });
      });
    }
    res.json({ retired: list.length, courseIds: list.map((c) => c.id) });
  },
);

// ----------------------------------------------------------------- templates (CRS005)
courseLifecycleRouter.patch(
  "/:id/template",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ isTemplate: z.boolean() }).safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide isTemplate true or false." });
    const course = await loadCourse(req.params.id);
    if (!course) return res.status(404).json({ message: "Course not found." });
    if (refuseIfArchived(course, res)) return;
    if (parsed.data.isTemplate) {
      const active = await activeEnrolmentCount(course.id, course.unitId);
      if (active > 0)
        return res
          .status(409)
          .json({
            message: `${active} learner(s) are enrolled, so this course cannot become a template.`,
          });
    }
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.course.update({
        where: { id: course.id },
        data: {
          isTemplate: parsed.data.isTemplate,
          ...(parsed.data.isTemplate ? { publishedAt: null } : {}),
        },
      });
      await recordRevision(tx, {
        courseId: course.id,
        action: "UPDATED",
        userId: req.user!.id,
        changes: { isTemplate: { from: course.isTemplate, to: parsed.data.isTemplate } },
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "COURSE_TEMPLATE_FLAG",
          entityType: "Course",
          entityId: course.id,
          metadata: { isTemplate: parsed.data.isTemplate },
        },
      });
      return u;
    });
    res.json(updated);
  },
);

courseLifecycleRouter.get(
  "/admin/templates",
  requireAuth,
  requireRole(...OVERSIGHT_READ_ROLES, "TRAINER"),
  async (_req, res) => {
    const templates = await prisma.course.findMany({
      where: { isTemplate: true, archivedAt: null },
      orderBy: { title: "asc" },
      select: {
        id: true,
        title: true,
        description: true,
        category: true,
        deliveryMode: true,
        workloadHours: true,
        unit: { select: { id: true, code: true, title: true } },
        _count: { select: { modules: true } },
      },
    });
    res.json(templates);
  },
);

// ----------------------------------------------------------------- duplicate / create from template (CRS005, CRS006)
const duplicateSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  unitId: z.string().min(1).optional(), // admins only; a trainer's copy stays on the source's unit
  copyContent: z.boolean().default(true),
  copyCatalogue: z.boolean().default(true),
  copyCompletionRule: z.boolean().default(true),
  copyGradeWeights: z.boolean().default(true),
  copyCapacity: z.boolean().default(false),
});

courseLifecycleRouter.post(
  "/:id/duplicate",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES, "TRAINER"),
  async (req: AuthedRequest, res) => {
    const parsed = duplicateSchema.safeParse(req.body ?? {});
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Invalid duplicate options.", issues: parsed.error.flatten() });
    const source = await prisma.course.findUnique({
      where: { id: req.params.id },
      include: { catalogueEntry: true, completionRule: true },
    });
    if (!source) return res.status(404).json({ message: "Course not found." });
    const isAdmin = ADMIN_COURSE_ROLES.includes(req.user!.role);
    // A trainer may copy a course they teach, or a template (templates exist to be copied).
    if (!isAdmin && !source.isTemplate && !(await canTeachCourse(req.user!, source.id))) {
      return res
        .status(403)
        .json({ message: "You can only copy courses you teach, or templates." });
    }
    const trainer = isAdmin
      ? null
      : await prisma.trainer.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
    if (!isAdmin && !trainer)
      return res.status(403).json({ message: "No trainer record for this account." });
    const unitId = isAdmin && parsed.data.unitId ? parsed.data.unitId : source.unitId;
    if (!(await prisma.unit.findUnique({ where: { id: unitId }, select: { id: true } })))
      return res.status(400).json({ message: "That unit does not exist." });

    const result = await prisma.$transaction(async (tx) => {
      const copy = await tx.course.create({
        data: {
          unitId,
          trainerId: trainer ? trainer.id : null,
          title: parsed.data.title ?? `${source.title} (copy)`,
          description: source.description,
          lmsEngine: "CUSTOM", // a copy never inherits the Moodle link
          sourceCourseId: source.id,
          isTemplate: false,
          category: source.category,
          tags: source.tags,
          deliveryMode: source.deliveryMode,
          workloadHours: source.workloadHours,
          language: source.language,
          policies: source.policies,
          capacity: parsed.data.copyCapacity ? source.capacity : null,
          // never copied: publication, dates, enrolment windows, manager, co-trainers, co-requisites, learners
        },
      });
      const content = parsed.data.copyContent
        ? await copyModules(tx, source.id, copy.id)
        : { modules: 0, lessons: 0, skippedScorm: 0 };
      if (parsed.data.copyCatalogue && source.catalogueEntry) {
        const c = source.catalogueEntry;
        await tx.courseCatalogueEntry.create({
          data: {
            courseId: copy.id,
            isVisible: false,
            shortCode: c.shortCode,
            credits: c.credits,
            level: c.level,
            prerequisites: c.prerequisites,
            keywords: c.keywords,
          },
        });
      }
      if (parsed.data.copyCompletionRule && source.completionRule) {
        await tx.courseCompletionRule.create({
          data: {
            courseId: copy.id,
            minLessonPercent: source.completionRule.minLessonPercent,
            requirePassingAssessments: source.completionRule.requirePassingAssessments,
            updatedById: req.user!.id,
          },
        });
      }
      let weights = 0;
      if (parsed.data.copyGradeWeights) {
        const rows = await tx.gradeWeight.findMany({ where: { courseId: source.id } });
        if (rows.length) {
          await tx.gradeWeight.createMany({
            data: rows.map((w) => ({
              courseId: copy.id,
              category: w.category,
              weightPercent: w.weightPercent,
              updatedById: req.user!.id,
            })),
          });
          weights = rows.length;
        }
      }
      await recordRevision(tx, {
        courseId: copy.id,
        action: "DUPLICATED",
        userId: req.user!.id,
        changes: { sourceCourseId: { from: null, to: source.id } },
        note: `Copied from "${source.title}"`,
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "COURSE_DUPLICATED",
          entityType: "Course",
          entityId: copy.id,
          metadata: { sourceCourseId: source.id, ...parsed.data, ...content, weights },
        },
      });
      return { copy, content, weights };
    });
    res.status(201).json({
      course: result.copy,
      copied: { ...result.content, gradeWeights: result.weights },
      note: "The copy is an unpublished draft with no dates, learners or Moodle link. Lessons are drafts; media, attachments and SCORM packages are not copied.",
    });
  },
);

// ----------------------------------------------------------------- co-trainers (CRS016)
courseLifecycleRouter.get("/:id/co-trainers", requireAuth, async (req: AuthedRequest, res) => {
  if (!(await canViewCourseAsStaff(req.user!, req.params.id)))
    return res.status(403).json({ message: "You don't have staff access to this course." });
  const rows = await prisma.courseTrainer.findMany({
    where: { courseId: req.params.id },
    include: { trainer: { select: { id: true, fullName: true, staffNumber: true } } },
    orderBy: { createdAt: "asc" },
  });
  res.json(rows);
});

const coTrainerSchema = z.object({
  trainerId: z.string().min(1),
  role: z.enum(["CO_TRAINER", "ASSISTANT", "GUEST"]).default("CO_TRAINER"),
});

courseLifecycleRouter.post(
  "/:id/co-trainers",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = coTrainerSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Provide a trainer and a role (CO_TRAINER, ASSISTANT or GUEST)." });
    const course = await prisma.course.findUnique({
      where: { id: req.params.id },
      include: { unit: { select: { id: true, code: true, vblEnabled: true } } },
    });
    if (!course) return res.status(404).json({ message: "Course not found." });
    if (refuseIfArchived(course, res)) return;
    if (course.trainerId === parsed.data.trainerId)
      return res.status(409).json({ message: "That trainer already leads this course." });
    const trainer = await prisma.trainer.findUnique({
      where: { id: parsed.data.trainerId },
      select: { id: true, fullName: true, userId: true },
    });
    if (!trainer) return res.status(400).json({ message: "That trainer profile does not exist." });
    const row = await prisma.$transaction(async (tx) => {
      const r = await tx.courseTrainer.upsert({
        where: { courseId_trainerId: { courseId: course.id, trainerId: trainer.id } },
        create: {
          courseId: course.id,
          trainerId: trainer.id,
          role: parsed.data.role,
          addedById: req.user!.id,
        },
        update: { role: parsed.data.role },
      });
      await recordRevision(tx, {
        courseId: course.id,
        action: "COTRAINER_ADDED",
        userId: req.user!.id,
        changes: {
          coTrainer: {
            from: null,
            to: { trainerId: trainer.id, name: trainer.fullName, role: parsed.data.role },
          },
        },
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "COURSE_COTRAINER_ADDED",
          entityType: "Course",
          entityId: course.id,
          metadata: { trainerId: trainer.id, role: parsed.data.role },
        },
      });
      return r;
    });
    await notifyOnce(
      [
        {
          userId: trainer.userId,
          title: `You were added to ${course.title}`.slice(0, 120),
          body: `You now have ${parsed.data.role.replace("_", "-").toLowerCase()} access to this course.`,
        },
      ],
      "course-change",
      0,
    ).catch(() => undefined);
    if (course.unit.vblEnabled) {
      emitPortalEvent({
        eventType: "staff.assigned",
        entityType: "Course",
        entityId: course.id,
        payload: {
          portalTrainerId: trainer.id,
          trainerName: trainer.fullName,
          unitId: course.unit.id,
          unitCode: course.unit.code,
        },
      }).catch((err) => console.error("Failed to queue staff.assigned for VBL sync", err));
    }
    res.status(201).json(row);
  },
);

courseLifecycleRouter.delete(
  "/:id/co-trainers/:trainerId",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES),
  async (req: AuthedRequest, res) => {
    const course = await loadCourse(req.params.id);
    if (!course) return res.status(404).json({ message: "Course not found." });
    if (refuseIfArchived(course, res)) return;
    const row = await prisma.courseTrainer.findUnique({
      where: { courseId_trainerId: { courseId: course.id, trainerId: req.params.trainerId } },
    });
    if (!row)
      return res.status(404).json({ message: "That trainer is not a co-trainer on this course." });
    await prisma.$transaction(async (tx) => {
      await tx.courseTrainer.delete({ where: { id: row.id } });
      await recordRevision(tx, {
        courseId: course.id,
        action: "COTRAINER_REMOVED",
        userId: req.user!.id,
        changes: { coTrainer: { from: { trainerId: row.trainerId, role: row.role }, to: null } },
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "COURSE_COTRAINER_REMOVED",
          entityType: "Course",
          entityId: course.id,
          metadata: { trainerId: row.trainerId },
        },
      });
    });
    res.status(204).send();
  },
);

// Staff who can be named course manager. The generic /users list is closed to coordinators and heads, so this is a narrow picker.
courseLifecycleRouter.get(
  "/admin/manager-options",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES),
  async (_req, res) => {
    const users = await prisma.user.findMany({
      where: { isActive: true, role: { notIn: ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"] } },
      select: { id: true, email: true, role: true, trainer: { select: { fullName: true } } },
      orderBy: { email: "asc" },
      take: 500,
    });
    res.json(
      users.map((u) => ({
        id: u.id,
        label: u.trainer?.fullName ?? u.email,
        email: u.email,
        role: u.role,
      })),
    );
  },
);

// ----------------------------------------------------------------- course manager (CRS018)
courseLifecycleRouter.patch(
  "/:id/manager",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ userId: z.string().min(1).nullable() }).safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Provide a staff user id, or null to clear the manager." });
    const course = await loadCourse(req.params.id);
    if (!course) return res.status(404).json({ message: "Course not found." });
    if (refuseIfArchived(course, res)) return;
    if (parsed.data.userId) {
      const u = await prisma.user.findUnique({
        where: { id: parsed.data.userId },
        select: { role: true, isActive: true },
      });
      if (!u || !u.isActive)
        return res.status(400).json({ message: "That user does not exist or is not active." });
      if (isLearnerRole(u.role))
        return res.status(400).json({ message: "A course manager must be a staff member." });
    }
    const updated = await prisma.$transaction(async (tx) => {
      const c = await tx.course.update({
        where: { id: course.id },
        data: { managerUserId: parsed.data.userId },
      });
      await recordRevision(tx, {
        courseId: course.id,
        action: "MANAGER_CHANGED",
        userId: req.user!.id,
        changes: { managerUserId: { from: course.managerUserId, to: parsed.data.userId } },
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "COURSE_MANAGER_ASSIGNED",
          entityType: "Course",
          entityId: course.id,
          metadata: { from: course.managerUserId, to: parsed.data.userId },
        },
      });
      return c;
    });
    if (parsed.data.userId) {
      await notifyOnce(
        [
          {
            userId: parsed.data.userId,
            title: `You manage ${course.title}`.slice(0, 120),
            body: "You can view this course's roster, progress and results.",
          },
        ],
        "course-change",
        0,
      ).catch(() => undefined);
    }
    res.json(updated);
  },
);

// ----------------------------------------------------------------- trainer replacement / ownership transfer (CRS017, CRS035)
const transferSchema = z.object({
  toTrainerId: z.string().min(1),
  reason: z.string().trim().min(3).max(500),
  keepFormerAsCoTrainer: z.boolean().default(true),
});

courseLifecycleRouter.post(
  "/:id/transfer",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES, "REGISTRAR"),
  async (req: AuthedRequest, res) => {
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: "Provide the new lead trainer and a reason." });
    const course = await prisma.course.findUnique({
      where: { id: req.params.id },
      include: {
        unit: { select: { id: true, code: true, vblEnabled: true } },
        trainer: { select: { id: true, fullName: true, userId: true } },
      },
    });
    if (!course) return res.status(404).json({ message: "Course not found." });
    if (refuseIfArchived(course, res)) return;
    if (course.trainerId === parsed.data.toTrainerId)
      return res.status(409).json({ message: "That trainer already leads this course." });
    const next = await prisma.trainer.findUnique({
      where: { id: parsed.data.toTrainerId },
      select: { id: true, fullName: true, userId: true },
    });
    if (!next) return res.status(400).json({ message: "That trainer profile does not exist." });

    await prisma.$transaction(async (tx) => {
      await tx.courseTrainer.deleteMany({ where: { courseId: course.id, trainerId: next.id } }); // the new lead is no longer "also" a co-trainer
      await tx.course.update({ where: { id: course.id }, data: { trainerId: next.id } });
      if (course.trainerId && parsed.data.keepFormerAsCoTrainer) {
        await tx.courseTrainer.upsert({
          where: { courseId_trainerId: { courseId: course.id, trainerId: course.trainerId } },
          create: {
            courseId: course.id,
            trainerId: course.trainerId,
            role: "CO_TRAINER",
            addedById: req.user!.id,
          },
          update: { role: "CO_TRAINER" },
        });
      }
      await recordRevision(tx, {
        courseId: course.id,
        action: course.trainerId ? "OWNERSHIP_TRANSFERRED" : "TRAINER_CHANGED",
        userId: req.user!.id,
        changes: { trainerId: { from: course.trainerId, to: next.id } },
        note: parsed.data.reason,
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "COURSE_OWNERSHIP_TRANSFERRED",
          entityType: "Course",
          entityId: course.id,
          metadata: {
            fromTrainerId: course.trainerId,
            toTrainerId: next.id,
            reason: parsed.data.reason,
            keptFormerAsCoTrainer: parsed.data.keepFormerAsCoTrainer,
          },
        },
      });
    });

    const notices = [
      {
        userId: next.userId,
        title: `You now lead ${course.title}`.slice(0, 120),
        body: `Handed over to you: ${parsed.data.reason}`,
      },
    ];
    if (course.trainer)
      notices.push({
        userId: course.trainer.userId,
        title: `${course.title} was handed over`.slice(0, 120),
        body: parsed.data.keepFormerAsCoTrainer
          ? `${next.fullName} now leads this course; you remain a co-trainer.`
          : `${next.fullName} now leads this course.`,
      });
    const roster = await prisma.enrollment.findMany({
      where: { unitId: course.unitId, status: { not: "withdrawn" } },
      select: { student: { select: { userId: true } } },
    });
    for (const r of roster)
      notices.push({
        userId: r.student.userId,
        title: `${course.title}: new lead trainer`.slice(0, 120),
        body: `${next.fullName} is now your lead trainer.`,
      });
    await notifyOnce(notices, "course-change", 0).catch(() => undefined);
    if (course.unit.vblEnabled) {
      emitPortalEvent({
        eventType: "staff.assigned",
        entityType: "Course",
        entityId: course.id,
        payload: {
          portalTrainerId: next.id,
          trainerName: next.fullName,
          unitId: course.unit.id,
          unitCode: course.unit.code,
        },
      }).catch((err) => console.error("Failed to queue staff.assigned for VBL sync", err));
    }
    res.json({ courseId: course.id, trainerId: next.id, notified: notices.length });
  },
);

// ----------------------------------------------------------------- change history and restore (CRS033, CRS034)
courseLifecycleRouter.get("/:id/history", requireAuth, async (req: AuthedRequest, res) => {
  if (!(await canViewCourseAsStaff(req.user!, req.params.id)))
    return res.status(403).json({ message: "You don't have staff access to this course." });
  const rows = await prisma.courseRevision.findMany({
    where: { courseId: req.params.id },
    orderBy: { revision: "desc" },
    take: 200,
  });
  const users = await prisma.user.findMany({
    where: {
      id: { in: [...new Set(rows.map((r) => r.changedById).filter((x): x is string => !!x))] },
    },
    select: { id: true, email: true },
  });
  const email = new Map(users.map((u) => [u.id, u.email]));
  res.json(
    rows.map((r) => ({
      ...r,
      changedByEmail: r.changedById ? (email.get(r.changedById) ?? null) : null,
    })),
  );
});

courseLifecycleRouter.post(
  "/:id/history/:revisionId/restore",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES),
  async (req: AuthedRequest, res) => {
    const course = await loadCourse(req.params.id);
    if (!course) return res.status(404).json({ message: "Course not found." });
    if (refuseIfArchived(course, res)) return;
    const rev = await prisma.courseRevision.findFirst({
      where: { id: req.params.revisionId, courseId: course.id },
    });
    if (!rev) return res.status(404).json({ message: "Revision not found." });
    const patch = revertPatch(
      (rev.changes ?? {}) as Record<string, { from: unknown; to: unknown }>,
    );
    if (!Object.keys(patch).length) {
      return res
        .status(409)
        .json({
          message:
            "That revision changed nothing that can be restored (publication, trainers and archive state are managed through their own actions).",
        });
    }
    const merged = { ...course, ...patch } as Record<string, any>;
    const problems = validateCourseSchedule({
      enrolmentOpensAt: merged.enrolmentOpensAt,
      enrolmentClosesAt: merged.enrolmentClosesAt,
      startDate: merged.startDate,
      endDate: merged.endDate,
    });
    if (problems.length)
      return res
        .status(409)
        .json({
          message: `Restoring revision ${rev.revision} would leave the course inconsistent: ${problems.join(" ")}`,
        });
    if (typeof merged.capacity === "number") {
      const active = await activeEnrolmentCount(course.id, course.unitId);
      if (merged.capacity < active)
        return res
          .status(409)
          .json({
            message: `Capacity ${merged.capacity} is below the ${active} learners already enrolled.`,
          });
    }
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of Object.keys(patch))
      changes[k] = { from: (course as any)[k] ?? null, to: patch[k] };
    let approvalToUse: string | null = null; // A34 QA029 — restoring an earlier revision is a course revision and needs approval when required
    try {
      approvalToUse = await gateCourseRevision(
        course.id,
        patch as Record<string, unknown>,
        typeof req.body?.changeApprovalId === "string" ? req.body.changeApprovalId : undefined,
      );
    } catch (e) {
      return res
        .status((e as { status?: number }).status ?? 409)
        .json({ message: (e as Error).message, code: "CHANGE_APPROVAL_REQUIRED" });
    }
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.course.update({ where: { id: course.id }, data: patch as any });
      await recordRevision(tx, {
        courseId: course.id,
        action: "RESTORED_REVISION",
        userId: req.user!.id,
        changes,
        note: `Undid revision ${rev.revision}`,
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "COURSE_REVISION_RESTORED",
          entityType: "Course",
          entityId: course.id,
          metadata: { restoredRevision: rev.revision, fields: Object.keys(patch) },
        },
      });
      return u;
    });
    await markCourseRevisionApplied(approvalToUse, req.user!); // A34 QA029
    res.json(updated);
  },
);

// ----------------------------------------------------------------- cross-course reuse (CRS039)
const reuseSchema = z.object({
  fromCourseId: z.string().min(1),
  moduleIds: z.array(z.string().min(1)).max(100).optional(),
});

courseLifecycleRouter.post(
  "/:id/reuse-content",
  requireAuth,
  requireRole(...ADMIN_COURSE_ROLES, "TRAINER"),
  async (req: AuthedRequest, res) => {
    const parsed = reuseSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Choose a source course and, optionally, which of its modules to copy." });
    if (parsed.data.fromCourseId === req.params.id)
      return res.status(400).json({ message: "Pick a different course to reuse content from." });
    const target = await loadCourse(req.params.id);
    if (!target) return res.status(404).json({ message: "Course not found." });
    if (refuseIfArchived(target, res)) return;
    const isAdmin = ADMIN_COURSE_ROLES.includes(req.user!.role);
    if (!isAdmin && !(await canTeachCourse(req.user!, target.id)))
      return res.status(403).json({ message: "You don't teach this course." });
    const source = await loadCourse(parsed.data.fromCourseId);
    if (!source) return res.status(404).json({ message: "Source course not found." });
    // Reuse is for content you are entitled to see as staff, or templates (which exist to be reused).
    if (!isAdmin && !source.isTemplate && !(await canViewCourseAsStaff(req.user!, source.id))) {
      return res
        .status(403)
        .json({ message: "You can only reuse content from your own courses or templates." });
    }
    const result = await prisma.$transaction(async (tx) => {
      const r = await copyModules(tx, source.id, target.id, parsed.data.moduleIds);
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "COURSE_CONTENT_REUSED",
          entityType: "Course",
          entityId: target.id,
          metadata: { fromCourseId: source.id, ...r },
        },
      });
      return r;
    });
    if (parsed.data.moduleIds && result.modules !== parsed.data.moduleIds.length) {
      // some ids did not belong to the source course; nothing wrong was copied, but say so
      return res
        .status(201)
        .json({
          ...result,
          warning: "Some selected modules were not found in the source course and were skipped.",
        });
    }
    res
      .status(201)
      .json({
        ...result,
        note: "Copied lessons are unpublished drafts. Media, attachments and SCORM packages are not copied.",
      });
  },
);

// ----------------------------------------------------------------- access / audit trail (CRS036)
courseLifecycleRouter.get(
  "/:id/audit",
  requireAuth,
  requireRole(...OVERSIGHT_READ_ROLES),
  async (req, res) => {
    const take = Math.min(Number(req.query.limit) || 100, 500);
    const rows = await prisma.auditLog.findMany({
      where: { entityType: "Course", entityId: req.params.id },
      orderBy: { createdAt: "desc" },
      take,
      include: { user: { select: { email: true, role: true } } },
    });
    res.json(
      rows.map((r) => ({
        id: r.id,
        at: r.createdAt,
        action: r.action,
        byEmail: r.user?.email ?? null,
        byRole: r.user?.role ?? null,
        metadata: r.metadata,
      })),
    );
  },
);
