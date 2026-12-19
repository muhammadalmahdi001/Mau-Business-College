// A38 LMS007 — course → module → lesson → topic hierarchy. One call returns the whole tree with the programme and unit above it and the topics (content blocks) below; checks list gaps
// (empty modules, lessons without topics, duplicate positions); reorder moves a module or lesson and re-numbers its siblings so positions stay unique.
import { prisma } from "./prisma.js";
import { audit, fail, teachingCourse } from "./a35-kit.js";
import { hierarchyProblems } from "./a38-lms-rules.js";
const blocksOf = (b: unknown) => (Array.isArray(b) ? b.length : 0);
export async function tree(actor: { id: string; role: string }, courseId: string) {
  await teachingCourse(actor, courseId);
  const c = await prisma.course.findUnique({
    where: { id: courseId },
    include: {
      unit: { select: { id: true, code: true, title: true, programmeId: true } },
      modules: {
        orderBy: { order: "asc" },
        include: {
          lessons: {
            orderBy: { order: "asc" },
            select: {
              id: true,
              title: true,
              order: true,
              contentType: true,
              blocks: true,
              isPublished: true,
              durationMins: true,
            },
          },
        },
      },
    },
  });
  if (!c) return fail(404, "Course not found.");
  const modules = c.modules.map((m) => ({
    id: m.id,
    title: m.title,
    order: m.order,
    lessons: m.lessons.map((l) => ({
      id: l.id,
      title: l.title,
      order: l.order,
      type: l.contentType,
      published: l.isPublished,
      minutes: l.durationMins ?? 0,
      topics: blocksOf(l.blocks),
    })),
  }));
  return {
    course: { id: c.id, title: c.title },
    unit: c.unit,
    level: ["programme", "unit", "course", "module", "lesson", "topic"],
    modules,
    totals: {
      modules: modules.length,
      lessons: modules.reduce((a, m) => a + m.lessons.length, 0),
      topics: modules.reduce((a, m) => a + m.lessons.reduce((b, l) => b + l.topics, 0), 0),
    },
  };
}
export async function check(actor: { id: string; role: string }, courseId: string) {
  const t = await tree(actor, courseId);
  return {
    courseId,
    problems: hierarchyProblems(
      t.modules.map((m) => ({
        id: m.id,
        title: m.title,
        order: m.order,
        lessons: m.lessons.map((l) => ({
          id: l.id,
          title: l.title,
          order: l.order,
          blocks: l.topics,
        })),
      })),
    ),
  };
}
export async function moveModule(
  actor: { id: string; role: string },
  moduleId: string,
  toPosition: number,
) {
  const m = await prisma.courseModule.findUnique({
    where: { id: moduleId },
    select: { id: true, courseId: true },
  });
  if (!m) return fail(404, "Module not found.");
  await teachingCourse(actor, m.courseId);
  const sibs = await prisma.courseModule.findMany({
    where: { courseId: m.courseId },
    orderBy: { order: "asc" },
    select: { id: true },
  });
  const ids = sibs.map((s) => s.id).filter((i) => i !== moduleId);
  ids.splice(Math.max(0, Math.min(ids.length, toPosition - 1)), 0, moduleId);
  await prisma.$transaction(
    ids.map((id, i) => prisma.courseModule.update({ where: { id }, data: { order: i + 1 } })),
  );
  await audit(actor.id, "MODULE_REORDERED", "CourseModule", moduleId, { toPosition });
  return { moduleId, order: ids.indexOf(moduleId) + 1 };
}
export async function moveLesson(
  actor: { id: string; role: string },
  lessonId: string,
  toPosition: number,
) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { id: true, moduleId: true, module: { select: { courseId: true } } },
  });
  if (!l) return fail(404, "Lesson not found.");
  await teachingCourse(actor, l.module.courseId);
  const sibs = await prisma.lesson.findMany({
    where: { moduleId: l.moduleId },
    orderBy: { order: "asc" },
    select: { id: true },
  });
  const ids = sibs.map((s) => s.id).filter((i) => i !== lessonId);
  ids.splice(Math.max(0, Math.min(ids.length, toPosition - 1)), 0, lessonId);
  await prisma.$transaction(
    ids.map((id, i) => prisma.lesson.update({ where: { id }, data: { order: i + 1 } })),
  );
  await audit(actor.id, "LESSON_REORDERED", "Lesson", lessonId, { toPosition });
  return { lessonId, order: ids.indexOf(lessonId) + 1 };
}
