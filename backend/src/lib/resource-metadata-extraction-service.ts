// A46 AI037 — AI-assisted resource metadata extraction: reads a lesson or pasted resource and proposes a title, keywords, language, reading grade, length, headings, DOI or ISBN, year and kind. The extraction is rule-based and repeatable; a trainer or librarian confirms or edits it before it is treated as the resource's metadata.
import * as K from "./a46-ai-kit.js";
import { extractMetadata, type ResourceMetaOut } from "./a46-ai2-rules.js";

export async function extract(
  actor: K.Actor,
  courseId: string,
  i: { lessonId?: string; text?: string; title?: string },
) {
  await K.mustTeachCourse(actor, courseId);
  let text = (i.text ?? "").trim(),
    title = i.title;
  let ref = "text:";
  if (i.lessonId) {
    const l = await K.prisma.lesson.findFirst({
      where: { id: i.lessonId, module: { courseId } },
      select: { title: true, contentBody: true },
    });
    if (!l) return K.fail(404, "Lesson not found.");
    text = l.contentBody ?? "";
    title = title ?? l.title;
    ref = i.lessonId;
  }
  if (text.length < 40) return K.fail(400, "There is not enough text to read.");
  const meta = extractMetadata(text.slice(0, 200_000), title);
  if (i.lessonId)
    await K.prisma.a46ResourceMeta.upsert({
      where: { targetType_targetRef: { targetType: "lesson", targetRef: ref } },
      create: { targetType: "lesson", targetRef: ref, courseId, meta: K.j(meta) },
      update: { meta: K.j(meta), status: "suggested", decidedById: null },
    });
  return { targetRef: ref, status: "suggested", meta };
}
export async function confirm(
  actor: K.Actor,
  courseId: string,
  lessonId: string,
  edits: Partial<ResourceMetaOut> = {},
) {
  await K.mustTeachCourse(actor, courseId);
  const cur = await K.prisma.a46ResourceMeta.findUnique({
    where: { targetType_targetRef: { targetType: "lesson", targetRef: lessonId } },
  });
  if (!cur || cur.courseId !== courseId) return K.fail(404, "Extract the metadata first.");
  const meta = {
    ...(cur.meta as object),
    ...(edits.title ? { title: edits.title.slice(0, 160) } : {}),
    ...(edits.keywords ? { keywords: edits.keywords.slice(0, 15) } : {}),
    ...(edits.language ? { language: edits.language } : {}),
    ...(edits.kind ? { kind: edits.kind } : {}),
  };
  const row = await K.prisma.a46ResourceMeta.update({
    where: { id: cur.id },
    data: { meta: K.j(meta), status: "confirmed", decidedById: actor.id },
  });
  await K.audit(actor.id, "ai.meta.confirm", "A46ResourceMeta", row.id, {});
  return row;
}
export async function forCourse(actor: K.Actor, courseId: string, status = "confirmed") {
  await K.mustOpenCourse(actor, courseId);
  return K.prisma.a46ResourceMeta.findMany({
    where: { courseId, status },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
