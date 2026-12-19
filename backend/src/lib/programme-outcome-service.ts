// A38 CMP002 — programme outcome mapping. A programme states the outcomes its graduates will have (PLO-1…); each outcome is mapped to the units (and optionally the competency) that deliver it, with a
// weight. The coverage view lists outcomes with no unit behind them and units that contribute to nothing, so the curriculum can be checked against what the programme promises.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { outcomeCoverage, outcomeProblem } from "./a38-cmp-rules.js";
const CURR = [
    "SUPER_ADMIN",
    "REGISTRAR",
    "PRINCIPAL",
    "PROGRAMME_COORDINATOR",
    "QA_OFFICER",
    "DEPARTMENT_HEAD",
  ],
  READ = [...CURR, "AUDITOR", "TRAINER"];
export async function define(
  actor: { id: string; role: string },
  programmeId: string,
  o: { code: string; statement: string; level: string },
) {
  if (!CURR.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = outcomeProblem(o.code, o.statement, o.level);
  if (bad) return fail(400, bad);
  if (!(await prisma.programme.findUnique({ where: { id: programmeId }, select: { id: true } })))
    return fail(404, "Programme not found.");
  const row = await prisma.programmeOutcome.upsert({
    where: { programmeId_code: { programmeId, code: o.code } },
    create: {
      programmeId,
      code: o.code,
      statement: o.statement.trim(),
      level: o.level,
      createdById: actor.id,
    },
    update: { statement: o.statement.trim(), level: o.level },
  });
  await audit(actor.id, "PROGRAMME_OUTCOME_SAVED", "ProgrammeOutcome", row.id, { code: o.code });
  return row;
}
export async function map(
  actor: { id: string; role: string },
  outcomeId: string,
  unitId: string,
  weight = 1,
  competencyId?: string,
) {
  if (!CURR.includes(actor.role)) return fail(403, "Not allowed.");
  if (!Number.isInteger(weight) || weight < 1 || weight > 5) return fail(400, "Weight is 1 to 5.");
  const [o, u] = await Promise.all([
    prisma.programmeOutcome.findUnique({ where: { id: outcomeId } }),
    prisma.unit.findUnique({ where: { id: unitId }, select: { programmeId: true } }),
  ]);
  if (!o || !u) return fail(404, "Outcome or unit not found.");
  if (o.programmeId !== u.programmeId)
    return fail(400, "The unit belongs to a different programme.");
  if (competencyId) {
    const c = await prisma.competency.findUnique({
      where: { id: competencyId },
      select: { programmeId: true },
    });
    if (!c || c.programmeId !== o.programmeId)
      return fail(400, "The competency belongs to a different programme.");
  }
  const row = await prisma.programmeOutcomeMap.upsert({
    where: { outcomeId_unitId: { outcomeId, unitId } },
    create: { outcomeId, unitId, weight, competencyId: competencyId ?? null },
    update: { weight, competencyId: competencyId ?? null },
  });
  await audit(actor.id, "PROGRAMME_OUTCOME_MAPPED", "ProgrammeOutcomeMap", row.id);
  return row;
}
export async function unmap(
  actor: { id: string; role: string },
  outcomeId: string,
  unitId: string,
) {
  if (!CURR.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.programmeOutcomeMap.deleteMany({ where: { outcomeId, unitId } });
  if (!r.count) return fail(404, "Not mapped.");
  return { unmapped: true };
}
export async function coverage(actor: { role: string }, programmeId: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const [outs, units] = await Promise.all([
    prisma.programmeOutcome.findMany({
      where: { programmeId },
      orderBy: { code: "asc" },
      take: 100,
    }),
    prisma.unit.findMany({
      where: { programmeId },
      select: { id: true, code: true, title: true },
      take: 300,
    }),
  ]);
  const maps = await prisma.programmeOutcomeMap.findMany({
    where: { outcomeId: { in: outs.map((o) => o.id) } },
    take: 3000,
  });
  return {
    outcomes: outcomeCoverage(
      outs.map((o) => ({ id: o.id, code: o.code })),
      maps,
    ),
    uncoveredOutcomes: outs
      .filter((o) => !maps.some((m) => m.outcomeId === o.id))
      .map((o) => o.code),
    unitsServingNoOutcome: units
      .filter((u) => !maps.some((m) => m.unitId === u.id))
      .map((u) => `${u.code} ${u.title}`),
  };
}
