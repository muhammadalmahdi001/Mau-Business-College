// A43 — shared helpers for the CNT, LIVE and MOB services: lesson/session context, role guards, notifications. Re-exports the A42 kit.
export * from "./a42-kit.js";
import { createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import { fail, notify, type Actor } from "./a42-kit.js";
import { canAccessCourseContent, canTeachCourse, COURSE_OVERSIGHT_ROLES } from "./course-access.js";

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const CONTENT_MANAGERS = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
] as const;
export const QA_ROLES = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
] as const;
export const isOversight = (role: string) => (COURSE_OVERSIGHT_ROLES as string[]).includes(role);

export type LessonCtx = {
  id: string;
  title: string;
  courseId: string;
  courseTitle: string;
  unitId: string;
  contentBody: string | null;
  blocks: unknown;
  contentType: string;
  durationMins: number | null;
  isPublished: boolean;
  outcomesCovered: string[];
  tags: string[];
  moduleId: string;
};
/** Loads a lesson with the course it belongs to (the generated models have scalar ids only, so this is two queries). */
export async function lessonCtx(lessonId: string): Promise<LessonCtx> {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      title: true,
      moduleId: true,
      contentBody: true,
      blocks: true,
      contentType: true,
      durationMins: true,
      isPublished: true,
      outcomesCovered: true,
      tags: true,
    },
  });
  if (!l) return fail(404, "Lesson not found.");
  const m = await prisma.courseModule.findUnique({
    where: { id: l.moduleId },
    select: { courseId: true },
  });
  if (!m) return fail(404, "Lesson has no course.");
  const c = await prisma.course.findUnique({
    where: { id: m.courseId },
    select: { id: true, title: true, unitId: true },
  });
  if (!c) return fail(404, "Course not found.");
  return { ...l, courseId: c.id, courseTitle: c.title, unitId: c.unitId };
}
/** Trainer of the course or an office role may change the lesson. */
export async function mustTeachLesson(actor: Actor, lessonId: string) {
  const l = await lessonCtx(lessonId);
  if (isOversight(actor.role) && (CONTENT_MANAGERS as readonly string[]).includes(actor.role))
    return l;
  if (actor.role === "TRAINER" && (await canTeachCourse(actor, l.courseId))) return l;
  return fail(403, "You don't teach this course.");
}
/** Anyone who may open the course content may read the lesson facts. */
export async function mustSeeLesson(actor: Actor, lessonId: string) {
  const l = await lessonCtx(lessonId);
  if (!(await canAccessCourseContent(actor, l.courseId)))
    return fail(403, "You can't open this course.");
  return l;
}
export const isStaffRole = (role: string) => role === "TRAINER" || isOversight(role);
export async function groupsOf(userId: string): Promise<string[]> {
  const s = await prisma.student
    .findUnique({ where: { userId }, select: { programmeId: true, intake: true } })
    .catch(() => null);
  return [s?.programmeId, s?.intake].filter((x): x is string => !!x);
}
export async function settingOf(lessonId: string) {
  return (await prisma.a43LessonSetting.findUnique({ where: { lessonId } })) ?? null;
}
export async function upsertSetting(
  lessonId: string,
  actorId: string,
  data: Record<string, unknown>,
) {
  const base = { prerequisiteLessonIds: [], visibleGroups: [], furtherReading: [], objectives: [] };
  return prisma.a43LessonSetting.upsert({
    where: { lessonId },
    create: { lessonId, ...base, ...data, updatedById: actorId } as never,
    update: { ...data, updatedById: actorId, updatedAt: new Date() } as never,
  });
}
export async function notifyCourseUsers(courseId: string, title: string, body: string) {
  const ids = await prisma.enrollment.findMany({
    where: { courseId, status: "in_progress" },
    select: { studentId: true },
    take: 2000,
  });
  const studs = await prisma.student.findMany({
    where: { id: { in: ids.map((i) => i.studentId) } },
    select: { userId: true },
    take: 2000,
  });
  let n = 0;
  for (const s of studs) {
    await notify(s.userId, title.slice(0, 120), body.slice(0, 500));
    n++;
  }
  return n;
}
export const parseJsonArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const lessonText = (l: { contentBody: string | null }) => l.contentBody ?? "";
export const nowIso = () => new Date().toISOString();
export type { Actor };
export { canTeachCourse, canAccessCourseContent };
export { fail, notify };
