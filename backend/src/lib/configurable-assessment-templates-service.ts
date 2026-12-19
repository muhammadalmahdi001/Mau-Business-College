// A44 EXTN012 — configurable assessment templates: staff save an assessment blueprint (sections, question types, marks, duration, pass mark) and fetch it back with totals and pass-mark in marks, ready to pre-fill a new assessment.
import { prisma } from "./prisma.js";
import {
  assessmentTemplateProblems,
  assessmentTemplateStats,
  type AssessmentTemplate,
} from "./a44-extn-rules.js";
import { fail, audit, j, isStaffRole, type Actor } from "./a44-kit.js";

export async function define(actor: Actor, body: AssessmentTemplate) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  const p = assessmentTemplateProblems(body);
  if (p.length) fail(400, p[0]);
  const t = await prisma.a44Template.create({
    data: { kind: "assessment", name: body.title.trim(), body: j(body), createdById: actor.id },
  });
  await audit(
    actor.id,
    "extn.assessment_template.define",
    "A44Template",
    t.id,
    assessmentTemplateStats(body),
  );
  return { id: t.id, ...assessmentTemplateStats(body) };
}
export async function list(actor: Actor) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  return (
    await prisma.a44Template.findMany({
      where: { kind: "assessment", active: true },
      orderBy: { name: "asc" },
      take: 100,
    })
  ).map((t) => ({
    id: t.id,
    name: t.name,
    ...assessmentTemplateStats(t.body as unknown as AssessmentTemplate),
  }));
}
export async function blueprint(actor: Actor, id: string) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  const t = await prisma.a44Template.findUnique({ where: { id } });
  if (!t || t.kind !== "assessment") return fail(404, "Template not found.");
  const body = t.body as unknown as AssessmentTemplate;
  return { id, blueprint: body, stats: assessmentTemplateStats(body) };
}
export async function revise(actor: Actor, id: string, body: AssessmentTemplate) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  const t = await prisma.a44Template.findUnique({ where: { id } });
  if (!t || t.kind !== "assessment") return fail(404, "Template not found.");
  const p = assessmentTemplateProblems(body);
  if (p.length) fail(400, p[0]);
  const u = await prisma.a44Template.update({
    where: { id },
    data: { body: j(body), version: { increment: 1 } },
  });
  return { id, version: u.version, ...assessmentTemplateStats(body) };
}
