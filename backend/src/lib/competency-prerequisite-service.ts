// A38 CMP013 — competency prerequisite mapping. A competency can require others at a minimum level first (e.g. "Prepare a trial balance" before "Prepare final accounts"). Loops are refused; chains can
// be viewed; `unmet()` lists what a learner still lacks and is called when a trainer records a competency, so a competent/advanced sign-off is blocked until prerequisites are met. Nothing changes for
// competencies with no prerequisites.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { LEVELS, prereqCycle, unmetPrerequisites } from "./a38-cmp-rules.js";
import { reach } from "./a38-prv-rules.js";
const CURR = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "TRAINER",
];
export async function add(
  actor: { id: string; role: string },
  competencyId: string,
  requiresId: string,
  minLevel = "competent",
) {
  if (!CURR.includes(actor.role)) return fail(403, "Not allowed.");
  if (!LEVELS.includes(minLevel)) return fail(400, `Level is one of ${LEVELS.join(", ")}.`);
  const [a, b] = await Promise.all([
    prisma.competency.findUnique({ where: { id: competencyId }, select: { programmeId: true } }),
    prisma.competency.findUnique({ where: { id: requiresId }, select: { programmeId: true } }),
  ]);
  if (!a || !b) return fail(404, "Competency not found.");
  if (a.programmeId !== b.programmeId)
    return fail(400, "Both competencies must be in the same programme.");
  const edges = (await prisma.competencyPrerequisite.findMany({ take: 5000 })).map((e) => ({
    from: e.requiresId,
    to: e.competencyId,
  }));
  if (prereqCycle(edges, requiresId, competencyId))
    return fail(409, "That would make the competencies depend on each other in a loop.");
  const row = await prisma.competencyPrerequisite.upsert({
    where: { competencyId_requiresId: { competencyId, requiresId } },
    create: { competencyId, requiresId, minLevel, createdById: actor.id },
    update: { minLevel },
  });
  await audit(actor.id, "COMPETENCY_PREREQUISITE_SET", "CompetencyPrerequisite", row.id, {
    minLevel,
  });
  return row;
}
export async function remove(
  actor: { id: string; role: string },
  competencyId: string,
  requiresId: string,
) {
  if (!CURR.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.competencyPrerequisite.deleteMany({ where: { competencyId, requiresId } });
  return r.count ? { removed: true } : fail(404, "No such prerequisite.");
}
export async function chain(competencyId: string) {
  const edges = (await prisma.competencyPrerequisite.findMany({ take: 5000 })).map((e) => ({
    from: e.competencyId,
    to: e.requiresId,
  }));
  const ids = reach(edges, competencyId, "down"),
    cs = await prisma.competency.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
      take: 200,
    });
  return { direct: edges.filter((e) => e.from === competencyId).map((e) => e.to), all: cs };
}
export async function unmet(studentId: string, competencyId: string) {
  const pre = await prisma.competencyPrerequisite.findMany({ where: { competencyId }, take: 50 });
  if (!pre.length) return [];
  const recs = await prisma.competencyRecord.findMany({
    where: { studentId, competencyId: { in: pre.map((p) => p.requiresId) } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const levels: Record<string, string> = {};
  for (const r of recs) if (!(r.competencyId in levels)) levels[r.competencyId] = r.level;
  const missing = unmetPrerequisites(
      pre.map((p) => ({ requiresId: p.requiresId, minLevel: p.minLevel })),
      levels,
    ),
    cs = await prisma.competency.findMany({
      where: { id: { in: missing.map((m) => m.requiresId) } },
      select: { id: true, name: true },
      take: 50,
    });
  return missing.map((m) => ({
    competencyId: m.requiresId,
    name: cs.find((c) => c.id === m.requiresId)?.name ?? m.requiresId,
    needs: m.minLevel,
  }));
}
export const forProgramme = async (programmeId: string) => {
  const cs = await prisma.competency.findMany({
    where: { programmeId },
    select: { id: true, name: true },
    take: 300,
  });
  const pre = await prisma.competencyPrerequisite.findMany({
    where: { competencyId: { in: cs.map((c) => c.id) } },
    take: 1000,
  });
  return pre.map((p) => ({
    competency: cs.find((c) => c.id === p.competencyId)?.name,
    requires: cs.find((c) => c.id === p.requiresId)?.name,
    minLevel: p.minLevel,
  }));
};
