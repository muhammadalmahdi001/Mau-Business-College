// A46 AI019 — question-difficulty adaptation: each practice answer moves the learner's rating for that topic (Elo, with a smaller step as attempts grow), and the next practice question is the unseen, approved, servable one whose chance of being answered correctly is closest to 70%. Streaks of right or wrong answers raise or lower the level, and exam questions are never used here.
import * as K from "./a46-ai-kit.js";
import * as exposure from "./question-exposure-controls-service.js";
import {
  START_RATING,
  DIFFICULTY_RATING,
  updateRating,
  pickNext,
  levelOfRating,
  streakAdvice,
  expectedCorrect,
} from "./a46-ai2-rules.js";

export async function answer(
  actor: K.Actor,
  courseId: string,
  i: { questionId: string; correct: boolean },
) {
  await K.mustOpenCourse(actor, courseId);
  const q = await K.prisma.question.findUnique({
    where: { id: i.questionId },
    select: { difficulty: true, topic: true, unitId: true },
  });
  if (!q || q.unitId !== (await K.kb(courseId)))
    return K.fail(404, "Question not found in this course.");
  const topic = (q.topic ?? "general").toLowerCase().slice(0, 60);
  const cur = await K.prisma.a46AdaptiveState.findUnique({
    where: { userId_courseId_topic: { userId: actor.id, courseId, topic } },
  });
  const u = updateRating(
    cur?.rating ?? START_RATING,
    cur?.attempts ?? 0,
    DIFFICULTY_RATING[q.difficulty] ?? 1000,
    i.correct,
  );
  const streak = i.correct
    ? Math.max(1, (cur?.streak ?? 0) + 1)
    : Math.min(-1, (cur?.streak ?? 0) - 1);
  const row = await K.prisma.a46AdaptiveState.upsert({
    where: { userId_courseId_topic: { userId: actor.id, courseId, topic } },
    create: { userId: actor.id, courseId, topic, rating: u.rating, attempts: 1, streak },
    update: { rating: u.rating, attempts: { increment: 1 }, streak, updatedAt: new Date() },
  });
  return {
    topic,
    rating: row.rating,
    change: u.delta,
    level: levelOfRating(row.rating),
    attempts: row.attempts,
    advice: streakAdvice(streak),
  };
}
export async function next(
  actor: K.Actor,
  courseId: string,
  opts: { topic?: string; exclude?: string[] } = {},
) {
  await K.mustOpenCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  const topic = opts.topic?.toLowerCase().trim();
  const exam = new Set(
    (
      await K.prisma.assessmentQuestion
        .findMany({
          where: {
            assessment: { courseId, isDraft: false, builderType: "EXAMINATION" },
            question: { unitId },
          },
          select: { questionId: true },
          take: 5000,
        })
        .catch(() => [])
    ).map((x) => x.questionId),
  );
  const bank = (
    await K.prisma.question.findMany({
      where: {
        unitId,
        approvedById: { not: null },
        archivedAt: null,
        type: "mcq",
        ...(topic ? { topic: { equals: topic, mode: "insensitive" as const } } : {}),
      },
      select: { id: true, difficulty: true, topic: true },
      take: 2000,
    })
  ).filter((q) => !exam.has(q.id) && !(opts.exclude ?? []).includes(q.id));
  const ok = new Set(await exposure.servable(bank.map((b) => b.id)));
  const pool = bank.filter((b) => ok.has(b.id));
  if (!pool.length)
    return { question: null, message: "No practice questions are available for this topic yet." };
  const st = topic
    ? await K.prisma.a46AdaptiveState.findUnique({
        where: { userId_courseId_topic: { userId: actor.id, courseId, topic } },
      })
    : null;
  const rating = st?.rating ?? START_RATING;
  const pick = pickNext(
    rating,
    pool.map((p) => ({ ...p, topic: p.topic ?? "" })),
  )!;
  const full = await K.prisma.question.findUnique({
    where: { id: pick.question.id },
    select: { id: true, prompt: true, options: true, marks: true, difficulty: true, topic: true },
  });
  await exposure.record([pick.question.id], actor.id, null);
  return {
    question: full,
    chanceCorrect: pick.pCorrect,
    yourLevel: levelOfRating(rating),
    why: `Chosen so you have about a ${Math.round(pick.pCorrect * 100)}% chance, which is hard enough to learn from.`,
  };
}
export async function profile(actor: K.Actor, courseId: string) {
  await K.mustOpenCourse(actor, courseId);
  const rows = await K.prisma.a46AdaptiveState.findMany({
    where: { userId: actor.id, courseId },
    orderBy: { rating: "asc" },
    take: 100,
  });
  return rows.map((r) => ({
    topic: r.topic,
    rating: r.rating,
    level: levelOfRating(r.rating),
    attempts: r.attempts,
    chanceOnMedium: Math.round(expectedCorrect(r.rating, DIFFICULTY_RATING.medium) * 100),
  }));
}
/** For trainers: the topics the class finds hardest. */
export async function classView(actor: K.Actor, courseId: string) {
  await K.mustTeachCourse(actor, courseId);
  const g = await K.prisma.a46AdaptiveState.groupBy({
    by: ["topic"],
    where: { courseId, attempts: { gte: 2 } },
    _avg: { rating: true },
    _count: { _all: true },
  });
  return g
    .map((x) => ({
      topic: x.topic,
      learners: x._count._all,
      averageRating: Math.round((x._avg.rating ?? START_RATING) * 10) / 10,
    }))
    .sort((a, b) => a.averageRating - b.averageRating);
}
