// A41 PORT018 — portfolio presentation templates. Coordinators and trainers define a template for a course (or all courses): the sections a portfolio must contain and how many items each needs. A learner applies the template to a course, which creates the empty sections for them; completion tracking measures against it.
import { prisma } from "./prisma.js";
import { DEFAULT_TEMPLATE, templateProblem, type TemplateSection } from "./a41-port-rules.js";
import { audit, fail, mustBeRole, scopeOf, type Actor } from "./a41-kit.js";
import { canTeachCourse } from "./course-access.js";
import { studentOfUser } from "./portfolio-kit.js";
const MAKE = [
  "SUPER_ADMIN",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
  "TRAINER",
];
export async function create(
  actor: Actor,
  o: { name: string; courseId?: string; description?: string; sections: TemplateSection[] },
) {
  mustBeRole(actor, MAKE);
  const bad = templateProblem(o.name, o.sections);
  if (bad) return fail(400, bad);
  if (
    o.courseId
      ? !(await canTeachCourse(actor, o.courseId)) && actor.role === "TRAINER"
      : actor.role === "TRAINER"
  )
    return fail(403, "Trainers can make templates only for courses they teach.");
  await prisma.portfolioTemplate.updateMany({
    where: { courseId: o.courseId ?? null, active: true },
    data: { active: false },
  });
  const row = await prisma.portfolioTemplate.create({
    data: {
      name: o.name.trim(),
      courseId: o.courseId ?? null,
      description: o.description?.trim() ?? null,
      sections: o.sections.map((s) => ({
        title: s.title.trim(),
        minItems: s.minItems,
        description: s.description ?? "",
      })),
      createdById: actor.id,
    },
  });
  await audit(actor.id, "PORTFOLIO_TEMPLATE_CREATED", "PortfolioTemplate", row.id, {
    courseId: o.courseId ?? null,
  });
  return row;
}
export async function forCourse(courseId: string) {
  const t = await prisma.portfolioTemplate.findFirst({
    where: { active: true, OR: [{ courseId }, { courseId: null }] },
    orderBy: [{ courseId: "desc" }, { createdAt: "desc" }],
  });
  return t
    ? { id: t.id, name: t.name, courseId: t.courseId, sections: t.sections }
    : { id: null, name: "Default portfolio", courseId: null, sections: DEFAULT_TEMPLATE };
}
export async function apply(actor: Actor, courseId: string) {
  const st = await studentOfUser(actor.id);
  if (!(await scopeOf(actor)).courseIds.includes(courseId))
    return fail(403, "You are not enrolled in that course.");
  const t = await forCourse(courseId),
    made: string[] = [];
  let order = await prisma.portfolioSection.count({ where: { studentId: st.id, courseId } });
  for (const s of t.sections as TemplateSection[]) {
    const have = await prisma.portfolioSection.findUnique({
      where: { studentId_courseId_title: { studentId: st.id, courseId, title: s.title } },
    });
    if (have) continue;
    await prisma.portfolioSection.create({
      data: { studentId: st.id, courseId, title: s.title, sortOrder: order++ },
    });
    made.push(s.title);
  }
  return {
    template: t.name,
    created: made,
    alreadyThere: (t.sections as TemplateSection[]).length - made.length,
  };
}
export const list = (actor: Actor) => {
  mustBeRole(actor, MAKE);
  return prisma.portfolioTemplate.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
};
