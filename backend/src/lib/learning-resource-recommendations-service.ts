// A46 AI018 — learning-resource recommendations: for the topics a learner is weak in (or topics they name), finds other lessons, approved knowledge entries and approved AI study material in the course that match, skips what they have finished or already been offered, keeps a mix of kinds, and says why each one was chosen.
import * as K from "./a46-ai-kit.js";
import { recommendResources, type Resource } from "./a46-ai2-rules.js";

export async function recommend(
  actor: K.Actor,
  courseId: string,
  i: { topics?: string[]; lang?: string; max?: number } = {},
) {
  await K.mustOpenCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  const student = await K.prisma.student.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });
  let topics = (i.topics ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 5);
  if (!topics.length)
    topics = (
      await K.prisma.a46AdaptiveState.findMany({
        where: { userId: actor.id, courseId, attempts: { gte: 2 } },
        orderBy: { rating: "asc" },
        take: 3,
      })
    ).map((s) => s.topic);
  if (!topics.length)
    return {
      topics: [],
      items: [],
      message:
        "Answer some practice questions first so we can see which topics need work, or name a topic.",
    };
  const [lessons, entries, content, done] = await Promise.all([
    K.prisma.lesson.findMany({
      where: { module: { courseId }, isPublished: true, approvalStatus: "approved" },
      select: { id: true, title: true, contentBody: true, category: true },
      take: 500,
    }),
    K.prisma.knowledgeBaseEntry.findMany({
      where: { unitId, isApproved: true },
      select: { id: true, title: true, summary: true },
      take: 300,
    }),
    K.prisma.a46AiContent.findMany({
      where: {
        courseId,
        status: "published",
        kind: { in: ["revision_summary", "notes", "worked_example", "comparison"] },
      },
      select: { id: true, kind: true, title: true, lang: true, payload: true },
      take: 200,
    }),
    student
      ? K.prisma.lessonProgress.findMany({
          where: { studentId: student.id, lesson: { module: { courseId } } },
          select: { lessonId: true },
          take: 2000,
        })
      : Promise.resolve([]),
  ]);
  const resources: Resource[] = [
    ...lessons.map((l) => ({
      id: l.id,
      type: "lesson",
      title: l.title,
      text: l.contentBody ?? "",
      tags: l.category ? [l.category] : [],
    })),
    ...entries.map((e) => ({ id: e.id, type: "knowledge", title: e.title, text: e.summary })),
    ...content.map((c) => ({
      id: c.id,
      type: c.kind,
      title: c.title,
      text: JSON.stringify(c.payload).slice(0, 4000),
      lang: c.lang,
    })),
  ];
  const prior = await K.prisma.a46AiRecommendation.findMany({
    where: { userId: actor.id, courseId, kind: "resource", status: { in: ["dismissed"] } },
    select: { itemType: true, itemRef: true },
  });
  const seen = new Set([
    ...done.map((d) => `lesson:${d.lessonId}`),
    ...prior.map((p) => `${p.itemType}:${p.itemRef}`),
  ]);
  const recs = recommendResources(topics, resources, seen, {
    max: K.bounded(i.max, 6, 1, 12),
    lang: i.lang,
  });
  for (const r of recs)
    await K.prisma.a46AiRecommendation.upsert({
      where: {
        userId_courseId_kind_itemType_itemRef: {
          userId: actor.id,
          courseId,
          kind: r.kind,
          itemType: r.itemType,
          itemRef: r.itemRef,
        },
      },
      create: {
        userId: actor.id,
        courseId,
        kind: r.kind,
        itemType: r.itemType,
        itemRef: r.itemRef,
        title: r.title.slice(0, 160),
        score: r.score,
        reason: r.reason,
      },
      update: { score: r.score, reason: r.reason },
    });
  return {
    topics,
    items: recs,
    message: recs.length ? null : "Nothing new matches those topics in this course.",
  };
}
export async function respond(actor: K.Actor, id: string, action: "accepted" | "dismissed") {
  const r = await K.prisma.a46AiRecommendation.findUnique({ where: { id } });
  if (!r || r.userId !== actor.id || r.kind !== "resource")
    return K.fail(404, "Recommendation not found.");
  return K.prisma.a46AiRecommendation.update({
    where: { id },
    data: { status: action, respondedAt: new Date() },
  });
}
