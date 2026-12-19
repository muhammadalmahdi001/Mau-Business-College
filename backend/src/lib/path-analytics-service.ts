// A42 PATH020 — path analytics: how many learners are on a path, how many finished, average days to finish, where learners drop off between steps and how many have stalled.
import { prisma } from "./prisma.js";
import { loadPath, stepFacts } from "./a42-path-core.js";
import { pathAnalytics } from "./a42-path-rules.js";
import { mustViewPath, asTableOf, type Actor } from "./a42-kit.js";
export async function report(actor: Actor, pathId: string, now = new Date()) {
  mustViewPath(actor);
  const p = await loadPath(pathId);
  const assigned = await prisma.pathAssignment.findMany({
    where: { pathId, status: { in: ["active", "completed"] } },
    select: { studentId: true },
  });
  const programmeStudents = await prisma.student.findMany({
    where: { programmeId: p.programmeId, academicStatus: "ACTIVE" },
    select: { id: true },
    take: 3000,
  });
  const ids = [
    ...new Set([...assigned.map((a) => a.studentId), ...programmeStudents.map((s) => s.id)]),
  ];
  const unitIds = p.steps.map((s) => s.unitId);
  const [enr, prog] = await Promise.all([
    prisma.enrollment.findMany({
      where: { studentId: { in: ids }, unitId: { in: unitIds } },
      select: { studentId: true, unitId: true, status: true, createdAt: true },
    }),
    prisma.lessonProgress.findMany({
      where: {
        studentId: { in: ids },
        lesson: { module: { course: { unitId: { in: unitIds } } } },
      },
      select: { studentId: true, completedAt: true },
    }),
  ]);
  const mand = p.steps.filter((s) => !s.isOptional).map((s) => s.unitId);
  const learners = ids
    .map((id) => {
      const mine = enr.filter((e) => e.studentId === id);
      const done = mine.filter((e) => e.status === "completed").map((e) => e.unitId);
      const acts = prog.filter((x) => x.studentId === id).map((x) => x.completedAt);
      const started = mine.length
        ? new Date(Math.min(...mine.map((e) => e.createdAt.getTime())))
        : null;
      const last = acts.length ? new Date(Math.max(...acts.map((a) => a.getTime()))) : started;
      const finished = mand.length && mand.every((u) => done.includes(u)) ? last : null;
      return {
        studentId: id,
        completedUnitIds: done,
        lastActiveAt: last,
        startedAt: started,
        finishedAt: finished,
      };
    })
    .filter((l) => l.startedAt);
  return { pathId, title: p.title, ...pathAnalytics(stepFacts(p), learners, now) };
}
export async function asTable(actor: Actor, pathId: string) {
  const r = await report(actor, pathId);
  return asTableOf(
    "path-analytics",
    `Path analytics: ${r.title}`,
    [
      { key: "order", label: "Step" },
      { key: "unitId", label: "Unit" },
      { key: "mandatory", label: "Mandatory" },
      { key: "completed", label: "Completed" },
      { key: "completionPct", label: "Completion %" },
      { key: "dropOffFromPrevious", label: "Lost since previous step" },
    ],
    r.steps as unknown as Record<string, unknown>[],
    `${r.learners} learners, ${r.completionPct}% finished, ${r.stalled} stalled.`,
  );
}
