// A43 CNT030 — trainer annotations: notes pinned to a block of a lesson, private to staff or shown to learners as a teacher's note; can be resolved.
import { prisma } from "./prisma.js";
import { mustTeachLesson, mustSeeLesson, isStaffRole, fail, type Actor } from "./a43-kit.js";
export async function add(
  actor: Actor,
  lessonId: string,
  input: { body: string; blockRef?: string; audience: "staff" | "learners" },
) {
  await mustTeachLesson(actor, lessonId);
  const body = input.body.trim();
  if (!body) fail(400, "Write the note.");
  return prisma.a43LessonAnnotation.create({
    data: {
      lessonId,
      authorId: actor.id,
      body: body.slice(0, 2000),
      blockRef: input.blockRef ?? null,
      audience: input.audience,
    },
  });
}
export async function list(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const staff = isStaffRole(actor.role);
  return prisma.a43LessonAnnotation.findMany({
    where: { lessonId, ...(staff ? {} : { audience: "learners", resolved: false }) },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
}
export async function resolve(actor: Actor, id: string, resolved: boolean) {
  const a = await prisma.a43LessonAnnotation.findUnique({ where: { id } });
  if (!a) return fail(404, "Note not found.");
  await mustTeachLesson(actor, a.lessonId);
  return prisma.a43LessonAnnotation.update({ where: { id }, data: { resolved } });
}
export async function remove(actor: Actor, id: string) {
  const a = await prisma.a43LessonAnnotation.findUnique({ where: { id } });
  if (!a) return fail(404, "Note not found.");
  await mustTeachLesson(actor, a.lessonId);
  if (a.authorId !== actor.id && actor.role === "TRAINER")
    fail(403, "Only the author or an office role can delete a note.");
  await prisma.a43LessonAnnotation.delete({ where: { id } });
  return { removed: id };
}
