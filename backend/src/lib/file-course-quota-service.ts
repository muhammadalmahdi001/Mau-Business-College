// A36 FIL008 — per-course file allowance. Set by the ICT office or the programme coordinator; trainers see usage for the courses they teach. Uploads into a course are refused once the course is full.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { quotaRuleProblem } from "./a36-fil-rules.js";
import { courseUsage, quotaStatus } from "./file-quota-core.js";
import { FILE_ADMIN, type Actor } from "./file-core.js";
import { canTeachCourse } from "./course-access.js";
const SETTERS = [...FILE_ADMIN, "PROGRAMME_COORDINATOR", "REGISTRAR"];
export async function setCourseQuota(actor: Actor, courseId: string, maxMb: number) {
  if (!SETTERS.includes(actor.role))
    return fail(
      403,
      "Only the ICT office, registrar or programme coordinator can set course allowances.",
    );
  const bad = quotaRuleProblem("course", courseId, maxMb);
  if (bad) return fail(400, bad);
  if (!(await prisma.course.findUnique({ where: { id: courseId }, select: { id: true } })))
    return fail(404, "Course not found.");
  const cur = await prisma.fileQuotaRule.findFirst({
    where: { scope: "course", scopeId: courseId },
  });
  const row = cur
    ? await prisma.fileQuotaRule.update({
        where: { id: cur.id },
        data: { maxMb, updatedById: actor.id, updatedAt: new Date() },
      })
    : await prisma.fileQuotaRule.create({
        data: { scope: "course", scopeId: courseId, maxMb, updatedById: actor.id },
      });
  await audit(actor.id, "FILE_QUOTA_COURSE_SET", "FileQuotaRule", row.id, { courseId, maxMb });
  return row;
}
export async function clearCourseQuota(actor: Actor, courseId: string) {
  if (!SETTERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.fileQuotaRule.deleteMany({
    where: { scope: "course", scopeId: courseId },
  });
  await audit(actor.id, "FILE_QUOTA_COURSE_CLEARED", "FileQuotaRule", courseId);
  return { removed: r.count };
}
export async function courseQuotaStatus(actor: Actor, courseId: string) {
  if (!SETTERS.includes(actor.role) && !(await canTeachCourse(actor, courseId)))
    return fail(403, "You don't teach this course.");
  const r = await prisma.fileQuotaRule.findFirst({ where: { scope: "course", scopeId: courseId } });
  return { courseId, ...quotaStatus(r?.maxMb ?? null, await courseUsage(courseId)) };
}
