// A41 PORT017 — portfolio completion tracking. For a course, compares the learner's sections with the template for that course (or the default), counts items and approved items against the required numbers and the unit's learning outcomes already evidenced, and returns an overall percentage with a plain list of what is still missing. Staff can see a class summary.
import { prisma } from "./prisma.js";
import { completion, DEFAULT_TEMPLATE, type TemplateSection } from "./a41-port-rules.js";
import { fail, scopeOf, pct, type Actor } from "./a41-kit.js";
import { studentOfUser } from "./portfolio-kit.js";
export async function templateFor(courseId: string | null): Promise<TemplateSection[]> {
  const t = await prisma.portfolioTemplate.findFirst({
    where: { active: true, OR: [{ courseId }, { courseId: null }] },
    orderBy: [{ courseId: "desc" }, { createdAt: "desc" }],
  });
  return t ? (t.sections as TemplateSection[]) : DEFAULT_TEMPLATE;
}
export async function forStudent(studentId: string, courseId: string) {
  const [template, secs, course] = await Promise.all([
    templateFor(courseId),
    prisma.portfolioSection.findMany({ where: { studentId, courseId } }),
    prisma.course.findUnique({ where: { id: courseId }, select: { unitId: true, title: true } }),
  ]);
  if (!course) return fail(404, "Course not found.");
  const links = await prisma.portfolioSectionItem.findMany({
      where: { sectionId: { in: secs.map((s) => s.id) } },
    }),
    items = new Map(
      (
        await prisma.portfolioItem.findMany({
          where: { id: { in: links.map((l) => l.itemId) } },
          select: { id: true, reviewStatus: true },
        })
      ).map((i) => [i.id, i]),
    );
  const outs = await prisma.learningOutcome.findMany({
    where: { unitId: course.unitId },
    select: { id: true },
    take: 200,
  });
  const myItems = await prisma.portfolioItem.findMany({
      where: { studentId },
      select: { id: true },
      take: 300,
    }),
    mapped = outs.length
      ? await prisma.portfolioOutcomeMap.findMany({
          where: {
            outcomeId: { in: outs.map((o) => o.id) },
            itemId: { in: myItems.map((i) => i.id) },
          },
          select: { outcomeId: true },
        })
      : [];
  return {
    course: course.title,
    ...completion({
      template,
      sections: secs.map((s) => ({
        title: s.title,
        items: links
          .filter((l) => l.sectionId === s.id)
          .map((l) => items.get(l.itemId))
          .filter((x): x is { id: string; reviewStatus: string } => !!x),
      })),
      outcomesTotal: outs.length,
      outcomesCovered: new Set(mapped.map((m) => m.outcomeId)).size,
    }),
  };
}
export async function mine(actor: Actor, courseId: string) {
  const st = await studentOfUser(actor.id);
  if (!(await scopeOf(actor)).courseIds.includes(courseId))
    return fail(403, "You are not enrolled in that course.");
  return forStudent(st.id, courseId);
}
export async function classSummary(actor: Actor, courseId: string) {
  const scope = await scopeOf(actor);
  if (!scope.staff || (!scope.all && !scope.courseIds.includes(courseId)))
    return fail(403, "Not allowed.");
  const enr = await prisma.enrollment.findMany({
    where: { courseId, status: { not: "withdrawn" } },
    select: { studentId: true },
    take: 500,
  });
  const rows = [];
  for (const e of enr)
    rows.push({ studentId: e.studentId, ...(await forStudent(e.studentId, courseId)) });
  const names = new Map(
    (
      await prisma.student.findMany({
        where: { id: { in: enr.map((e) => e.studentId) } },
        select: { id: true, fullName: true },
      })
    ).map((s) => [s.id, s.fullName]),
  );
  return {
    learners: rows.length,
    complete: rows.filter((r) => r.overallPct >= 100).length,
    completePct: pct(rows.filter((r) => r.overallPct >= 100).length, rows.length),
    rows: rows
      .map((r) => ({
        studentId: r.studentId,
        name: names.get(r.studentId) ?? "Learner",
        overallPct: r.overallPct,
        missing: r.missing.length,
      }))
      .sort((a, b) => a.overallPct - b.overallPct),
  };
}
