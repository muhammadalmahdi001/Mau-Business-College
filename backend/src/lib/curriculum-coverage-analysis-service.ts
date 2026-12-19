// A46 AI036 — AI-assisted curriculum coverage analysis: maps every published lesson and every approved question of a course to the unit's learning outcomes by term matching and reports, outcome by outcome, whether it is taught, assessed, both or neither, which questions test below the outcome's level, and which content matches no outcome. Each run is saved so coverage can be compared over time.
import * as K from "./a46-ai-kit.js";
import { coverageAnalysis, type CoverItem } from "./a46-ai2-rules.js";
import { bloomOf } from "./a46-ai-rules.js";

export async function analyse(actor: K.Actor, courseId: string) {
  await K.mustTeachCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  const [outcomes, lessons, questions] = await Promise.all([
    K.prisma.learningOutcome.findMany({
      where: { unitId },
      select: { id: true, code: true, description: true, level: true },
      take: 200,
    }),
    K.prisma.lesson.findMany({
      where: { module: { courseId }, isPublished: true },
      select: { id: true, title: true, contentBody: true },
      take: 500,
    }),
    K.prisma.question.findMany({
      where: { unitId, archivedAt: null, approvedById: { not: null } },
      select: { id: true, prompt: true, explanation: true, topic: true },
      take: 2000,
    }),
  ]);
  if (!outcomes.length)
    return K.fail(422, "This unit has no learning outcomes, so there is nothing to cover.");
  const classes = new Map(
    (
      await K.prisma.a46QuestionClass.findMany({
        where: { questionId: { in: questions.map((q) => q.id) }, status: "accepted" },
        select: { questionId: true, bloom: true },
      })
    ).map((c) => [c.questionId, c.bloom]),
  );
  const items: CoverItem[] = [
    ...lessons.map((l) => ({
      id: l.id,
      type: "lesson" as const,
      title: l.title,
      text: `${l.title} ${l.contentBody ?? ""}`,
    })),
    ...questions.map((q) => ({
      id: q.id,
      type: "question" as const,
      title: q.prompt.slice(0, 80),
      text: `${q.prompt} ${q.explanation ?? ""} ${q.topic ?? ""}`,
      bloom: classes.get(q.id) ?? bloomOf(q.prompt),
    })),
  ];
  const result = coverageAnalysis(outcomes, items);
  const prev = await K.prisma.a46CoverageRun.findFirst({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    select: { coveragePct: true, createdAt: true },
  });
  const row = await K.prisma.a46CoverageRun.create({
    data: { courseId, result: K.j(result), coveragePct: result.coveragePct, createdById: actor.id },
  });
  return {
    runId: row.id,
    ...result,
    previous: prev
      ? {
          coveragePct: prev.coveragePct,
          at: prev.createdAt,
          change: Math.round((result.coveragePct - prev.coveragePct) * 10) / 10,
        }
      : null,
    lessonsChecked: lessons.length,
    questionsChecked: questions.length,
  };
}
export async function history(actor: K.Actor, courseId: string) {
  await K.mustTeachCourse(actor, courseId);
  return K.prisma.a46CoverageRun.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    select: { id: true, coveragePct: true, createdAt: true },
    take: 30,
  });
}
