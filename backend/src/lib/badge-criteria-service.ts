// A32 CER019 — badge criteria: a badge can be earned automatically on course completion, a grade, or attendance; evaluated whenever a student completes a course.
import { prisma } from "./prisma.js";
import { badgeCriteriaMet, badgeCriteriaProblem } from "./certificate-ops-rules.js";
import { attendanceRate } from "./attendance-rules.js";
import { buildGradebook } from "./gradebook-service.js";
import { notifyAchievement } from "./achievement-notification-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function setCriteria(
  badgeId: string,
  input: { kind: string; threshold?: number | null; courseId?: string | null },
  actorId: string,
) {
  const bad = badgeCriteriaProblem(input);
  if (bad) fail(400, bad);
  if (!(await prisma.badge.findUnique({ where: { id: badgeId }, select: { id: true } })))
    fail(404, "Badge not found.");
  if (
    input.courseId &&
    !(await prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true } }))
  )
    fail(404, "Course not found.");
  const data = {
    kind: input.kind,
    threshold: input.threshold ?? null,
    courseId: input.kind === "manual" ? null : (input.courseId ?? null),
    createdById: actorId,
  };
  const row = await prisma.badgeCriteria.upsert({
    where: { badgeId },
    create: { badgeId, ...data },
    update: data,
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "BADGE_CRITERIA_SET",
      entityType: "Badge",
      entityId: badgeId,
      metadata: data as object,
    },
  });
  return row;
}
export async function removeCriteria(badgeId: string, actorId: string) {
  const r = await prisma.badgeCriteria.deleteMany({ where: { badgeId } });
  if (r.count === 0) fail(404, "That badge has no criteria.");
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "BADGE_CRITERIA_REMOVED",
      entityType: "Badge",
      entityId: badgeId,
    },
  });
  return { ok: true };
}
export async function listCriteria() {
  return prisma.badgeCriteria.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
}
/** Awards every badge whose criteria this student now meets in this course. Safe to call repeatedly. */
export async function awardEarnedBadges(
  studentUserId: string,
  courseId: string,
): Promise<string[]> {
  const awarded: string[] = [];
  try {
    const student = await prisma.student.findUnique({
      where: { userId: studentUserId },
      select: { id: true },
    });
    const crit = await prisma.badgeCriteria.findMany({
      where: { courseId, kind: { not: "manual" } },
    });
    if (!student || crit.length === 0) return awarded;
    const course = await prisma.course.findUnique({
      where: { id: courseId },
      select: { unitId: true },
    });
    const enrol = course
      ? await prisma.enrollment.findFirst({
          where: { studentId: student.id, unitId: course.unitId },
          orderBy: { createdAt: "desc" },
          select: { status: true },
        })
      : null;
    const att = crit.some((c) => c.kind === "attendance_at_least")
      ? attendanceRate(
          await prisma.attendanceRecord.findMany({
            where: { studentId: student.id, courseId },
            select: { status: true, present: true },
          }),
        ).rate
      : null;
    const percent = crit.some((c) => c.kind === "grade_at_least")
      ? ((await buildGradebook(courseId, { forUserId: studentUserId }))?.rows[0]?.overall.percent ??
        null)
      : null;
    for (const c of crit) {
      if (
        !badgeCriteriaMet(c, {
          completed: enrol?.status === "completed",
          percent,
          attendanceRate: att,
        })
      )
        continue;
      if (
        await prisma.studentBadge.findUnique({
          where: { studentId_badgeId: { studentId: student.id, badgeId: c.badgeId } },
          select: { id: true },
        })
      )
        continue;
      await prisma.studentBadge.create({
        data: { studentId: student.id, badgeId: c.badgeId, awardedById: studentUserId },
      });
      const badge = await prisma.badge.findUnique({
        where: { id: c.badgeId },
        select: { name: true },
      });
      await prisma.auditLog.create({
        data: {
          userId: studentUserId,
          action: "BADGE_AWARDED",
          entityType: "Badge",
          entityId: c.badgeId,
          metadata: { studentId: student.id, source: "criteria", kind: c.kind },
        },
      });
      await notifyAchievement(
        studentUserId,
        `Badge earned: ${badge?.name ?? "Badge"}`,
        "You met the criteria for this badge. See it on your Achievements page.",
      );
      awarded.push(c.badgeId);
    }
  } catch (err) {
    console.error("Badge criteria evaluation failed", err);
  }
  return awarded;
}
