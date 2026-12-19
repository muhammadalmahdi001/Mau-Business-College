// A43 CNT023 — lesson prerequisites: a lesson can require other lessons of the same course first; cycles are refused; the learner view says exactly what is still to do.
import { prisma } from "./prisma.js";
import { prerequisiteCycle } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  lessonCtx,
  upsertSetting,
  studentIdOf,
  parseJsonArray,
  fail,
  type Actor,
} from "./a43-kit.js";
async function courseLessons(courseId: string) {
  const mods = await prisma.courseModule.findMany({
    where: { courseId },
    select: { id: true },
    take: 300,
  });
  return prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) } },
    select: { id: true, title: true },
    take: 3000,
  });
}
export async function setPrerequisites(actor: Actor, lessonId: string, ids: string[]) {
  const l = await mustTeachLesson(actor, lessonId);
  const all = await courseLessons(l.courseId);
  const ok = new Set(all.map((x) => x.id));
  if (ids.includes(lessonId)) fail(400, "A lesson cannot be its own prerequisite.");
  const bad = ids.filter((i) => !ok.has(i));
  if (bad.length) fail(400, "Prerequisites must be lessons of the same course.");
  const rows = await prisma.a43LessonSetting.findMany({
    where: { lessonId: { in: all.map((x) => x.id) } },
    select: { lessonId: true, prerequisiteLessonIds: true },
    take: 3000,
  });
  const graph: Record<string, string[]> = {};
  for (const r of rows) graph[r.lessonId] = parseJsonArray<string>(r.prerequisiteLessonIds);
  const cycle = prerequisiteCycle(graph, lessonId, ids);
  if (cycle)
    fail(
      409,
      `That would create a loop: ${cycle.map((c) => all.find((x) => x.id === c)?.title ?? c).join(" → ")}.`,
    );
  await upsertSetting(lessonId, actor.id, { prerequisiteLessonIds: ids });
  return { lessonId, prerequisiteLessonIds: ids };
}
export async function mine(actor: Actor, lessonId: string) {
  const l = await mustSeeLesson(actor, lessonId);
  const s = await prisma.a43LessonSetting.findUnique({ where: { lessonId } });
  const ids = parseJsonArray<string>(s?.prerequisiteLessonIds);
  if (!ids.length) return { lessonId, required: [], unlocked: true };
  const titles = await prisma.lesson.findMany({
    where: { id: { in: ids } },
    select: { id: true, title: true },
  });
  const sid = await studentIdOf(actor.id);
  const done = sid
    ? await prisma.lessonProgress.findMany({
        where: { studentId: sid, lessonId: { in: ids } },
        select: { lessonId: true },
      })
    : [];
  const d = new Set(done.map((x) => x.lessonId));
  const required = ids.map((i) => ({
    lessonId: i,
    title: titles.find((t) => t.id === i)?.title ?? "Lesson",
    done: d.has(i),
  }));
  void l;
  return { lessonId, required, unlocked: required.every((r) => r.done) };
}
export const forCourse = async (actor: Actor, lessonId: string) => {
  const l = await mustTeachLesson(actor, lessonId);
  const all = await courseLessons(l.courseId);
  const rows = await prisma.a43LessonSetting.findMany({
    where: { lessonId: { in: all.map((x) => x.id) } },
    select: { lessonId: true, prerequisiteLessonIds: true },
    take: 3000,
  });
  return rows
    .filter((r) => parseJsonArray(r.prerequisiteLessonIds).length)
    .map((r) => ({
      lessonId: r.lessonId,
      title: all.find((x) => x.id === r.lessonId)?.title,
      requires: parseJsonArray<string>(r.prerequisiteLessonIds).map(
        (i) => all.find((x) => x.id === i)?.title ?? i,
      ),
    }));
};
void lessonCtx;
