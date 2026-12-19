// A34 QUIZ025 — drag-and-drop questions: authoring, a marker/author preview of how a sample answer scores, and the item-level breakdown.
import { prisma } from "./prisma.js";
import {
  canonDragDrop,
  dragDropFraction,
  validateDragDrop,
  type DragDropConfig,
} from "./a34-quiz-rules.js";
import { audit, fail, teachingUnit } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function createDragDropQuestion(
  unitId: string,
  input: {
    prompt: string;
    marks: number;
    difficulty?: string;
    topic?: string | null;
    config: DragDropConfig;
    explanation?: string | null;
  },
  actor: Actor,
) {
  await teachingUnit(actor, unitId);
  if (input.prompt.trim().length < 3) fail(400, "Write the question text.");
  const bad = validateDragDrop(input.config);
  if (bad) fail(400, bad);
  const dd = canonDragDrop(input.config);
  const q = await prisma.question.create({
    data: {
      unitId,
      type: "dragdrop",
      prompt: input.prompt.trim(),
      options: dd.items,
      correctAnswer: null,
      marks: input.marks,
      difficulty: input.difficulty ?? "medium",
      topic: input.topic ?? null,
      explanation: input.explanation ?? null,
      createdById: actor.id,
      config: { dragdrop: dd } as unknown as object,
    },
  });
  await audit(actor.id, "DRAGDROP_QUESTION_CREATED", "Question", q.id, {
    items: dd.items.length,
    targets: dd.targets.length,
  });
  return q;
}
/** Shows how an answer would be marked, item by item — lets an author test the key before publishing. */
export async function previewDragDropScoring(
  questionId: string,
  answer: Record<string, string>,
  actor: Actor,
) {
  const q = await prisma.question.findUnique({ where: { id: questionId } });
  if (!q || q.type !== "dragdrop") return fail(404, "Drag-and-drop question not found.");
  await teachingUnit(actor, q.unitId);
  const cfg = (q.config as { dragdrop?: DragDropConfig } | null)?.dragdrop;
  if (!cfg) return fail(409, "This question has no drag-and-drop key.");
  const fraction = dragDropFraction(cfg, JSON.stringify(answer));
  const items = cfg.pairs.map((p) => {
    const given =
      Object.entries(answer).find(([k]) => k.trim().toLowerCase() === p.item.toLowerCase())?.[1] ??
      null;
    return {
      item: p.item,
      expected: p.target,
      given,
      correct: !!given && given.trim().toLowerCase() === p.target.toLowerCase(),
    };
  });
  return { fraction, marks: Math.round(q.marks * fraction * 100) / 100, outOf: q.marks, items };
}
/** After a sitting: how often each item was dropped on each target (shows which items confuse learners). */
export async function dragDropItemReport(questionId: string, actor: Actor) {
  const q = await prisma.question.findUnique({ where: { id: questionId } });
  if (!q || q.type !== "dragdrop") return fail(404, "Drag-and-drop question not found.");
  await teachingUnit(actor, q.unitId);
  const cfg = (q.config as { dragdrop?: DragDropConfig } | null)?.dragdrop;
  if (!cfg) return fail(409, "This question has no drag-and-drop key.");
  const rs = await prisma.questionResponse.findMany({
    where: { questionId },
    select: { answerGiven: true },
    take: 20_000,
  });
  const stats = cfg.pairs.map((p) => ({
    item: p.item,
    expected: p.target,
    right: 0,
    wrong: 0,
    unplaced: 0,
    wrongTargets: {} as Record<string, number>,
  }));
  for (const r of rs) {
    let a: Record<string, string> = {};
    try {
      const v = JSON.parse(r.answerGiven);
      if (v && typeof v === "object") a = v;
    } catch {
      /* unreadable answer counts as unplaced */
    }
    for (const s of stats) {
      const g = Object.entries(a).find(
        ([k]) => k.trim().toLowerCase() === s.item.toLowerCase(),
      )?.[1];
      if (!g) s.unplaced++;
      else if (g.trim().toLowerCase() === s.expected.toLowerCase()) s.right++;
      else {
        s.wrong++;
        s.wrongTargets[g] = (s.wrongTargets[g] ?? 0) + 1;
      }
    }
  }
  return {
    answers: rs.length,
    items: stats.map((s) => ({
      ...s,
      percentRight: rs.length ? Math.round((s.right / rs.length) * 1000) / 10 : null,
    })),
  };
}
