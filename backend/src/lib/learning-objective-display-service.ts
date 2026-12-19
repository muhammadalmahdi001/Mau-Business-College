// A43 CNT059 — learning-objective display: each lesson states what the learner will be able to do; objectives are checked for measurable verbs and mapped to the unit's learning outcomes, and shown on the lesson page.
import { prisma } from "./prisma.js";
import { objectivesCoverage } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  lessonCtx,
  upsertSetting,
  settingOf,
  parseJsonArray,
  fail,
  type Actor,
} from "./a43-kit.js";
export async function set(actor: Actor, lessonId: string, objectives: string[], covers?: string[]) {
  await mustTeachLesson(actor, lessonId);
  const clean = objectives.map((o) => o.trim()).filter(Boolean);
  if (clean.length > 10) fail(400, "At most 10 objectives per lesson.");
  await upsertSetting(lessonId, actor.id, { objectives: clean });
  if (covers)
    await prisma.lesson.update({ where: { id: lessonId }, data: { outcomesCovered: covers } });
  return coverage(actor, lessonId);
}
export async function coverage(actor: Actor, lessonId: string) {
  const l = await mustTeachLesson(actor, lessonId);
  const u = await prisma.unit.findUnique({
    where: { id: l.unitId },
    select: { learningOutcomes: true },
  });
  const s = await settingOf(lessonId);
  return {
    lessonId,
    ...objectivesCoverage(
      u?.learningOutcomes ?? [],
      parseJsonArray<string>(s?.objectives),
      l.outcomesCovered,
    ),
  };
}
export async function show(actor: Actor, lessonId: string) {
  const l = await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  return {
    lessonId,
    heading: "By the end of this lesson you will be able to:",
    objectives: parseJsonArray<string>(s?.objectives),
    outcomesCovered: l.outcomesCovered,
  };
}
export async function courseGaps(actor: Actor, courseId: string) {
  const mods = await prisma.courseModule.findMany({ where: { courseId }, select: { id: true } });
  const ls = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) } },
    select: { id: true, title: true },
    take: 1000,
  });
  const ss = await prisma.a43LessonSetting.findMany({
    where: { lessonId: { in: ls.map((l) => l.id) } },
    select: { lessonId: true, objectives: true },
  });
  void actor;
  return ls
    .filter((l) => !parseJsonArray(ss.find((s) => s.lessonId === l.id)?.objectives).length)
    .map((l) => ({ lessonId: l.id, title: l.title }));
}
void lessonCtx;
