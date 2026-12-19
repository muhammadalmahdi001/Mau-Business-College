// A43 CNT038 — content visibility rules: all enrolled learners, named groups (programme or intake), or staff only; the same check is what lesson delivery should call.
import { prisma } from "./prisma.js";
import { lessonAvailability } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  upsertSetting,
  settingOf,
  groupsOf,
  parseJsonArray,
  fail,
  type Actor,
} from "./a43-kit.js";
export async function set(
  actor: Actor,
  lessonId: string,
  v: { visibility: "all" | "groups" | "staff"; groups?: string[] },
) {
  await mustTeachLesson(actor, lessonId);
  if (v.visibility === "groups" && !v.groups?.length)
    fail(400, "Name at least one group (programme id or intake).");
  await upsertSetting(lessonId, actor.id, {
    visibility: v.visibility,
    visibleGroups: v.visibility === "groups" ? v.groups : [],
  });
  return { lessonId, visibility: v.visibility, groups: v.groups ?? [] };
}
export async function canSee(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  const r = lessonAvailability(
    {
      visibility: s?.visibility ?? "all",
      visibleGroups: parseJsonArray<string>(s?.visibleGroups),
      releaseAt: null,
      releaseAfterDays: null,
      expiresAt: null,
      expiryAction: "hide",
      archived: false,
      prerequisites: [],
    },
    {
      role: actor.role,
      groups: await groupsOf(actor.id),
      completedLessonIds: [],
      releaseAnchorCompletedAt: null,
      enrolledAt: null,
    },
  );
  return { lessonId, visible: r.available, reasons: r.reasons, visibility: s?.visibility ?? "all" };
}
export async function restrictedInCourse(actor: Actor, courseId: string) {
  const mods = await prisma.courseModule.findMany({ where: { courseId }, select: { id: true } });
  const ls = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) } },
    select: { id: true, title: true },
    take: 3000,
  });
  const rows = await prisma.a43LessonSetting.findMany({
    where: { lessonId: { in: ls.map((l) => l.id) }, visibility: { not: "all" } },
  });
  void actor;
  return rows.map((r) => ({
    lessonId: r.lessonId,
    title: ls.find((l) => l.id === r.lessonId)?.title,
    visibility: r.visibility,
    groups: parseJsonArray(r.visibleGroups),
  }));
}
