// A34 TRN045 — co-trainer collaboration: a shared board of notes and tasks for the trainers of one course (lead, co-trainers, assistants, cover), with a role-based permission matrix that bulk grading enforces. Guests can read the board but not post.
import { prisma } from "./prisma.js";
import { CO_ACTIONS, coTrainerCan, collabItemProblem, type CoRole } from "./a34-trn-rules.js";
import { audit, fail, notify, trainerOf } from "./a34-kit.js";
import { canViewCourseAsStaff } from "./course-access.js";
import { hasActiveCover } from "./trainer-cover-lookup.js";

type Actor = { id: string; role: string };
export async function roleOnCourse(userId: string, courseId: string): Promise<CoRole | null> {
  const tid = await trainerOf(userId);
  if (!tid) return null;
  const c = await prisma.course.findUnique({
    where: { id: courseId },
    select: { trainerId: true },
  });
  if (!c) return null;
  if (c.trainerId === tid) return "LEAD";
  const co = await prisma.courseTrainer.findUnique({
    where: { courseId_trainerId: { courseId, trainerId: tid } },
    select: { role: true },
  });
  if (co) return co.role as CoRole;
  return (await hasActiveCover(userId, courseId)) ? "COVER" : null;
}
export async function teamPermissions(courseId: string, actor: Actor) {
  if (!(await canViewCourseAsStaff(actor, courseId)))
    fail(403, "You can't see this course's team.");
  const c = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      trainer: { select: { userId: true } },
      coTrainers: { select: { role: true, trainer: { select: { userId: true } } } },
    },
  });
  if (!c) return fail(404, "Course not found.");
  const team = [
    ...(c.trainer ? [{ userId: c.trainer.userId, role: "LEAD" as CoRole }] : []),
    ...c.coTrainers.map((x) => ({ userId: x.trainer.userId, role: x.role as CoRole })),
  ];
  const covers = await prisma.trainerHandover.findMany({
    where: { courseId, status: "scheduled", endsAt: { gt: new Date() } },
    select: { toUserId: true },
  });
  return {
    team: [...team, ...covers.map((h) => ({ userId: h.toUserId, role: "COVER" as CoRole }))].map(
      (m) => ({ ...m, can: CO_ACTIONS.filter((a) => coTrainerCan(m.role, a)) }),
    ),
  };
}
export async function addItem(
  courseId: string,
  input: {
    kind: string;
    body: string;
    assignedToUserId?: string | null;
    dueAt?: Date | null;
    pinned?: boolean;
  },
  actor: Actor,
) {
  const role = await roleOnCourse(actor.id, courseId);
  if (!role && actor.role !== "SUPER_ADMIN")
    fail(403, "You're not on this course's teaching team.");
  const assigneeRole = input.assignedToUserId
    ? await roleOnCourse(input.assignedToUserId, courseId)
    : null;
  const bad = collabItemProblem({
    kind: input.kind,
    body: input.body,
    assignedToUserId: input.assignedToUserId,
    dueAt: input.dueAt,
    now: new Date(),
    authorRole: role ?? "LEAD",
    assigneeOnCourse: !!assigneeRole && coTrainerCan(assigneeRole, "collaborate"),
  });
  if (bad) fail(400, bad);
  const row = await prisma.courseCollabItem.create({
    data: {
      courseId,
      authorUserId: actor.id,
      kind: input.kind,
      body: input.body.trim(),
      pinned: !!input.pinned,
      assignedToUserId: input.assignedToUserId ?? null,
      dueAt: input.dueAt ?? null,
    },
  });
  if (input.assignedToUserId && input.assignedToUserId !== actor.id)
    await notify(
      input.assignedToUserId,
      "Task from your co-trainer",
      input.body.trim().slice(0, 120),
    );
  await audit(actor.id, "COURSE_COLLAB_ITEM_ADDED", "CourseCollabItem", row.id, {
    courseId,
    kind: input.kind,
  });
  return row;
}
export async function board(courseId: string, actor: Actor) {
  if (!(await canViewCourseAsStaff(actor, courseId)))
    fail(403, "You can't see this course's board.");
  const items = await prisma.courseCollabItem.findMany({
    where: { courseId },
    orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
    take: 200,
  });
  const now = new Date();
  return {
    notes: items.filter((i) => i.kind === "note"),
    tasks: items
      .filter((i) => i.kind === "task")
      .map((t) => ({ ...t, overdue: !t.doneAt && !!t.dueAt && t.dueAt < now })),
    openTasks: items.filter((i) => i.kind === "task" && !i.doneAt).length,
  };
}
export async function completeTask(itemId: string, actor: Actor) {
  const i = await prisma.courseCollabItem.findUnique({ where: { id: itemId } });
  if (!i || i.kind !== "task") return fail(404, "Task not found.");
  if (i.doneAt) fail(409, "Already done.");
  if (
    i.assignedToUserId !== actor.id &&
    i.authorUserId !== actor.id &&
    !((await roleOnCourse(actor.id, i.courseId)) === "LEAD")
  )
    fail(403, "Only the assignee, the author or the lead can complete it.");
  const row = await prisma.courseCollabItem.update({
    where: { id: itemId },
    data: { doneAt: new Date() },
  });
  if (i.authorUserId !== actor.id) await notify(i.authorUserId, "Task done", i.body.slice(0, 100));
  return row;
}
export async function pinItem(itemId: string, pinned: boolean, actor: Actor) {
  const i = await prisma.courseCollabItem.findUnique({ where: { id: itemId } });
  if (!i) return fail(404, "Item not found.");
  if ((await roleOnCourse(actor.id, i.courseId)) !== "LEAD" && i.authorUserId !== actor.id)
    fail(403, "Only the lead or the author can pin.");
  return prisma.courseCollabItem.update({ where: { id: itemId }, data: { pinned } });
}
