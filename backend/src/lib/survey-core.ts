// A35 FDB — the one survey engine every FDB service sits on: create a survey, check who may answer, store a response (anonymously when asked) and summarise it under the confidentiality rules.
import { prisma } from "./prisma.js";
import {
  DEFAULT_FORMS,
  definitionProblem,
  enoughResponses,
  respondentKey,
  resultVisibility,
  submitBlock,
  summariseQuestion,
  surveyState,
  validateAnswers,
  type Answer,
  type QDef,
} from "./a35-fdb-rules.js";
import { audit, fail } from "./a35-kit.js";
import { resolveAudience } from "./notification-admin-service.js";

export type Actor = { id: string; role: string };
export const SYSTEM = "system"; // standing forms are owned by the system, never by the learner who happened to open them first
export const secret = () =>
  process.env.SURVEY_RESPONDENT_SECRET || process.env.JWT_SECRET || "dev-only-survey-secret";
export type SurveyRow = NonNullable<Awaited<ReturnType<typeof prisma.survey.findUnique>>>;
export async function surveyOf(id: string): Promise<SurveyRow> {
  return (await prisma.survey.findUnique({ where: { id } })) ?? fail(404, "Survey not found.");
}
export async function questionsOf(surveyId: string): Promise<(QDef & { id: string })[]> {
  const rows = await prisma.surveyQuestion.findMany({
    where: { surveyId },
    orderBy: { position: "asc" },
  });
  return rows.map((q) => ({
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    options: (q.options as string[] | null) ?? null,
    required: q.required,
  }));
}
export type NewSurvey = {
  kind: string;
  title: string;
  description?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  courseId?: string | null;
  anonymous?: boolean;
  isTemplate?: boolean;
  templateOfId?: string | null;
  status?: string;
  opensAt?: Date | null;
  closesAt?: Date | null;
  audience?: unknown;
  minResponses?: number;
  confidentiality?: string;
  language?: string;
  questions: QDef[];
};
export async function createSurvey(i: NewSurvey, actorId: string) {
  const bad = definitionProblem({
    title: i.title,
    questions: i.questions,
    anonymous: i.anonymous,
    minResponses: i.minResponses,
  });
  if (bad) fail(400, bad);
  const s = await prisma.survey.create({
    data: {
      kind: i.kind,
      title: i.title.trim(),
      description: i.description ?? null,
      targetType: i.targetType ?? null,
      targetId: i.targetId ?? null,
      courseId: i.courseId ?? null,
      anonymous: !!i.anonymous,
      isTemplate: !!i.isTemplate,
      templateOfId: i.templateOfId ?? null,
      status: i.status ?? "draft",
      opensAt: i.opensAt ?? null,
      closesAt: i.closesAt ?? null,
      audience: (i.audience ?? undefined) as object | undefined,
      minResponses: i.minResponses ?? 5,
      confidentiality: i.confidentiality ?? "aggregate_only",
      language: i.language ?? "en",
      createdById: actorId,
    },
  });
  await prisma.surveyQuestion.createMany({
    data: i.questions.map((q, n) => ({
      surveyId: s.id,
      position: n,
      type: q.type,
      prompt: q.prompt.trim(),
      options: (q.options ?? undefined) as object | undefined,
      required: q.required !== false,
    })),
  });
  await audit(actorId === SYSTEM ? null : actorId, "SURVEY_CREATED", "Survey", s.id, {
    kind: i.kind,
    targetType: i.targetType ?? null,
    template: !!i.isTemplate,
  });
  return s;
}
/** The standing form for a target (a lesson, a trainer, a resource, an assessment…): found or created from the default questions. Idempotent. */
export async function ensureSurvey(
  kind: string,
  target: { targetType: string; targetId: string; courseId?: string | null },
  _openedBy: string,
  over: Partial<NewSurvey> = {},
) {
  const found = await prisma.survey.findFirst({
    where: {
      kind,
      targetType: target.targetType,
      targetId: target.targetId,
      isTemplate: false,
      status: { not: "closed" },
      ...(target.courseId ? { courseId: target.courseId } : {}),
    },
    orderBy: { createdAt: "asc" },
  });
  if (found) return found;
  const def = DEFAULT_FORMS[kind] ?? fail(400, "No default form for this kind of survey.");
  return createSurvey(
    {
      kind,
      title: def.title,
      ...target,
      questions: def.questions,
      status: "open",
      minResponses: 5,
      ...over,
    },
    SYSTEM,
  );
}
export async function isInAudience(
  survey: { audience: unknown },
  userId: string,
): Promise<boolean> {
  if (!survey.audience) return true;
  const { userIds } = await resolveAudience(survey.audience as never);
  return userIds.includes(userId);
}
export async function hasAnswered(survey: { id: string; anonymous: boolean }, userId: string) {
  const key = respondentKey(survey.id, userId, secret());
  return !!(await prisma.surveyResponse.findUnique({
    where: { surveyId_respondentKey: { surveyId: survey.id, respondentKey: key } },
    select: { id: true },
  }));
}
/** Stores one response. Anonymous surveys keep only the one-way key; the audit line never names the person. */
export async function submitResponse(
  surveyId: string,
  userId: string,
  answers: Answer[],
  targetKey: string | null = null,
) {
  const s = await surveyOf(surveyId);
  const now = new Date();
  const block = submitBlock(s, now, await hasAnswered(s, userId));
  if (block) fail(block.status, block.message);
  if (!(await isInAudience(s, userId))) fail(403, "This survey isn't addressed to you.");
  const qs = await questionsOf(s.id);
  const v = validateAnswers(qs, answers);
  if (v.problem) fail(400, v.problem);
  let responseId: string;
  try {
    const r = await prisma.surveyResponse.create({
      data: {
        surveyId: s.id,
        respondentKey: respondentKey(s.id, userId, secret()),
        userId: s.anonymous ? null : userId,
        targetKey,
      },
    });
    responseId = r.id;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002")
      return fail(409, "You've already answered this survey.");
    throw e;
  }
  if (v.rows.length)
    await prisma.surveyAnswer.createMany({
      data: v.rows.map((r) => ({
        responseId,
        surveyId: s.id,
        questionId: r.questionId,
        valueNum: r.valueNum,
        valueText: r.valueText,
        valueJson: (r.valueJson ?? undefined) as object | undefined,
      })),
    });
  await audit(s.anonymous ? null : userId, "SURVEY_RESPONDED", "Survey", s.id, {
    anonymous: s.anonymous,
  });
  return { id: responseId, surveyId: s.id, answered: v.rows.length };
}
export async function responseCount(surveyId: string) {
  return prisma.surveyResponse.count({ where: { surveyId } });
}
/** Aggregates under the survey's confidentiality level. Never returns an identity. */
export async function summaryOf(surveyId: string, actor: Actor) {
  const s = await surveyOf(surveyId);
  const n = await responseCount(surveyId);
  const vis = resultVisibility({
    role: actor.role,
    isOwner: s.createdById === actor.id,
    level: s.confidentiality,
    n,
    min: s.minResponses,
  });
  const base = {
    survey: {
      id: s.id,
      title: s.title,
      kind: s.kind,
      anonymous: s.anonymous,
      status: surveyState(s, new Date()),
      confidentiality: s.confidentiality,
    },
    responses: n,
    minResponses: s.minResponses,
    visibility: vis.visibility,
    note: vis.reason,
  };
  if (vis.visibility === "none") return { ...base, questions: [] };
  const [qs, ans] = await Promise.all([
    questionsOf(s.id),
    prisma.surveyAnswer.findMany({
      where: { surveyId },
      select: { questionId: true, valueNum: true, valueText: true, valueJson: true, hidden: true },
      take: 50_000,
    }),
  ]);
  return {
    ...base,
    questions: qs.map((q) =>
      summariseQuestion(q, ans, {
        withComments: vis.visibility === "comments",
        enough: enoughResponses(n, s.minResponses),
      }),
    ),
  };
}
export const ownsOrOversees = (s: { createdById: string }, actor: Actor) =>
  s.createdById === actor.id ||
  ["SUPER_ADMIN", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR"].includes(actor.role);
export function mustManage(s: { createdById: string }, actor: Actor) {
  if (!ownsOrOversees(s, actor))
    fail(403, "Only the survey's owner or the quality office can do this.");
}
