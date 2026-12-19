// A34 QUIZ004 — quiz templates: save a quiz's settings + random-draw blueprint once, create new draft quizzes from it.
import { prisma } from "./prisma.js";
import {
  assessmentDataFromTemplate,
  validateBlueprint,
  validateTemplateSettings,
} from "./a34-quiz-rules.js";
import { audit, fail, isOffice, teachingCourse } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function createTemplate(
  input: {
    name: string;
    description?: string | null;
    settings: unknown;
    ruleBlueprint?: unknown;
    diagnostic?: boolean;
  },
  actor: Actor,
) {
  const name = input.name.trim();
  if (!name || name.length > 80) fail(400, "Give the template a name of up to 80 characters.");
  const s = validateTemplateSettings(input.settings);
  if (s.errors.length) fail(400, s.errors[0]);
  const b = validateBlueprint(input.ruleBlueprint);
  if (b.errors.length) fail(400, b.errors[0]);
  if (
    await prisma.quizTemplate.findFirst({
      where: { name, archivedAt: null, createdById: actor.id },
      select: { id: true },
    })
  )
    fail(409, "You already have a template with that name.");
  const row = await prisma.quizTemplate.create({
    data: {
      name,
      description: input.description?.trim() || null,
      settings: s.clean as object,
      ruleBlueprint: b.clean as unknown as object,
      diagnostic: !!input.diagnostic,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "QUIZ_TEMPLATE_CREATED", "QuizTemplate", row.id, { name });
  return row;
}
export async function updateTemplate(
  id: string,
  patch: {
    name?: string;
    description?: string | null;
    settings?: unknown;
    ruleBlueprint?: unknown;
    diagnostic?: boolean;
  },
  actor: Actor,
) {
  const t = await loadTemplate(id, actor);
  const data: Record<string, unknown> = {};
  if (patch.name !== undefined) {
    if (!patch.name.trim() || patch.name.length > 80)
      fail(400, "Give the template a name of up to 80 characters.");
    data.name = patch.name.trim();
  }
  if (patch.description !== undefined) data.description = patch.description?.trim() || null;
  if (patch.settings !== undefined) {
    const s = validateTemplateSettings(patch.settings);
    if (s.errors.length) fail(400, s.errors[0]);
    data.settings = s.clean;
  }
  if (patch.ruleBlueprint !== undefined) {
    const b = validateBlueprint(patch.ruleBlueprint);
    if (b.errors.length) fail(400, b.errors[0]);
    data.ruleBlueprint = b.clean;
  }
  if (patch.diagnostic !== undefined) data.diagnostic = patch.diagnostic;
  const row = await prisma.quizTemplate.update({ where: { id: t.id }, data });
  await audit(actor.id, "QUIZ_TEMPLATE_UPDATED", "QuizTemplate", id, { fields: Object.keys(data) });
  return row;
}
export async function listTemplates(actor: Actor) {
  const all = isOffice(actor.role);
  return prisma.quizTemplate.findMany({
    where: { archivedAt: null, ...(all ? {} : { createdById: actor.id }) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
export async function archiveTemplate(id: string, actor: Actor) {
  await loadTemplate(id, actor);
  await prisma.quizTemplate.update({ where: { id }, data: { archivedAt: new Date() } });
  await audit(actor.id, "QUIZ_TEMPLATE_ARCHIVED", "QuizTemplate", id);
  return { archived: true };
}
async function loadTemplate(id: string, actor: Actor) {
  const t = await prisma.quizTemplate.findUnique({ where: { id } });
  if (!t || t.archivedAt) return fail(404, "Template not found.");
  if (t.createdById !== actor.id && !isOffice(actor.role))
    fail(403, "That template belongs to someone else.");
  return t;
}
/** Creates a DRAFT quiz in a course from the template. Questions are then added in the quiz builder (or drawn by the blueprint's rules). */
export async function instantiateTemplate(
  templateId: string,
  input: {
    courseId: string;
    title: string;
    type?: "FORMATIVE_QUIZ" | "CAT";
    scheduledAt?: Date | null;
  },
  actor: Actor,
) {
  const t = await loadTemplate(templateId, actor);
  const course = await teachingCourse(actor, input.courseId);
  if (!input.title.trim()) fail(400, "Give the new quiz a title.");
  const data = assessmentDataFromTemplate(
    t.settings as Record<string, unknown>,
    validateBlueprint(t.ruleBlueprint).clean,
  );
  const a = await prisma.assessment.create({
    data: {
      courseId: course.id,
      title: input.title.trim(),
      type: input.type ?? "FORMATIVE_QUIZ",
      builderType: "QUIZ",
      isDraft: true,
      scheduledAt: input.scheduledAt ?? null,
      ...(data as object),
    } as never,
  });
  if (t.diagnostic)
    await prisma.diagnosticAssessment.create({
      data: { assessmentId: a.id, templateId: t.id, createdById: actor.id },
    });
  await audit(actor.id, "QUIZ_FROM_TEMPLATE", "Assessment", a.id, {
    templateId: t.id,
    diagnostic: t.diagnostic,
  });
  return {
    assessmentId: a.id,
    title: a.title,
    isDraft: true,
    diagnostic: t.diagnostic,
    randomRules: data.randomRules ?? null,
  };
}
