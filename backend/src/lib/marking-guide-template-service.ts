// A34 TRN015 — marking-guide creation: save a guide as a reusable template (yours or the course's), and build a new assignment's guide from one, scaled to that assignment's total marks. Goes through saveGuide, so moderation staleness and "marking has started" rules still apply.
import { prisma } from "./prisma.js";
import { scaleTemplate, type TemplateItem } from "./a34-trn-rules.js";
import { guideProblem } from "./a33-assignment-rules.js";
import { saveGuide } from "./assignment-marking-guide-service.js";
import { audit, fail, teachingAssignment, teachingCourse } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function saveTemplate(
  input: { name: string; courseId?: string | null; items: TemplateItem[] },
  actor: Actor,
) {
  if (!input.name.trim() || input.name.length > 80)
    fail(400, "Name the template (up to 80 characters).");
  if (input.courseId) await teachingCourse(actor, input.courseId);
  const total = input.items.reduce((s, i) => s + (Number(i.marks) || 0), 0);
  const bad = guideProblem(input.items as never, total);
  if (bad) fail(400, bad);
  const row = await prisma.markingGuideTemplate.create({
    data: {
      name: input.name.trim(),
      courseId: input.courseId ?? null,
      ownerId: actor.id,
      items: input.items as unknown as object,
    },
  });
  await audit(actor.id, "MARKING_GUIDE_TEMPLATE_SAVED", "MarkingGuideTemplate", row.id);
  return row;
}
export async function templateFromAssignment(
  assignmentId: string,
  name: string,
  shareWithCourse: boolean,
  actor: Actor,
) {
  const a = await teachingAssignment(actor, assignmentId);
  const g = await prisma.markingGuide.findUnique({ where: { assignmentId } });
  if (!g) fail(409, "That assignment has no marking guide yet.");
  return saveTemplate(
    {
      name,
      courseId: shareWithCourse ? a.courseId : null,
      items: g!.items as unknown as TemplateItem[],
    },
    actor,
  );
}
export async function listTemplates(actor: Actor, courseId?: string) {
  const mine = await prisma.markingGuideTemplate.findMany({
    where: { archivedAt: null, OR: [{ ownerId: actor.id }, ...(courseId ? [{ courseId }] : [])] },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return mine.map((t) => ({
    id: t.id,
    name: t.name,
    courseId: t.courseId,
    mine: t.ownerId === actor.id,
    items: (t.items as unknown as TemplateItem[]).length,
    marks: (t.items as unknown as TemplateItem[]).reduce((s, i) => s + i.marks, 0),
  }));
}
export async function applyTemplate(templateId: string, assignmentId: string, actor: Actor) {
  const a = await teachingAssignment(actor, assignmentId);
  const t = await prisma.markingGuideTemplate.findUnique({ where: { id: templateId } });
  if (!t || t.archivedAt) return fail(404, "Template not found.");
  if (t.ownerId !== actor.id && t.courseId !== a.courseId)
    fail(403, "That template isn't shared with this course.");
  const s = scaleTemplate(t.items as unknown as TemplateItem[], a.totalMarks);
  if (s.problem) fail(409, s.problem);
  const row = await saveGuide(assignmentId, s.items as never, actor);
  await audit(actor.id, "MARKING_GUIDE_FROM_TEMPLATE", "MarkingGuide", row.id, {
    templateId,
    scaled: s.items.length,
  });
  return { guide: row, scaledTo: a.totalMarks };
}
export async function archiveTemplate(id: string, actor: Actor) {
  const t = await prisma.markingGuideTemplate.findUnique({ where: { id } });
  if (!t || (t.ownerId !== actor.id && actor.role !== "SUPER_ADMIN"))
    return fail(404, "Template not found.");
  await prisma.markingGuideTemplate.update({ where: { id }, data: { archivedAt: new Date() } });
  return { archived: true };
}
