// A15 (PRV024, SEC003) — who may see ONE student's learning analytics (mastery, weak topics).
// Before: any trainer could read any student's analytics by id. Now a trainer must teach a course the student is in.
// Examination officers and super admins keep their institution-wide access.
import { prisma } from "./prisma.js";
import { enrolmentInCourse } from "./analytics-access-rules.js";
export { enrolmentInCourse };
import { teachingCourseFilter, trainerIdForUser } from "./course-access.js";

export const INSTITUTION_WIDE_ANALYTICS_ROLES = ["EXAMINATION_OFFICER", "SUPER_ADMIN"] as const;

export async function canViewStudentAnalytics(
  actor: { id: string; role: string },
  studentId: string,
): Promise<boolean> {
  if ((INSTITUTION_WIDE_ANALYTICS_ROLES as readonly string[]).includes(actor.role)) return true;
  if (actor.role !== "TRAINER") return false;
  const trainerId = await trainerIdForUser(actor.id);
  if (!trainerId) return false;
  const courses = await prisma.course.findMany({
    where: teachingCourseFilter(trainerId),
    select: { id: true, unitId: true },
  });
  if (courses.length === 0) return false;
  const hit = await prisma.enrollment.findFirst({
    where: {
      studentId,
      status: { not: "withdrawn" },
      OR: courses.map((c) => ({ unitId: c.unitId, OR: [{ courseId: c.id }, { courseId: null }] })),
    },
    select: { id: true },
  });
  return Boolean(hit);
}
