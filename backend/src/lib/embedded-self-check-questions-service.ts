// A43 CNT055 — embedded self-check questions: single, multiple, true/false and short-answer questions inside a lesson; instant feedback with a hint and explanation, answer key kept server-side.
import { prisma } from "./prisma.js";
import { gradeSelfCheck, selfCheckProblems, type SelfCheck } from "./a43-cnt-rules.js";
import { mustTeachLesson, mustSeeLesson, studentIdOf, fail, type Actor } from "./a43-kit.js";
export async function create(
  actor: Actor,
  lessonId: string,
  q: {
    kind: "single" | "multi" | "truefalse" | "short";
    prompt: string;
    options?: string[];
    answer: unknown;
    explanation?: string;
    hint?: string;
    blockRef?: string;
  },
) {
  await mustTeachLesson(actor, lessonId);
  const p = selfCheckProblems({
    kind: q.kind,
    prompt: q.prompt,
    options: q.options ?? [],
    answer: q.answer,
  });
  if (p.length) fail(400, p.join(" "));
  const position = await prisma.a43SelfCheck.count({ where: { lessonId } });
  return prisma.a43SelfCheck.create({
    data: {
      lessonId,
      kind: q.kind,
      prompt: q.prompt,
      options: q.options ?? [],
      answer: q.answer as never,
      explanation: q.explanation ?? null,
      hint: q.hint ?? null,
      blockRef: q.blockRef ?? null,
      position,
      createdById: actor.id,
    },
  });
}
export async function forLearner(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const rows = await prisma.a43SelfCheck.findMany({
    where: { lessonId },
    orderBy: { position: "asc" },
  });
  const mine = await prisma.a43SelfCheckAttempt.findMany({
    where: { checkId: { in: rows.map((r) => r.id) }, userId: actor.id },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    prompt: r.prompt,
    options: r.options,
    hint: r.hint,
    blockRef: r.blockRef,
    answered: mine.some((m) => m.checkId === r.id),
    lastCorrect: mine.find((m) => m.checkId === r.id)?.correct ?? null,
  }));
}
export async function answer(actor: Actor, checkId: string, response: unknown) {
  const c = await prisma.a43SelfCheck.findUnique({ where: { id: checkId } });
  if (!c) return fail(404, "Question not found.");
  await mustSeeLesson(actor, c.lessonId);
  const g = gradeSelfCheck(
    { kind: c.kind as SelfCheck["kind"], options: c.options as string[], answer: c.answer },
    response,
  );
  await prisma.a43SelfCheckAttempt.create({
    data: { checkId, userId: actor.id, response: response as never, correct: g.correct },
  });
  return {
    correct: g.correct,
    partial: g.partial,
    explanation: g.correct || true ? c.explanation : null,
    answer: g.correct ? undefined : undefined,
  };
}
export async function stats(actor: Actor, lessonId: string) {
  await mustTeachLesson(actor, lessonId);
  const rows = await prisma.a43SelfCheck.findMany({ where: { lessonId } });
  const at = await prisma.a43SelfCheckAttempt.findMany({
    where: { checkId: { in: rows.map((r) => r.id) } },
    take: 20000,
  });
  return rows.map((r) => {
    const a = at.filter((x) => x.checkId === r.id);
    return {
      id: r.id,
      prompt: r.prompt,
      attempts: a.length,
      correctPct: a.length
        ? Math.round((a.filter((x) => x.correct).length / a.length) * 100)
        : null,
      hard: a.length >= 5 && a.filter((x) => x.correct).length / a.length < 0.4,
    };
  });
}
void studentIdOf;
