// A42 PATH011 — enrichment paths. A path of kind "enrichment" is offered to learners who score at or above a threshold in a trigger unit, so strong learners stretch instead of waiting.
import { prisma } from "./prisma.js";
import { loadPath, studentById, unitScores } from "./a42-path-core.js";
import { metaProblem, triggeredPaths } from "./a42-path-rules.js";
import { fail, audit, notify, mustManagePath, type Actor } from "./a42-kit.js";
export async function configure(
  actor: Actor,
  pathId: string,
  i: { triggerUnitId: string; atOrAbovePct: number },
) {
  mustManagePath(actor);
  const bad = metaProblem({ kind: "enrichment", ...i });
  if (bad) return fail(400, bad);
  await loadPath(pathId);
  const row = await prisma.pathMeta.upsert({
    where: { pathId },
    create: {
      pathId,
      kind: "enrichment",
      triggerUnitId: i.triggerUnitId,
      atOrAbovePct: i.atOrAbovePct,
      accessOptions: {},
      updatedById: actor.id,
    },
    update: {
      kind: "enrichment",
      triggerUnitId: i.triggerUnitId,
      atOrAbovePct: i.atOrAbovePct,
      belowPct: null,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "path.enrichment.configure", "LearningPath", pathId, i);
  return row;
}
export async function offerTo(studentId: string, now = new Date()) {
  const s = await studentById(studentId);
  const pubPaths = (
    await prisma.learningPath.findMany({
      where: { isPublished: true, programmeId: s.programmeId },
      select: { id: true },
      take: 500,
    })
  ).map((p) => p.id);
  const metas = await prisma.pathMeta.findMany({
    where: { kind: "enrichment", pathId: { in: pubPaths } },
    select: { pathId: true, kind: true, triggerUnitId: true, belowPct: true, atOrAbovePct: true },
  });
  if (!metas.length) return [];
  const hits = triggeredPaths(
    metas,
    await unitScores(
      s.userId,
      metas.flatMap((m) => (m.triggerUnitId ? [m.triggerUnitId] : [])),
    ),
  );
  const offered: string[] = [];
  for (const h of hits) {
    if (
      await prisma.pathAssignment.findUnique({
        where: { pathId_studentId: { pathId: h.pathId, studentId } },
      })
    )
      continue;
    await prisma.pathAssignment.create({
      data: {
        pathId: h.pathId,
        studentId,
        assignedById: "system",
        source: "enrichment",
        reason: h.reason,
        createdAt: now,
      },
    });
    await notify(
      s.userId,
      "Stretch path",
      `${h.reason}. An enrichment path has been added; it is optional.`,
    );
    offered.push(h.pathId);
  }
  return offered;
}
export const mine = async (actor: Actor) => {
  const st = await prisma.student.findUnique({ where: { userId: actor.id }, select: { id: true } });
  if (!st) return [];
  return prisma.pathAssignment.findMany({
    where: { studentId: st.id, source: "enrichment", status: "active" },
    take: 50,
  });
};
