// A35 EXT019 — examiner conflict-of-interest declaration: beyond the accept/decline conflict at appointment, an examiner can declare a conflict on one course at any time (a relative studies there, they once taught it, a commercial tie). That course closes to them immediately, the office is told, and only the office can lift it after review; the other courses stay open.
import { prisma } from "./prisma.js";
import { mayManageExaminers, mayReadModeration, MIN_COMMENT } from "./examiner-rules.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function declareCourseConflict(actor: Actor, courseId: string, note: string) {
  if (actor.role !== "EXTERNAL_EXAMINER") fail(403, "Only examiners declare their own conflicts.");
  if (note.trim().length < MIN_COMMENT)
    fail(400, `Describe the conflict in at least ${MIN_COMMENT} characters.`);
  const grants = await prisma.examinerAssignment.findMany({
    where: { examinerUserId: actor.id, status: "active" },
    take: 50,
  });
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, title: true, unit: { select: { programmeId: true } } },
  });
  if (!course) return fail(404, "Course not found.");
  const g = grants.find(
    (x) => x.courseId === courseId || (x.programmeId && x.programmeId === course.unit?.programmeId),
  );
  if (!g) return fail(404, "Course not found.");
  const row = await prisma.examinerCourseConflict.upsert({
    where: { assignmentId_courseId: { assignmentId: g.id, courseId } },
    create: { assignmentId: g.id, examinerUserId: actor.id, courseId, note: note.trim() },
    update: { note: note.trim() },
  });
  for (const id of new Set([
    g.assignedById,
    ...(await activeUsersWithRole("EXAMINATION_OFFICER", 10)),
  ]))
    await notify(
      id,
      "An examiner declared a conflict of interest",
      `${course.title}. Their access to this course is closed until you review it.`,
    );
  await audit(actor.id, "EXAMINER_COURSE_CONFLICT_DECLARED", "Course", courseId, {
    assignmentId: g.id,
  });
  return row;
}
export async function myConflicts(actor: Actor) {
  return prisma.examinerCourseConflict.findMany({
    where: { examinerUserId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
export async function conflictRegister(actor: Actor) {
  if (!mayReadModeration(actor.role)) fail(403, "You can't read the conflict register.");
  return prisma.examinerCourseConflict.findMany({ orderBy: { createdAt: "desc" }, take: 300 });
}
export async function liftConflict(actor: Actor, conflictId: string, reason: string) {
  if (!mayManageExaminers(actor.role))
    fail(403, "Only the examination office can lift a conflict.");
  if (reason.trim().length < 10)
    fail(400, "Say why the conflict no longer applies (at least 10 characters).");
  const c = await prisma.examinerCourseConflict.findUnique({ where: { id: conflictId } });
  if (!c) return fail(404, "Conflict not found.");
  await prisma.examinerCourseConflict.delete({ where: { id: conflictId } });
  await audit(actor.id, "EXAMINER_COURSE_CONFLICT_LIFTED", "Course", c.courseId, {
    examinerUserId: c.examinerUserId,
    reason,
  });
  await notify(
    c.examinerUserId,
    "Your conflict declaration was reviewed",
    "The course is open to you again.",
  );
  return { lifted: true };
}
