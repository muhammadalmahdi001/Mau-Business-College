// A35 FDB009 — survey templates: turn a survey's questions into a reusable template, list templates, and clone one into a new draft survey for a target (pattern: quiz-template-service). Responses are never copied.
import { prisma } from "./prisma.js";
import { createSurvey, questionsOf, surveyOf, type Actor } from "./survey-core.js";
import { cloneName, SURVEY_MANAGERS } from "./a35-fdb-rules.js";
import { audit, fail } from "./a35-kit.js";

const may = (a: Actor) => (SURVEY_MANAGERS as readonly string[]).includes(a.role);
export async function saveAsTemplate(surveyId: string, actor: Actor, name?: string) {
  if (!may(actor)) fail(403, "You can't create survey templates.");
  const s = await surveyOf(surveyId);
  const qs = await questionsOf(s.id);
  const taken = await prisma.survey.count({
    where: { isTemplate: true, title: name ?? cloneName(s.title), createdById: actor.id },
  });
  const title = taken ? cloneName(name ?? s.title) : (name ?? s.title);
  const t = await createSurvey(
    {
      kind: s.kind,
      title,
      description: s.description,
      questions: qs,
      isTemplate: true,
      anonymous: s.anonymous,
      minResponses: s.minResponses,
      confidentiality: s.confidentiality,
      language: s.language,
      status: "draft",
    },
    actor.id,
  );
  await audit(actor.id, "SURVEY_TEMPLATE_SAVED", "Survey", t.id, { from: s.id });
  return t;
}
export async function listTemplates(actor: Actor, kind?: string) {
  if (!may(actor)) fail(403, "You can't see survey templates.");
  const rows = await prisma.survey.findMany({
    where: { isTemplate: true, ...(kind ? { kind } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const counts = await prisma.surveyQuestion.groupBy({
    by: ["surveyId"],
    where: { surveyId: { in: rows.map((r) => r.id) } },
    _count: { _all: true },
  });
  const n = new Map(counts.map((c) => [c.surveyId, c._count._all]));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    kind: r.kind,
    anonymous: r.anonymous,
    questions: n.get(r.id) ?? 0,
    createdAt: r.createdAt,
  }));
}
export async function cloneTemplate(
  templateId: string,
  actor: Actor,
  input: {
    title?: string;
    courseId?: string | null;
    targetType?: string | null;
    targetId?: string | null;
  },
) {
  if (!may(actor)) fail(403, "You can't create surveys.");
  const t = await surveyOf(templateId);
  if (!t.isTemplate) fail(409, "That survey is not a template.");
  const s = await createSurvey(
    {
      kind: t.kind,
      title: input.title ?? t.title.replace(/ \(copy( \d+)?\)$/, ""),
      description: t.description,
      courseId: input.courseId ?? null,
      targetType: input.targetType ?? t.targetType,
      targetId: input.targetId ?? t.targetId,
      questions: await questionsOf(t.id),
      anonymous: t.anonymous,
      minResponses: t.minResponses,
      confidentiality: t.confidentiality,
      language: t.language,
      templateOfId: t.id,
      status: "draft",
    },
    actor.id,
  );
  await audit(actor.id, "SURVEY_CLONED_FROM_TEMPLATE", "Survey", s.id, { template: t.id });
  return s;
}
export async function deleteTemplate(templateId: string, actor: Actor) {
  const t = await surveyOf(templateId);
  if (!t.isTemplate) fail(409, "That survey is not a template.");
  if (t.createdById !== actor.id && !["SUPER_ADMIN", "QA_OFFICER"].includes(actor.role))
    fail(403, "Only the template's author or the quality office can delete it.");
  await prisma.surveyQuestion.deleteMany({ where: { surveyId: t.id } });
  await prisma.survey.delete({ where: { id: t.id } });
  await audit(actor.id, "SURVEY_TEMPLATE_DELETED", "Survey", t.id);
  return { deleted: true };
}
