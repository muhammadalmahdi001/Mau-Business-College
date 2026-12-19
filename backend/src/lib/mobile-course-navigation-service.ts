// A43 MOB003 — mobile course navigation: a compact course tree (modules, lessons, done flags, type icons, minutes) with the next lesson to open and previous/next links for swipe navigation.
import { prisma } from "./prisma.js";
import { etagOf } from "./a43-mob-rules.js";
import { courseLessonRows } from "./a43-mob-core.js";
import { mustSeeCourse } from "./a43-mob-access.js";
import { studentIdOf, type Actor } from "./a43-kit.js";
const ICON: Record<string, string> = {
  video: "play",
  pdf: "file",
  text: "doc",
  audio: "headphones",
  quiz: "check",
  live: "radio",
  scorm: "box",
  html: "doc",
};
export async function tree(actor: Actor, courseId: string) {
  await mustSeeCourse(actor, courseId);
  const { mods, ls } = await courseLessonRows(courseId);
  const sid = await studentIdOf(actor.id);
  const done = new Set(
    sid
      ? (
          await prisma.lessonProgress.findMany({
            where: { studentId: sid, lessonId: { in: ls.map((l) => l.id) } },
            select: { lessonId: true },
          })
        ).map((d) => d.lessonId)
      : [],
  );
  const flat = ls.map((l) => l.id);
  const next = flat.find((id) => !done.has(id)) ?? null;
  const body = {
    courseId,
    nextLessonId: next,
    modules: mods.map((m) => {
      const items = ls.filter((l) => l.moduleId === m.id);
      return {
        id: m.id,
        title: m.title,
        done: items.filter((i) => done.has(i.id)).length,
        total: items.length,
        lessons: items.map((l) => ({
          id: l.id,
          title: l.title,
          icon: ICON[l.contentType] ?? "doc",
          minutes: l.durationMins ?? null,
          done: done.has(l.id),
          offline: l.offlineAvailable,
          prev: flat[flat.indexOf(l.id) - 1] ?? null,
          next: flat[flat.indexOf(l.id) + 1] ?? null,
        })),
      };
    }),
  };
  return { etag: etagOf(body), body };
}
export async function neighbours(actor: Actor, lessonId: string) {
  const l = await prisma.lesson.findUnique({ where: { id: lessonId }, select: { moduleId: true } });
  const m =
    l &&
    (await prisma.courseModule.findUnique({
      where: { id: l.moduleId },
      select: { courseId: true },
    }));
  if (!m) return { prev: null, next: null };
  const t = await tree(actor, m.courseId);
  const flat = t.body.modules.flatMap((x) => x.lessons);
  const i = flat.findIndex((x) => x.id === lessonId);
  return { prev: flat[i - 1] ?? null, next: flat[i + 1] ?? null, position: i + 1, of: flat.length };
}
