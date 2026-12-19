// A42 PATH010 — remedial paths. A path of kind "remedial" is offered to a learner who scores below a threshold in a trigger unit; the service finds those learners, assigns the path with the reason, and notifies them. Learners can also be sent to it by a trainer.
import { prisma } from "./prisma.js";
import { loadPath, studentById, unitScores } from "./a42-path-core.js";
import { metaProblem, triggeredPaths } from "./a42-path-rules.js";
import { fail, audit, notify, mustManagePath, type Actor } from "./a42-kit.js";
export async function configure(
  actor: Actor,
  pathId: string,
  i: { triggerUnitId: string; belowPct: number },
) {
  mustManagePath(actor);
  const bad = metaProblem({ kind: "remedial", ...i });
  if (bad) return fail(400, bad);
  const p = await loadPath(pathId);
  const row = await prisma.pathMeta.upsert({
    where: { pathId },
    create: {
      pathId,
      kind: "remedial",
      triggerUnitId: i.triggerUnitId,
      belowPct: i.belowPct,
      accessOptions: {},
      updatedById: actor.id,
    },
    update: {
      kind: "remedial",
      triggerUnitId: i.triggerUnitId,
      belowPct: i.belowPct,
      atOrAbovePct: null,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "path.remedial.configure", "LearningPath", p.id, i);
  return row;
}
export async function sweepStudent(studentId: string, now = new Date()) {
  const s = await studentById(studentId);
  const pubPaths = (
    await prisma.learningPath.findMany({
      where: { isPublished: true, programmeId: s.programmeId },
      select: { id: true },
      take: 500,
    })
  ).map((p) => p.id);
  const metas = await prisma.pathMeta.findMany({
    where: { kind: "remedial", pathId: { in: pubPaths } },
    select: { pathId: true, kind: true, triggerUnitId: true, belowPct: true, atOrAbovePct: true },
  });
  if (!metas.length) return [];
  const scores = await unitScores(
    s.userId,
    metas.flatMap((m) => (m.triggerUnitId ? [m.triggerUnitId] : [])),
  );
  const hits = triggeredPaths(metas, scores);
  const made: string[] = [];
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
        source: "remedial",
        reason: h.reason,
        createdAt: now,
      },
    });
    await notify(
      s.userId,
      "Extra support path",
      `${h.reason}. A remedial path has been added to help you.`,
    );
    made.push(h.pathId);
  }
  return made;
}
export async function assign(actor: Actor, pathId: string, studentId: string, reason: string) {
  mustManagePath(actor);
  const m = await prisma.pathMeta.findUnique({ where: { pathId } });
  if (m?.kind !== "remedial") return fail(409, "That path is not a remedial path.");
  return (await import("./trainer-assigned-path-service.js")).assign(actor, pathId, studentId, {
    source: "remedial",
    reason,
  });
}
export const candidates = async (actor: Actor, pathId: string) => {
  mustManagePath(actor);
  const m = await prisma.pathMeta.findUnique({ where: { pathId } });
  if (m?.kind !== "remedial" || !m.triggerUnitId) return [];
  const path = await loadPath(pathId);
  const studs = await prisma.student.findMany({
    where: { programmeId: path.programmeId, academicStatus: "ACTIVE" },
    select: { id: true, userId: true, fullName: true },
    take: 2000,
  });
  const out = [];
  for (const s of studs) {
    const sc = (await unitScores(s.userId, [m.triggerUnitId]))[m.triggerUnitId];
    if (sc != null && m.belowPct != null && sc < m.belowPct)
      out.push({ studentId: s.id, name: s.fullName, scorePct: Math.round(sc) });
  }
  return out;
};
