// A46 AI016 — adaptive learning recommendations: from a learner's weakest practice topics, unfinished lessons and unsubmitted deadlines, a short ranked list of what to do next, each with the reason. Recommendations are stored once per item, can be accepted or dismissed, and a dismissed item is not offered again.
import * as K from "./a46-ai-kit.js";
import * as consent from "./student-ai-consent-settings-service.js";
import { adaptiveRecommendations } from "./a46-ai2-rules.js";

export async function refresh(actor: K.Actor, courseId: string, now = new Date()) {
  await K.mustOpenCourse(actor, courseId);
  const c = await consent.decide(actor.id, "study_planner");
  if (!c.allowed)
    return K.fail(403, c.message ?? "Personal recommendations need your consent first.");
  const student = await K.prisma.student.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });
  if (!student) return K.fail(403, "Recommendations are for enrolled students.");
  const [states, lessons, done, assessments, subs] = await Promise.all([
    K.prisma.a46AdaptiveState.findMany({ where: { userId: actor.id, courseId }, take: 100 }),
    K.prisma.lesson.findMany({
      where: { module: { courseId }, isPublished: true, approvalStatus: "approved" },
      select: {
        id: true,
        title: true,
        order: true,
        category: true,
        module: { select: { order: true } },
      },
      take: 500,
    }),
    K.prisma.lessonProgress.findMany({
      where: { studentId: student.id, lesson: { module: { courseId } } },
      select: { lessonId: true },
      take: 2000,
    }),
    K.prisma.assessment.findMany({
      where: { courseId, isDraft: false },
      select: { id: true, title: true, closesAt: true, scheduledAt: true },
      take: 100,
    }),
    K.prisma.submission.findMany({
      where: { studentUserId: actor.id, assessment: { courseId } },
      select: { assessmentId: true },
      take: 500,
    }),
  ]);
  const doneSet = new Set(done.map((d) => d.lessonId));
  const subSet = new Set(subs.map((s) => s.assessmentId));
  const recs = adaptiveRecommendations({
    weakTopics: states.map((s) => ({ topic: s.topic, rating: s.rating, attempts: s.attempts })),
    lessons: lessons
      .sort((a, b) => a.module.order - b.module.order || a.order - b.order)
      .map((l, i) => ({
        id: l.id,
        title: l.title,
        topic: l.category ?? undefined,
        done: doneSet.has(l.id),
        order: i,
      })),
    deadlines: assessments
      .filter((a) => a.closesAt ?? a.scheduledAt)
      .map((a) => ({
        id: a.id,
        title: a.title,
        dueAt: (a.closesAt ?? a.scheduledAt)!,
        submitted: subSet.has(a.id),
      })),
    now,
  });
  const dismissed = new Set(
    (
      await K.prisma.a46AiRecommendation.findMany({
        where: { userId: actor.id, courseId, status: "dismissed" },
        select: { itemType: true, itemRef: true },
      })
    ).map((d) => `${d.itemType}:${d.itemRef}`),
  );
  const fresh = recs.filter((r) => !dismissed.has(`${r.itemType}:${r.itemRef}`));
  for (const r of fresh)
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
      update: { score: r.score, reason: r.reason, title: r.title.slice(0, 160) },
    });
  return list(actor, courseId);
}
export async function list(actor: K.Actor, courseId: string) {
  await K.mustOpenCourse(actor, courseId);
  return K.prisma.a46AiRecommendation.findMany({
    where: { userId: actor.id, courseId, status: "open" },
    orderBy: { score: "desc" },
    take: 12,
  });
}
export async function respond(actor: K.Actor, id: string, action: "accepted" | "dismissed") {
  const r = await K.prisma.a46AiRecommendation.findUnique({ where: { id } });
  if (!r || r.userId !== actor.id) return K.fail(404, "Recommendation not found.");
  if (r.status !== "open") return K.fail(409, "You already answered this one.");
  return K.prisma.a46AiRecommendation.update({
    where: { id },
    data: { status: action, respondedAt: new Date() },
  });
}
export async function uptake(actor: K.Actor, courseId: string) {
  await K.mustTeachCourse(actor, courseId);
  const g = await K.prisma.a46AiRecommendation.groupBy({
    by: ["kind", "status"],
    where: { courseId },
    _count: { _all: true },
  });
  return g.map((x) => ({ kind: x.kind, status: x.status, count: x._count._all }));
}
