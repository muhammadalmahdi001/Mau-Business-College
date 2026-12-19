// A46 AI038 — AI-assisted content tagging: suggests tags for lessons and questions from the course's own tag vocabulary first and then from frequent terms, with a confidence; nothing is tagged until a trainer accepts the suggestion, and rejected tags are not suggested again.
import * as K from "./a46-ai-kit.js";
import { suggestTags, normaliseTag } from "./a46-ai2-rules.js";

export async function suggest(
  actor: K.Actor,
  courseId: string,
  i: { lessonId?: string; questionId?: string },
) {
  await K.mustTeachCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  let text = "",
    type = "",
    ref = "";
  if (i.lessonId) {
    const l = await K.prisma.lesson.findFirst({
      where: { id: i.lessonId, module: { courseId } },
      select: { title: true, contentBody: true },
    });
    if (!l) return K.fail(404, "Lesson not found.");
    text = `${l.title}\n${l.contentBody ?? ""}`;
    type = "lesson";
    ref = i.lessonId;
  } else if (i.questionId) {
    const q = await K.prisma.question.findUnique({
      where: { id: i.questionId },
      select: { prompt: true, explanation: true, unitId: true },
    });
    if (!q || q.unitId !== unitId) return K.fail(404, "Question not found.");
    text = `${q.prompt}\n${q.explanation ?? ""}`;
    type = "question";
    ref = i.questionId;
  } else return K.fail(400, "Choose a lesson or a question.");
  const [qTags, accepted, rejected] = await Promise.all([
    K.prisma.question.findMany({
      where: { unitId },
      select: { tags: true, topic: true },
      take: 2000,
    }),
    K.prisma.a46ContentTag.findMany({
      where: { courseId, status: "accepted" },
      select: { tag: true },
      take: 1000,
    }),
    K.prisma.a46ContentTag.findMany({
      where: { targetType: type, targetRef: ref, status: "rejected" },
      select: { tag: true },
    }),
  ]);
  const vocab = [
    ...new Set(
      [...qTags.flatMap((q) => [...q.tags, q.topic ?? ""]), ...accepted.map((a) => a.tag)]
        .map((t) => normaliseTag(t) ?? "")
        .filter(Boolean),
    ),
  ].map((t) => t.replace(/-/g, " "));
  const no = new Set(rejected.map((r) => r.tag));
  const out = suggestTags(text, vocab, 8)
    .map((s) => ({ ...s, tag: normaliseTag(s.tag) ?? s.tag }))
    .filter((s) => !no.has(s.tag));
  for (const s of out)
    await K.prisma.a46ContentTag.upsert({
      where: { targetType_targetRef_tag: { targetType: type, targetRef: ref, tag: s.tag } },
      create: {
        courseId,
        targetType: type,
        targetRef: ref,
        tag: s.tag,
        source: s.source === "vocabulary" ? "rules" : "keyword",
        confidence: s.confidence,
      },
      update: { confidence: s.confidence },
    });
  return { targetType: type, targetRef: ref, suggestions: out };
}
export async function decide(actor: K.Actor, tagId: string, decision: "accepted" | "rejected") {
  const t = await K.prisma.a46ContentTag.findUnique({ where: { id: tagId } });
  if (!t) return K.fail(404, "Tag not found.");
  await K.mustTeachCourse(actor, t.courseId);
  const row = await K.prisma.a46ContentTag.update({
    where: { id: tagId },
    data: { status: decision, decidedById: actor.id },
  });
  if (decision === "accepted" && t.targetType === "question") {
    const q = await K.prisma.question.findUnique({
      where: { id: t.targetRef },
      select: { tags: true },
    });
    if (q && !q.tags.includes(t.tag) && q.tags.length < 12)
      await K.prisma.question.update({
        where: { id: t.targetRef },
        data: { tags: [...q.tags, t.tag] },
      });
  }
  return row;
}
export async function forCourse(actor: K.Actor, courseId: string, status = "suggested") {
  await K.mustTeachCourse(actor, courseId);
  return K.prisma.a46ContentTag.findMany({
    where: { courseId, status },
    orderBy: { confidence: "desc" },
    take: 200,
  });
}
