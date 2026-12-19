// A35 FDB010 — question types for surveys: build a survey's questions (likert, nps, single, multi, text, rating), validated per type, editable only while the survey is a draft so answers always match their question.
import { prisma } from "./prisma.js";
import {
  createSurvey,
  mustManage,
  questionsOf,
  summaryOf,
  surveyOf,
  type Actor,
} from "./survey-core.js";
import {
  MAX_QUESTIONS,
  QUESTION_TYPES,
  SURVEY_KINDS,
  SURVEY_MANAGERS,
  questionProblem,
  LIKERT_LABELS,
  type QDef,
} from "./a35-fdb-rules.js";
import { audit, fail } from "./a35-kit.js";

export const questionTypeGuide = () => ({
  types: QUESTION_TYPES.map((t) => ({
    type: t,
    answer: {
      likert: "1–5 (strongly disagree … strongly agree)",
      nps: "0–10",
      single: "one of the options",
      multi: "any of the options",
      text: "free text (up to 2000 characters)",
      rating: "1–5 stars",
    }[t],
    needsOptions: t === "single" || t === "multi",
  })),
  likertLabels: LIKERT_LABELS,
  maxQuestions: MAX_QUESTIONS,
});
export async function createDraftSurvey(
  actor: Actor,
  i: {
    kind: string;
    title: string;
    description?: string;
    courseId?: string | null;
    targetType?: string | null;
    targetId?: string | null;
    anonymous?: boolean;
    minResponses?: number;
    questions: QDef[];
  },
) {
  if (!(SURVEY_MANAGERS as readonly string[]).includes(actor.role))
    fail(403, "You can't create surveys.");
  if (!(SURVEY_KINDS as readonly string[]).includes(i.kind))
    fail(400, `Survey kind must be one of: ${SURVEY_KINDS.join(", ")}.`);
  return createSurvey({ ...i, status: "draft" }, actor.id);
}
async function draftOf(surveyId: string, actor: Actor) {
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  if (s.status !== "draft") fail(409, "Questions can only be changed while the survey is a draft.");
  return s;
}
export async function addQuestion(surveyId: string, q: QDef, actor: Actor) {
  const s = await draftOf(surveyId, actor);
  const bad = questionProblem(q);
  if (bad) fail(400, bad);
  const n = await prisma.surveyQuestion.count({ where: { surveyId } });
  if (n >= MAX_QUESTIONS) fail(409, `At most ${MAX_QUESTIONS} questions per survey.`);
  const row = await prisma.surveyQuestion.create({
    data: {
      surveyId: s.id,
      position: n,
      type: q.type,
      prompt: q.prompt.trim(),
      options: (q.options ?? undefined) as object | undefined,
      required: q.required !== false,
    },
  });
  await audit(actor.id, "SURVEY_QUESTION_ADDED", "Survey", s.id, { type: q.type });
  return row;
}
export async function updateQuestion(questionId: string, patch: Partial<QDef>, actor: Actor) {
  const cur = await prisma.surveyQuestion.findUnique({ where: { id: questionId } });
  if (!cur) return fail(404, "Question not found.");
  await draftOf(cur.surveyId, actor);
  const next: QDef = {
    type: patch.type ?? cur.type,
    prompt: patch.prompt ?? cur.prompt,
    options: patch.options !== undefined ? patch.options : (cur.options as string[] | null),
    required: patch.required ?? cur.required,
  };
  const bad = questionProblem(next);
  if (bad) fail(400, bad);
  return prisma.surveyQuestion.update({
    where: { id: cur.id },
    data: {
      type: next.type,
      prompt: next.prompt.trim(),
      options: (next.options ?? undefined) as object | undefined,
      required: next.required !== false,
    },
  });
}
export async function removeQuestion(questionId: string, actor: Actor) {
  const cur = await prisma.surveyQuestion.findUnique({ where: { id: questionId } });
  if (!cur) return fail(404, "Question not found.");
  await draftOf(cur.surveyId, actor);
  if ((await prisma.surveyQuestion.count({ where: { surveyId: cur.surveyId } })) <= 1)
    fail(409, "A survey needs at least one question.");
  await prisma.surveyQuestion.delete({ where: { id: cur.id } });
  const rest = await prisma.surveyQuestion.findMany({
    where: { surveyId: cur.surveyId },
    orderBy: { position: "asc" },
  });
  for (const [n, r] of rest.entries())
    if (r.position !== n)
      await prisma.surveyQuestion.update({ where: { id: r.id }, data: { position: n } });
  return { removed: true };
}
export async function reorderQuestions(surveyId: string, orderedIds: string[], actor: Actor) {
  await draftOf(surveyId, actor);
  const have = (await questionsOf(surveyId)).map((q) => q.id);
  if (orderedIds.length !== have.length || !have.every((id) => orderedIds.includes(id)))
    fail(400, "List every question of the survey exactly once.");
  for (const [n, id] of orderedIds.entries())
    await prisma.surveyQuestion.update({ where: { id }, data: { position: n } });
  return questionsOf(surveyId);
}
export const surveyPreview = async (surveyId: string, actor: Actor) => {
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  return {
    survey: { id: s.id, title: s.title, status: s.status, anonymous: s.anonymous },
    questions: await questionsOf(s.id),
  };
};
export const surveyResults = (surveyId: string, actor: Actor) => summaryOf(surveyId, actor);
