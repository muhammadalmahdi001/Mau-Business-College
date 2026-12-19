// A44 EXTN011 — configurable course templates: staff save a module-and-lesson skeleton (with assessment weights) and apply it to an empty course, which creates real modules and draft lessons in order.
import { prisma } from "./prisma.js";
import {
  courseTemplateProblems,
  courseTemplateStats,
  type CourseTemplate,
} from "./a44-extn-rules.js";
import { fail, audit, j, mustTeachCourse, isStaffRole, type Actor } from "./a44-kit.js";

export async function define(actor: Actor, name: string, body: CourseTemplate) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  if (name.trim().length < 3) fail(400, "Name the template.");
  const p = courseTemplateProblems(body);
  if (p.length) fail(400, p[0]);
  const t = await prisma.a44Template.create({
    data: { kind: "course", name: name.trim(), body: j(body), createdById: actor.id },
  });
  await audit(
    actor.id,
    "extn.course_template.define",
    "A44Template",
    t.id,
    courseTemplateStats(body),
  );
  return { id: t.id, name: t.name, ...courseTemplateStats(body) };
}
export async function list(actor: Actor) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  return (
    await prisma.a44Template.findMany({
      where: { kind: "course", active: true },
      orderBy: { name: "asc" },
      take: 100,
    })
  ).map((t) => ({
    id: t.id,
    name: t.name,
    version: t.version,
    ...courseTemplateStats(t.body as unknown as CourseTemplate),
  }));
}
export async function apply(actor: Actor, templateId: string, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const t = await prisma.a44Template.findUnique({ where: { id: templateId } });
  if (!t || t.kind !== "course" || !t.active) return fail(404, "Template not found.");
  if ((await prisma.courseModule.count({ where: { courseId } })) > 0)
    fail(409, "This course already has modules. Templates apply to empty courses.");
  const body = t.body as unknown as CourseTemplate;
  let lessons = 0;
  for (const [i, m] of body.modules.entries()) {
    const mod = await prisma.courseModule.create({
      data: { courseId, title: m.title.trim(), order: i + 1 },
    });
    for (const [k, l] of m.lessons.entries()) {
      await prisma.lesson.create({
        data: {
          moduleId: mod.id,
          title: l.title.trim(),
          order: k + 1,
          contentType: l.type ?? "reading",
          isPublished: false,
        },
      });
      lessons++;
    }
  }
  await audit(actor.id, "extn.course_template.apply", "Course", courseId, {
    templateId,
    modules: body.modules.length,
    lessons,
  });
  return { courseId, modules: body.modules.length, lessons, assessments: body.assessments ?? [] };
}
export async function retire(actor: Actor, id: string) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  await prisma.a44Template.update({ where: { id }, data: { active: false } });
  return { retired: true };
}
