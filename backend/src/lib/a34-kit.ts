// A34 — shared helpers; re-exports the A33 kit so A34 services import from one place.
export {
  fail,
  audit,
  notify,
  userIdOfStudent,
  enrolledStudentIds,
  teachingAssignment,
  enrolledInAssignment,
  questionOf,
} from "./a33-kit.js";
import { prisma } from "./prisma.js";
import { canTeachCourse } from "./course-access.js";
import { fail } from "./a33-kit.js";
const OFFICE = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"];
export const isOffice = (role: string) => OFFICE.includes(role);
/** Loads an assessment and refuses unless the actor teaches its course (or is registry office). */
export async function teachingAssessment(
  actor: { id: string; role: string },
  assessmentId: string,
) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    include: { course: { select: { unitId: true } } },
  });
  if (!a) return fail(404, "Assessment not found.");
  if (!isOffice(actor.role) && !(await canTeachCourse(actor, a.courseId)))
    fail(403, "You don't teach this course.");
  return a;
}
/** Loads a unit's course set and refuses unless the actor teaches at least one course on the unit (or is office). */
export async function teachingUnit(actor: { id: string; role: string }, unitId: string) {
  const unit = await prisma.unit.findUnique({ where: { id: unitId }, select: { id: true } });
  if (!unit) return fail(404, "Unit not found.");
  if (
    isOffice(actor.role) ||
    ["QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD", "EXAMINATION_OFFICER"].includes(actor.role)
  )
    return unit;
  const courses = await prisma.course.findMany({
    where: { unitId },
    select: { id: true },
    take: 50,
  });
  for (const c of courses) if (await canTeachCourse(actor, c.id)) return unit;
  return fail(403, "You don't teach this unit.");
}
export const sittingStudentId = async (userId: string) =>
  (await prisma.student.findUnique({ where: { userId }, select: { id: true } }))?.id ?? null;
/** Refuses unless the actor teaches the course (or is registry office). */
export async function teachingCourse(actor: { id: string; role: string }, courseId: string) {
  const c = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, unitId: true, title: true },
  });
  if (!c) return fail(404, "Course not found.");
  if (!isOffice(actor.role) && !(await canTeachCourse(actor, courseId)))
    fail(403, "You don't teach this course.");
  return c;
}
/** Institution switches stored in SystemSetting (default off): the new restrictions only bite once an administrator turns them on. */
export async function settingOn(key: string): Promise<boolean> {
  const row = await prisma.systemSetting.findUnique({ where: { key } }).catch(() => null);
  if (row?.value === true || row?.value === "true") return true;
  if (row) return false;
  // A38 LMS026: a flag of the same name that is fully rolled out switches this on when no explicit setting exists.
  try {
    return await (await import("./feature-flag-service.js")).flagFullyOn(key);
  } catch {
    return false;
  }
}
export async function setSetting(key: string, on: boolean, actorId: string) {
  await (await import("./setting-change-service.js")).record(actorId, key, on); // A38 LMS030: history of who changed what
  return { key, on };
}
export const trainerOf = async (userId: string) =>
  (await prisma.trainer.findUnique({ where: { userId }, select: { id: true } }))?.id ?? null;
export const studentOf = async (userId: string) =>
  (await prisma.student.findUnique({ where: { userId }, select: { id: true, userId: true } })) ??
  fail(403, "This is for enrolled learners.");
import { loadStudentCourseScope } from "./student-course-scope-db.js";
export async function myCourses(userId: string) {
  const st = await studentOf(userId);
  const scope = await loadStudentCourseScope(st.id);
  return {
    student: st,
    courses: scope.map((c) => ({
      courseId: c.courseId,
      title:
        (c as { title?: string; courseTitle?: string }).title ??
        (c as { courseTitle?: string }).courseTitle ??
        "",
    })),
  };
}
