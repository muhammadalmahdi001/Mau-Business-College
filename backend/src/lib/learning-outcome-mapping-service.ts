// A46 AI027 — AI-assisted learning-outcome mapping: suggests which of a unit's learning outcomes a lesson or question supports. The suggestion is computed by term matching (works without AI); when AI is asked as well, its answer is limited to real outcome ids and merged. A trainer accepts a suggestion to set a question's outcome; suggestions are queued with the reasons.
import * as K from "./a46-ai-kit.js";
import {
  mapToOutcomes,
  mappingPrompt,
  parseMapping,
  type Mapping,
  type Outcome,
} from "./a46-ai-rules.js";

const outcomesOf = async (courseId: string): Promise<Outcome[]> =>
  (
    await K.prisma.learningOutcome.findMany({
      where: { unitId: await K.kb(courseId) },
      select: { id: true, code: true, description: true, level: true },
      take: 200,
    })
  ).map((o) => ({ ...o }));
export async function suggest(
  actor: K.Actor,
  courseId: string,
  i: { lessonId?: string; questionId?: string; text?: string; useAi?: boolean },
  ask?: K.Ask,
) {
  await K.mustTeachCourse(actor, courseId);
  const outcomes = await outcomesOf(courseId);
  if (!outcomes.length) return K.fail(422, "This unit has no learning outcomes yet.");
  let text = (i.text ?? "").trim();
  let ref = "text:";
  if (i.lessonId) {
    const l = await K.prisma.lesson.findFirst({
      where: { id: i.lessonId, module: { courseId } },
      select: { title: true, contentBody: true },
    });
    if (!l) return K.fail(404, "Lesson not found.");
    text = `${l.title}\n${l.contentBody ?? ""}`;
    ref = `lesson:${i.lessonId}`;
  }
  if (i.questionId) {
    const q = await K.prisma.question.findUnique({
      where: { id: i.questionId },
      select: { prompt: true, explanation: true, unitId: true },
    });
    if (!q || q.unitId !== (await K.kb(courseId))) return K.fail(404, "Question not found.");
    text = `${q.prompt}\n${q.explanation ?? ""}`;
    ref = `question:${i.questionId}`;
  }
  if (text.length < 15) return K.fail(400, "Give a lesson, a question or some text to map.");
  let result: Mapping[] = mapToOutcomes(text, outcomes);
  const notes: string[] = [];
  if (i.useAi) {
    try {
      const p = mappingPrompt(text, outcomes);
      const out = await K.callModel({
        actor,
        code: "AI027",
        feature: "trainer-assist",
        courseId,
        system: p.system,
        prompt: p.prompt,
        maxTokens: 700,
        contentType: "outcome_mapping",
        ask,
      });
      const r = parseMapping(out.text, outcomes);
      if (r.ok) {
        const have = new Set(result.map((m) => m.outcomeId));
        for (const m of r.value)
          if (!have.has(m.outcomeId)) result.push({ ...m, score: 0.5, reason: `AI: ${m.reason}` });
        notes.push(...r.warnings);
      } else notes.push(`The AI answer was ignored: ${r.problems[0]}`);
    } catch (e) {
      notes.push(`AI was not available (${(e as Error).message}); showing term-matching results.`);
    }
  }
  return { ref, suggestions: result.sort((a, b) => b.score - a.score).slice(0, 4), notes };
}
/** A trainer accepts one outcome for a question; the link is what blueprints and coverage reports read. */
export async function accept(
  actor: K.Actor,
  courseId: string,
  questionId: string,
  outcomeId: string,
) {
  await K.mustTeachCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  const [q, o] = await Promise.all([
    K.prisma.question.findUnique({ where: { id: questionId }, select: { unitId: true } }),
    K.prisma.learningOutcome.findUnique({
      where: { id: outcomeId },
      select: { unitId: true, code: true },
    }),
  ]);
  if (!q || q.unitId !== unitId) return K.fail(404, "Question not found.");
  if (!o || o.unitId !== unitId) return K.fail(404, "Outcome not found in this unit.");
  await K.prisma.question.update({
    where: { id: questionId },
    data: { learningOutcomeId: outcomeId },
  });
  await K.audit(actor.id, "ai.outcome.accept", "Question", questionId, { outcomeId });
  return { questionId, outcomeId, code: o.code };
}
export async function unmapped(actor: K.Actor, courseId: string) {
  await K.mustTeachCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  const rows = await K.prisma.question.findMany({
    where: { unitId, learningOutcomeId: null, archivedAt: null },
    select: { id: true, prompt: true, topic: true },
    take: 200,
  });
  return {
    count: rows.length,
    questions: rows.map((r) => ({ id: r.id, prompt: r.prompt.slice(0, 140), topic: r.topic })),
  };
}
