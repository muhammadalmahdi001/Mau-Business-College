// A43 CNT040 — content reuse across courses: copy a lesson into another course (licence checked) or link it so the copy can be refreshed when the source changes.
import { prisma } from "./prisma.js";
import { fnv, licenceCheck } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  lessonCtx,
  settingOf,
  upsertSetting,
  canTeachCourse,
  fail,
  type Actor,
} from "./a43-kit.js";
import { buildLessonCopy } from "./lesson-copy.js";
export async function reuse(
  actor: Actor,
  sourceLessonId: string,
  input: { targetModuleId: string; mode: "copy" | "link" },
) {
  const src = await mustTeachLesson(actor, sourceLessonId);
  const mod = await prisma.courseModule.findUnique({
    where: { id: input.targetModuleId },
    select: { id: true, courseId: true },
  });
  if (!mod) return fail(404, "Target module not found.");
  if (
    mod.courseId !== src.courseId &&
    actor.role === "TRAINER" &&
    !(await canTeachCourse(actor, mod.courseId))
  )
    fail(403, "You don't teach the target course.");
  const s = await settingOf(sourceLessonId);
  const lic = licenceCheck(s?.licence ?? "INSTITUTION-OWNED", {
    reuseInOtherCourse: mod.courseId !== src.courseId,
    modify: input.mode === "copy",
  });
  if (!lic.allowed) fail(409, `Licence does not allow this reuse: ${lic.issues.join(" ")}`);
  const full = await prisma.lesson.findUnique({ where: { id: sourceLessonId } });
  if (!full) return fail(404, "Lesson not found.");
  const plan = buildLessonCopy({
    title: full.title,
    contentType: full.contentType,
    contentUrl: full.contentUrl,
    contentBody: full.contentBody,
    blocks: full.blocks,
    mediaAssetId: full.mediaAssetId,
    durationMins: full.durationMins,
    outcomesCovered: full.outcomesCovered,
    tags: full.tags,
    category: full.category,
    offlineAvailable: full.offlineAvailable,
  });
  if (!plan.ok) return fail(plan.status, plan.message);
  const order = (await prisma.lesson.count({ where: { moduleId: mod.id } })) + 1;
  const created = await prisma.lesson.create({
    data: {
      ...plan.data,
      blocks: (plan.data.blocks ?? undefined) as never,
      moduleId: mod.id,
      order,
      isPublished: false,
      title: input.mode === "link" ? full.title : plan.data.title,
    },
  });
  await prisma.a43ContentReuse.create({
    data: {
      sourceLessonId,
      targetCourseId: mod.courseId,
      targetLessonId: created.id,
      mode: input.mode,
      sourceVersionHash: fnv(full.contentBody ?? ""),
      createdById: actor.id,
    },
  });
  if (s)
    await upsertSetting(created.id, actor.id, {
      licence: s.licence,
      licenceUrl: s.licenceUrl,
      attributionText: s.attributionText,
      sourceUrl: s.sourceUrl,
      ownerUserId: s.ownerUserId,
    });
  return { lessonId: created.id, mode: input.mode, sourceLessonId };
}
export async function stale(actor: Actor, lessonId: string) {
  await mustTeachLesson(actor, lessonId);
  const rows = await prisma.a43ContentReuse.findMany({
    where: { targetLessonId: lessonId, mode: "link" },
  });
  const out = [];
  for (const r of rows) {
    const src = await prisma.lesson.findUnique({
      where: { id: r.sourceLessonId },
      select: { contentBody: true, title: true },
    });
    out.push({
      sourceLessonId: r.sourceLessonId,
      title: src?.title,
      changed: fnv(src?.contentBody ?? "") !== r.sourceVersionHash,
    });
  }
  return out;
}
export async function refresh(actor: Actor, lessonId: string) {
  await mustTeachLesson(actor, lessonId);
  const r = await prisma.a43ContentReuse.findFirst({
    where: { targetLessonId: lessonId, mode: "link" },
  });
  if (!r) return fail(404, "This lesson is not a linked reuse.");
  const src = await prisma.lesson.findUnique({ where: { id: r.sourceLessonId } });
  if (!src) return fail(404, "The source lesson is gone.");
  await prisma.lesson.update({
    where: { id: lessonId },
    data: { contentBody: src.contentBody, blocks: (src.blocks ?? undefined) as never },
  });
  await prisma.a43ContentReuse.update({
    where: { id: r.id },
    data: { sourceVersionHash: fnv(src.contentBody ?? ""), syncedAt: new Date() },
  });
  return { refreshed: true };
}
export async function usage(actor: Actor, lessonId: string) {
  await mustTeachLesson(actor, lessonId);
  const rows = await prisma.a43ContentReuse.findMany({ where: { sourceLessonId: lessonId } });
  const ctxs = [];
  for (const r of rows)
    ctxs.push({
      ...r,
      target: await lessonCtx(r.targetLessonId)
        .then((c) => c.courseTitle)
        .catch(() => null),
    });
  return ctxs;
}
