// A42 PATH018 — path revision management. Before any change to a path or its rules a snapshot is saved with a reason and version number; staff can list versions, compare two, see how many learners a change affects and restore an earlier version's step order.
import { prisma } from "./prisma.js";
import { diffPath, revisionImpact, revisionProblem, type PathSnapshot } from "./a42-path-rules.js";
import { fail, audit, mustManagePath, mustViewPath, type Actor } from "./a42-kit.js";
async function snapshot(pathId: string): Promise<PathSnapshot> {
  const p = await prisma.learningPath.findUnique({
    where: { id: pathId },
    include: { steps: { orderBy: { order: "asc" } } },
  });
  if (!p) return fail(404, "Learning path not found.");
  const rules = await prisma.pathStepRule.findMany({ where: { pathId } });
  return {
    title: p.title,
    description: p.description ?? null,
    isPublished: p.isPublished,
    steps: p.steps.map((s) => ({
      unitId: s.unitId,
      order: s.order,
      isOptional: s.isOptional,
      rule: (() => {
        const r = rules.find((x) => x.stepId === s.id);
        return r
          ? {
              mode: r.mode,
              prerequisiteUnitIds: r.prerequisiteUnitIds,
              requirePreviousComplete: r.requirePreviousComplete,
              minScore: r.minScore,
              scoreUnitId: r.scoreUnitId,
              releaseAt: r.releaseAt,
              releaseAfterDays: r.releaseAfterDays,
              minAttendancePct: r.minAttendancePct,
              competencyIds: r.competencyIds,
              mandatory: r.mandatory,
            }
          : null;
      })(),
    })),
  };
}
export async function recordRevision(actor: Actor, pathId: string, reason: string) {
  mustManagePath(actor);
  const bad = revisionProblem(reason);
  if (bad) return fail(400, bad);
  const snap = await snapshot(pathId);
  const meta = await prisma.pathMeta.findUnique({ where: { pathId } });
  const version = meta?.version ?? 1;
  await prisma.pathRevision.upsert({
    where: { pathId_version: { pathId, version } },
    create: {
      pathId,
      version,
      snapshot: snap as object,
      reason: reason.slice(0, 300),
      changedById: actor.id,
    },
    update: {},
  });
  await prisma.pathMeta.upsert({
    where: { pathId },
    create: { pathId, version: version + 1, accessOptions: {}, updatedById: actor.id },
    update: { version: version + 1, updatedById: actor.id, updatedAt: new Date() },
  });
  return { version };
}
export const list = async (actor: Actor, pathId: string) => {
  mustViewPath(actor);
  return prisma.pathRevision.findMany({
    where: { pathId },
    orderBy: { version: "desc" },
    take: 100,
    select: { version: true, reason: true, changedById: true, createdAt: true },
  });
};
export async function compare(actor: Actor, pathId: string, from: number, to?: number) {
  mustViewPath(actor);
  const a = await prisma.pathRevision.findUnique({
    where: { pathId_version: { pathId, version: from } },
  });
  if (!a) return fail(404, "That version does not exist.");
  const b = to
    ? ((
        await prisma.pathRevision.findUnique({ where: { pathId_version: { pathId, version: to } } })
      )?.snapshot as unknown as PathSnapshot | undefined)
    : await snapshot(pathId);
  if (!b) return fail(404, "The second version does not exist.");
  return { from, to: to ?? "current", changes: diffPath(a.snapshot as unknown as PathSnapshot, b) };
}
export async function impact(actor: Actor, pathId: string, from: number) {
  mustViewPath(actor);
  const a = await prisma.pathRevision.findUnique({
    where: { pathId_version: { pathId, version: from } },
  });
  if (!a) return fail(404, "That version does not exist.");
  const now = await snapshot(pathId);
  const assigned = await prisma.pathAssignment.findMany({
    where: { pathId, status: "active" },
    select: { studentId: true },
  });
  const enr = await prisma.enrollment.findMany({
    where: { studentId: { in: assigned.map((x) => x.studentId) }, status: "completed" },
    select: { studentId: true, unitId: true },
  });
  const learners = assigned.map((x) => ({
    studentId: x.studentId,
    completedUnitIds: enr.filter((e) => e.studentId === x.studentId).map((e) => e.unitId),
  }));
  return revisionImpact(learners, a.snapshot as unknown as PathSnapshot, now);
}
export async function restoreOrder(actor: Actor, pathId: string, version: number) {
  mustManagePath(actor);
  const r = await prisma.pathRevision.findUnique({
    where: { pathId_version: { pathId, version } },
  });
  if (!r) return fail(404, "That version does not exist.");
  await recordRevision(actor, pathId, `Before restoring version ${version}`);
  const snap = r.snapshot as unknown as PathSnapshot;
  const steps = await prisma.learningPathStep.findMany({ where: { pathId } });
  await prisma.$transaction(
    steps.map((s, i) =>
      prisma.learningPathStep.update({ where: { id: s.id }, data: { order: 1000 + i } }),
    ),
  );
  for (const s of snap.steps) {
    const cur = steps.find((x) => x.unitId === s.unitId);
    if (cur)
      await prisma.learningPathStep.update({
        where: { id: cur.id },
        data: { order: s.order, isOptional: s.isOptional },
      });
  }
  let next = Math.max(0, ...snap.steps.map((s) => s.order)) + 1;
  for (const s of steps)
    if (!snap.steps.some((x) => x.unitId === s.unitId))
      await prisma.learningPathStep.update({ where: { id: s.id }, data: { order: next++ } });
  await audit(actor.id, "path.revision.restore", "LearningPath", pathId, { version });
  return {
    restored: version,
    note: "Step order and optional flags were restored. Steps added since are placed at the end; unlock rules are not changed.",
  };
}
