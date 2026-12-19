// A42 PATH019 — trainer-assigned learning paths. A trainer or programme staff member assigns a path to a learner with a reason and optional due date; the learner is notified, sees it in their list, and it can be withdrawn.
import { prisma } from "./prisma.js";
import { canTeachCourse } from "./course-access.js";
import { fail, audit, notify, PATH_MANAGERS, type Actor } from "./a42-kit.js";
import { studentById } from "./a42-path-core.js";
async function mayAssign(actor: Actor, studentId: string) {
  if ((PATH_MANAGERS as readonly string[]).includes(actor.role)) return;
  if (actor.role !== "TRAINER")
    return fail(403, "Only trainers and programme staff can assign paths.");
  const courses = await prisma.course.findMany({
    where: { unit: { enrollments: { some: { studentId } } } },
    select: { id: true },
    take: 50,
  });
  for (const c of courses) if (await canTeachCourse(actor, c.id)) return;
  return fail(403, "You can only assign paths to learners you teach.");
}
export async function assign(
  actor: Actor,
  pathId: string,
  studentId: string,
  i: { source?: string; reason?: string; dueAt?: Date },
  now = new Date(),
) {
  const s = await studentById(studentId);
  await mayAssign(actor, studentId);
  const p = await prisma.learningPath.findUnique({
    where: { id: pathId },
    select: { id: true, title: true, programmeId: true, isPublished: true },
  });
  if (!p) return fail(404, "Learning path not found.");
  if (!p.isPublished) return fail(409, "Publish the path before assigning it.");
  if (p.programmeId !== s.programmeId)
    return fail(400, "That path belongs to a different programme.");
  if (i.dueAt && i.dueAt <= now) return fail(400, "The due date must be in the future.");
  const cur = await prisma.pathAssignment.findUnique({
    where: { pathId_studentId: { pathId, studentId } },
  });
  if (cur?.status === "active") return fail(409, "This learner already has that path.");
  const data = {
    assignedById: actor.id,
    source: i.source ?? "trainer",
    reason: i.reason?.trim().slice(0, 300) || null,
    dueAt: i.dueAt ?? null,
    status: "active",
    completedAt: null,
    createdAt: now,
  };
  const row = cur
    ? await prisma.pathAssignment.update({ where: { id: cur.id }, data })
    : await prisma.pathAssignment.create({ data: { pathId, studentId, ...data } });
  await notify(
    s.userId,
    "New learning path",
    `${p.title} was assigned to you${i.reason ? `: ${i.reason}` : ""}.`,
  );
  await audit(actor.id, "path.assign", "LearningPath", pathId, { studentId, source: data.source });
  return row;
}
export async function withdraw(actor: Actor, id: string) {
  const a = await prisma.pathAssignment.findUnique({ where: { id } });
  if (!a) return fail(404, "Assignment not found.");
  await mayAssign(actor, a.studentId);
  const u = await prisma.pathAssignment.update({ where: { id }, data: { status: "withdrawn" } });
  await audit(actor.id, "path.withdraw", "LearningPath", a.pathId, { studentId: a.studentId });
  return u;
}
export const mine = async (actor: Actor) => {
  const st = await prisma.student.findUnique({ where: { userId: actor.id }, select: { id: true } });
  if (!st) return [];
  const rows = await prisma.pathAssignment.findMany({
    where: { studentId: st.id, status: "active" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const paths = await prisma.learningPath.findMany({
    where: { id: { in: rows.map((r) => r.pathId) } },
    select: { id: true, title: true },
  });
  return rows.map((r) => ({ ...r, title: paths.find((p) => p.id === r.pathId)?.title ?? "" }));
};
export const forStudent = async (actor: Actor, studentId: string) => {
  await mayAssign(actor, studentId);
  return prisma.pathAssignment.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
};
