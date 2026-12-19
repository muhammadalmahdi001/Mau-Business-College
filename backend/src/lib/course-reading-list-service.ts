// A36 LIB021 — course-specific reading lists. A trainer builds a list for a course (items with priority and week), publishes it (needs at least one required item) and enrolled learners see it, ordered required-first then by week.
import { prisma } from "./prisma.js";
import {
  audit,
  fail,
  notify,
  teachingCourse,
  myCourses,
  enrolledStudentIds,
  userIdOfStudent,
} from "./a35-kit.js";
import { MAX_LIST_ITEMS, listItemProblem, orderItems, publishProblem } from "./a36-lib-rules.js";
import { resourceOf, type Actor } from "./library-policy-core.js";
export async function listOf(actor: Actor, id: string) {
  const l =
    (await prisma.courseReadingList.findUnique({ where: { id } })) ??
    fail(404, "Reading list not found.");
  await teachingCourse(actor, l.courseId);
  return l;
}
export async function createCourseList(actor: Actor, courseId: string, title: string) {
  await teachingCourse(actor, courseId);
  if (!title.trim() || title.length > 120)
    return fail(400, "Give the list a title of up to 120 characters.");
  if ((await prisma.courseReadingList.count({ where: { courseId } })) >= 10)
    return fail(409, "A course can have at most 10 reading lists.");
  const l = await prisma.courseReadingList.create({
    data: { courseId, title: title.trim(), createdById: actor.id },
  });
  await audit(actor.id, "COURSE_READING_LIST_CREATED", "CourseReadingList", l.id);
  return l;
}
export async function addCourseItem(
  actor: Actor,
  listId: string,
  resourceId: string,
  input: { priority?: string; weekNo?: number | null; note?: string | null },
) {
  const l = await listOf(actor, listId);
  await resourceOf(resourceId);
  const pr = input.priority ?? "recommended";
  const bad = listItemProblem({ priority: pr, weekNo: input.weekNo, note: input.note });
  if (bad) return fail(400, bad);
  const n = await prisma.courseReadingItem.count({ where: { listId } });
  if (n >= MAX_LIST_ITEMS) return fail(409, `A list holds at most ${MAX_LIST_ITEMS} items.`);
  if (
    await prisma.courseReadingItem.findUnique({
      where: { listId_resourceId: { listId, resourceId } },
    })
  )
    return fail(409, "That resource is already on the list.");
  const it = await prisma.courseReadingItem.create({
    data: {
      listId,
      resourceId,
      priority: pr,
      weekNo: input.weekNo ?? null,
      note: input.note?.trim() || null,
      recommendedById: actor.id,
      position: n,
    },
  });
  if (l.status === "published")
    for (const sid of await enrolledStudentIds(l.courseId)) {
      const u = await userIdOfStudent(sid);
      if (u) await notify(u, "New reading added", `A ${pr} item was added to "${l.title}".`);
    }
  return it;
}
export async function removeCourseItem(actor: Actor, listId: string, resourceId: string) {
  await listOf(actor, listId);
  const r = await prisma.courseReadingItem.deleteMany({ where: { listId, resourceId } });
  return { removed: r.count };
}
export async function publishCourseList(actor: Actor, listId: string, publish = true) {
  const l = await listOf(actor, listId);
  if (publish) {
    const bad = publishProblem(
      await prisma.courseReadingItem.findMany({ where: { listId }, select: { priority: true } }),
    );
    if (bad) return fail(400, bad);
  }
  const r = await prisma.courseReadingList.update({
    where: { id: listId },
    data: { status: publish ? "published" : "draft" },
  });
  if (publish && l.status !== "published")
    for (const sid of await enrolledStudentIds(l.courseId)) {
      const u = await userIdOfStudent(sid);
      if (u) await notify(u, "Reading list published", `"${l.title}" is ready.`);
    }
  await audit(
    actor.id,
    publish ? "COURSE_READING_LIST_PUBLISHED" : "COURSE_READING_LIST_UNPUBLISHED",
    "CourseReadingList",
    listId,
  );
  return r;
}
export async function courseListsForTrainer(actor: Actor, courseId: string) {
  await teachingCourse(actor, courseId);
  return prisma.courseReadingList.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
}
export async function listWithItems(listId: string) {
  const l =
    (await prisma.courseReadingList.findUnique({ where: { id: listId } })) ??
    fail(404, "Reading list not found.");
  const items = orderItems(
    await prisma.courseReadingItem.findMany({ where: { listId }, take: 200 }),
  );
  const res = new Map(
    (
      await prisma.libraryResource.findMany({
        where: { id: { in: items.map((i) => i.resourceId) } },
        select: { id: true, title: true, author: true, type: true },
      })
    ).map((r) => [r.id, r]),
  );
  return { list: l, items: items.map((i) => ({ ...i, resource: res.get(i.resourceId) ?? null })) };
}
export async function myCourseLists(userId: string) {
  const { courses } = await myCourses(userId);
  const lists = await prisma.courseReadingList.findMany({
    where: { courseId: { in: courses.map((c) => c.courseId) }, status: "published" },
    take: 60,
  });
  return Promise.all(lists.map((l) => listWithItems(l.id)));
}
