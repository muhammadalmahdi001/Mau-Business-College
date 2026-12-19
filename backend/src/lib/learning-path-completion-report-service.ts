// A41 ANA024 — learning-path completion: for one published path, how far each learner in the programme has got through the required steps, which step loses most learners and who has not started.
import { prisma } from "./prisma.js";
import { pathCompletion } from "./a41-ana-rules.js";
import { ANALYTICS_ROLES, table } from "./analytics-report-kit.js";
import { fail, mustBeRole, scopeOf, type Actor } from "./a41-kit.js";
export const paths = async (actor: Actor) => {
  mustBeRole(actor, ANALYTICS_ROLES, "Analytics are for staff.");
  return (
    await prisma.learningPath.findMany({
      orderBy: { title: "asc" },
      select: {
        id: true,
        title: true,
        isPublished: true,
        programme: { select: { name: true } },
        _count: { select: { steps: true } },
      },
      take: 200,
    })
  ).map((p) => ({
    id: p.id,
    title: p.title,
    programme: p.programme.name,
    published: p.isPublished,
    steps: p._count.steps,
  }));
};
export async function report(actor: Actor, pathId: string) {
  mustBeRole(actor, ANALYTICS_ROLES, "Analytics are for staff.");
  const path = await prisma.learningPath.findUnique({
    where: { id: pathId },
    include: {
      steps: {
        include: { unit: { select: { id: true, code: true, title: true } } },
        orderBy: { order: "asc" },
      },
    },
  });
  if (!path) return fail(404, "Learning path not found.");
  const s = await scopeOf(actor);
  if (!s.all && actor.role === "TRAINER") {
    const taught = await prisma.course.count({
      where: { id: { in: s.courseIds }, unit: { programmeId: path.programmeId } },
    });
    if (!taught) return fail(403, "You can only see paths for programmes you teach.");
  }
  const students = await prisma.student.findMany({
    where: {
      programmeId: path.programmeId,
      academicStatus: { notIn: ["WITHDRAWN", "SUSPENDED"] as never },
    },
    select: { id: true, fullName: true },
    take: 5000,
  });
  const unitIds = path.steps.map((x) => x.unitId),
    en = await prisma.enrollment.findMany({
      where: { studentId: { in: students.map((x) => x.id) }, unitId: { in: unitIds } },
      select: { studentId: true, unitId: true, status: true },
      take: 100000,
    });
  const r = pathCompletion(
    path.steps.map((x) => ({
      unitId: x.unitId,
      code: x.unit.code,
      title: x.unit.title,
      order: x.order,
      optional: x.isOptional,
    })),
    en,
    students.map((x) => ({ id: x.id, name: x.fullName })),
  );
  return { pathId, title: path.title, published: path.isPublished, ...r };
}
export async function asTable(actor: Actor, pathId: string) {
  const r = (await report(actor, pathId)) as Awaited<ReturnType<typeof report>> & {
    rows: Record<string, unknown>[];
    completionRate: number;
    hardestStep: string | null;
    title: string;
  };
  return table(
    "path-completion",
    `Path completion — ${r.title}`,
    [
      { key: "student", label: "Learner" },
      { key: "status", label: "Status" },
      { key: "requiredDone", label: "Required done" },
      { key: "requiredTotal", label: "Required total" },
      { key: "progress", label: "Progress %" },
      { key: "nextStep", label: "Next step" },
    ],
    r.rows,
    `Completion ${r.completionRate}%.${r.hardestStep ? ` Hardest step: ${r.hardestStep}.` : ""}`,
  );
}
