// A36 LIB022 — trainer-recommended reading: a trainer recommends one resource to a course with a short reason and a priority, without building a whole list. It lands on the course's "Trainer recommendations" list (created on first use and kept published) and enrolled learners are told.
import { prisma } from "./prisma.js";
import { fail, teachingCourse } from "./a35-kit.js";
import {
  addCourseItem,
  createCourseList,
  publishCourseList,
} from "./course-reading-list-service.js";
import type { Actor } from "./library-policy-core.js";
const TITLE = "Trainer recommendations";
export async function recommendToCourse(
  actor: Actor,
  courseId: string,
  resourceId: string,
  reason: string,
  priority = "recommended",
  weekNo?: number | null,
) {
  await teachingCourse(actor, courseId);
  if (reason.trim().length < 5)
    return fail(400, "Tell learners briefly why you recommend it (5+ characters).");
  let list = await prisma.courseReadingList.findFirst({ where: { courseId, title: TITLE } });
  if (!list) list = await createCourseList(actor, courseId, TITLE);
  const it = await addCourseItem(actor, list.id, resourceId, { priority, weekNo, note: reason });
  if (list.status !== "published")
    await publishCourseList(actor, list.id, true).catch(() => undefined);
  return it;
}
export async function myRecommendations(actor: Actor, courseId?: string) {
  const lists = await prisma.courseReadingList.findMany({
    where: { title: TITLE, ...(courseId ? { courseId } : {}) },
    select: { id: true, courseId: true },
    take: 100,
  });
  return prisma.courseReadingItem.findMany({
    where: { listId: { in: lists.map((l) => l.id) }, recommendedById: actor.id },
    orderBy: { addedAt: "desc" },
    take: 100,
  });
}
