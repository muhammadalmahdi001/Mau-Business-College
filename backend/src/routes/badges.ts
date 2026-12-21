import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  awardStatus,
  awardVerdict,
  AWARD_ANY_STUDENT,
  canRevokeBadge,
  checkBadge,
} from "../lib/badge-awards.js"; // A10, A14
import { canTeachCourse } from "../lib/course-access.js";
import { achievementHistory } from "../lib/course-certificate-service.js";
import { loadStudentCourseScope } from "../lib/student-course-scope-db.js";

export const badgesRouter = Router();

badgesRouter.get("/", requireAuth, async (_req, res) => {
  // A14: how many students hold each badge, for the coordinator's list.
  const badges = await prisma.badge.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { awards: true } } },
  });
  res.json(badges.map(({ _count, ...b }) => ({ ...b, awardCount: _count.awards })));
});

const badgeSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(2000).nullish(),
  iconEmoji: z.string().max(40).nullish(),
});

badgesRouter.post(
  "/",
  requireAuth,
  requireRole("PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = badgeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid badge." });
    const checked = checkBadge(
      parsed.data,
      (await prisma.badge.findMany({ select: { name: true } })).map((b) => b.name),
    );
    if (!checked.ok) return res.status(checked.status).json({ message: checked.message });
    const badge = await prisma.badge.create({ data: checked.value });
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          action: "BADGE_CREATED",
          entityType: "Badge",
          entityId: badge.id,
          metadata: { name: badge.name },
        },
      })
      .catch(() => undefined);
    res.status(201).json(badge);
  },
);

const awardSchema = z.object({ studentId: z.string(), badgeId: z.string() });

badgesRouter.post(
  "/award",
  requireAuth,
  requireRole("TRAINER", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = awardSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Choose a student and badge." });

    // A10 — the student and badge must exist, and a trainer must teach this student; repeat awards do not notify again
    const [student, badge, held] = await Promise.all([
      prisma.student.findUnique({
        where: { id: parsed.data.studentId },
        select: { id: true, userId: true },
      }),
      prisma.badge.findUnique({
        where: { id: parsed.data.badgeId },
        select: { id: true, name: true },
      }),
      prisma.studentBadge.findUnique({
        where: {
          studentId_badgeId: { studentId: parsed.data.studentId, badgeId: parsed.data.badgeId },
        },
        select: { id: true },
      }),
    ]);
    let teachesStudent = false;
    if (student && !AWARD_ANY_STUDENT.has(req.user!.role)) {
      for (const c of await loadStudentCourseScope(student.id))
        if (await canTeachCourse(req.user!, c.courseId)) {
          teachesStudent = true;
          break;
        }
    }
    const v = awardVerdict({
      role: req.user!.role,
      teachesStudent,
      studentExists: !!student,
      badgeExists: !!badge,
    });
    if (!v.ok) return res.status(v.status).json({ message: v.message });
    if (!held) {
      try {
        await (
          await import("../lib/badge-eligibility-validation-service.js")
        ).validateAward(
          { id: req.user!.id, role: req.user!.role },
          parsed.data.studentId,
          parsed.data.badgeId,
        );
      } catch (e) {
        const st = (e as { status?: number }).status;
        if (st === 409) return res.status(409).json({ message: (e as Error).message });
      }
    } // A41 GAM012: a badge with criteria is awarded only when the facts meet them

    const award = await prisma.studentBadge.upsert({
      where: {
        studentId_badgeId: { studentId: parsed.data.studentId, badgeId: parsed.data.badgeId },
      },
      update: {},
      create: { ...parsed.data, awardedById: req.user!.id },
    });
    if (!held) {
      await prisma.auditLog
        .create({
          data: {
            userId: req.user!.id,
            action: "BADGE_AWARDED",
            entityType: "Badge",
            entityId: parsed.data.badgeId,
            metadata: { studentId: parsed.data.studentId },
          },
        })
        .catch(() => undefined);
      const { notifyOnce } = await import("../lib/reminder-jobs.js");
      await notifyOnce(
        [
          {
            userId: student!.userId,
            title: `You earned a badge: ${badge!.name}`.slice(0, 120),
            body: "See it on your Achievements page.",
          },
        ],
        "announcement",
        0,
      ).catch(() => undefined);
    }
    res.status(awardStatus(!!held)).json(award);
  },
);

// A14 (CER002): take an award back (awarded by mistake). Coordinators and administrators only; audit-logged.
badgesRouter.delete(
  "/award",
  requireAuth,
  requireRole("TRAINER", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = awardSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Choose a student and badge." });
    if (!canRevokeBadge(req.user!.role))
      return res
        .status(403)
        .json({ message: "Only a coordinator or administrator can take a badge back." });
    const held = await prisma.studentBadge.findUnique({
      where: { studentId_badgeId: parsed.data },
    });
    if (!held) return res.status(404).json({ message: "That student doesn't hold this badge." });
    await prisma.studentBadge.delete({ where: { id: held.id } });
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          action: "BADGE_REVOKED",
          entityType: "Badge",
          entityId: parsed.data.badgeId,
          metadata: { studentId: parsed.data.studentId },
        },
      })
      .catch(() => undefined);
    res.json({ revoked: true });
  },
);

badgesRouter.get("/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const awards = await prisma.studentBadge.findMany({
    where: { studentId: student.id },
    include: { badge: true },
    orderBy: { awardedAt: "desc" },
  });
  res.json(awards);
});

// A23 (GAM013): one newest-first history of this student's badges, micro-credentials and course certificates.
badgesRouter.get("/history", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    select: { id: true },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  res.json(await achievementHistory(student.id));
});
