// A39 ADM032 — course archival management. Archiving takes a course out of teaching without deleting anything: the course keeps its content, grades and certificates but becomes read-only for trainers (routes using requireTeaches now refuse writes on an archived course through isArchived). A course can be restored by the registrar or an administrator. Every change records who did it and why.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { archiveProblem } from "./a39-adm-rules.js";
const ROLES = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "ICT_ADMIN"],
  VIEW = [...ROLES, "AUDITOR", "QA_OFFICER", "DEPARTMENT_HEAD"];
export async function isArchived(courseId: string): Promise<boolean> {
  try {
    const a = await prisma.courseArchival.findUnique({ where: { courseId } });
    return !!a && !a.restoredAt;
  } catch {
    return false;
  }
}
export async function archive(
  actor: { id: string; role: string },
  courseId: string,
  reason: string,
  now = new Date(),
) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = archiveProblem(reason);
  if (bad) return fail(400, bad);
  const c = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, title: true },
  });
  if (!c) return fail(404, "No such course.");
  const cur = await prisma.courseArchival.findUnique({ where: { courseId } });
  if (cur && !cur.restoredAt) return fail(409, "This course is already archived.");
  const row = await prisma.courseArchival.upsert({
    where: { courseId },
    create: { courseId, archivedById: actor.id, reason: reason.trim(), archivedAt: now },
    update: {
      archivedById: actor.id,
      reason: reason.trim(),
      archivedAt: now,
      restoredAt: null,
      restoredById: null,
    },
  });
  await audit(actor.id, "COURSE_ARCHIVED", "Course", courseId, { reason });
  return { courseId, title: c.title, archivedAt: row.archivedAt };
}
export async function restore(
  actor: { id: string; role: string },
  courseId: string,
  now = new Date(),
) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const cur = await prisma.courseArchival.findUnique({ where: { courseId } });
  if (!cur || cur.restoredAt) return fail(409, "This course is not archived.");
  await prisma.courseArchival.update({
    where: { courseId },
    data: { restoredAt: now, restoredById: actor.id },
  });
  await audit(actor.id, "COURSE_RESTORED", "Course", courseId);
  return { courseId, restoredAt: now };
}
export async function list(actor: { role: string }, includeRestored = false) {
  if (!VIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.courseArchival.findMany({
    where: includeRestored ? {} : { restoredAt: null },
    orderBy: { archivedAt: "desc" },
    take: 200,
  });
  const courses = await prisma.course.findMany({
    where: { id: { in: rows.map((r) => r.courseId) } },
    select: { id: true, title: true },
  });
  const t = new Map(courses.map((c) => [c.id, c.title]));
  return rows.map((r) => ({ ...r, title: t.get(r.courseId) ?? "(deleted course)" }));
}
