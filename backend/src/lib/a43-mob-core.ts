// A43 MOB — student/trainer context for mobile services.
import { prisma } from "./prisma.js";
import { fail, studentIdOf, type Actor } from "./a43-kit.js";
export async function mustStudent(actor: Actor) {
  const sid = await studentIdOf(actor.id);
  if (!sid) return fail(403, "This is for learners.");
  return sid;
}
export async function myCourseIds(actor: Actor): Promise<string[]> {
  const st = await studentIdOf(actor.id);
  if (st)
    return [
      ...new Set(
        (
          await prisma.enrollment.findMany({
            where: { studentId: st, status: "in_progress", courseId: { not: null } },
            select: { courseId: true },
            take: 500,
          })
        ).map((e) => e.courseId!),
      ),
    ];
  const t = await prisma.trainer.findUnique({ where: { userId: actor.id }, select: { id: true } });
  return t
    ? (
        await prisma.course.findMany({
          where: { trainerId: t.id },
          select: { id: true },
          take: 500,
        })
      ).map((c) => c.id)
    : [];
}
export async function courseLessonRows(courseId: string) {
  const mods = await prisma.courseModule.findMany({
    where: { courseId },
    orderBy: { order: "asc" },
    select: { id: true, title: true, order: true },
  });
  const ls = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) }, isPublished: true },
    orderBy: { order: "asc" },
    select: {
      id: true,
      title: true,
      moduleId: true,
      contentType: true,
      durationMins: true,
      offlineAvailable: true,
      mediaAssetId: true,
      contentBody: true,
      order: true,
    },
  });
  return { mods, ls };
}
export { fail, type Actor };
