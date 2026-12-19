// A41 PORT007 — evidence-to-outcome mapping. A learner links a portfolio item to a learning outcome of a unit they are enrolled in (with a short note on how it shows the outcome). The coverage view lists each unit outcome as evidenced (with item count and approved count) or still missing.
import { prisma } from "./prisma.js";
import { mapProblem } from "./a41-port-rules.js";
import { audit, fail, type Actor } from "./a41-kit.js";
import { ownItem, studentOfUser } from "./portfolio-kit.js";
async function enrolledUnits(studentId: string) {
  return (
    await prisma.enrollment.findMany({
      where: { studentId, status: { not: "withdrawn" } },
      select: { unitId: true },
      take: 100,
    })
  ).map((e) => e.unitId);
}
export async function map(actor: Actor, itemId: string, outcomeId: string, note?: string) {
  const st = await studentOfUser(actor.id);
  await ownItem(actor, itemId);
  const bad = mapProblem(note);
  if (bad) return fail(400, bad);
  const o = await prisma.learningOutcome.findUnique({ where: { id: outcomeId } });
  if (!o) return fail(404, "Outcome not found.");
  if (!(await enrolledUnits(st.id)).includes(o.unitId))
    return fail(403, "That outcome belongs to a unit you are not enrolled in.");
  const row = await prisma.portfolioOutcomeMap.upsert({
    where: { itemId_outcomeId: { itemId, outcomeId } },
    create: { itemId, outcomeId, note: note?.trim() || null, mappedById: actor.id },
    update: { note: note?.trim() || null },
  });
  await audit(actor.id, "PORTFOLIO_OUTCOME_MAPPED", "PortfolioItem", itemId, { outcomeId });
  return row;
}
export async function unmap(actor: Actor, itemId: string, outcomeId: string) {
  await ownItem(actor, itemId);
  return {
    removed:
      (await prisma.portfolioOutcomeMap.deleteMany({ where: { itemId, outcomeId } })).count > 0,
  };
}
export async function coverage(actor: Actor, unitId?: string) {
  const st = await studentOfUser(actor.id),
    units = unitId ? [unitId] : await enrolledUnits(st.id);
  const outs = await prisma.learningOutcome.findMany({
    where: { unitId: { in: units } },
    orderBy: [{ unitId: "asc" }, { code: "asc" }],
    take: 500,
  });
  const items = await prisma.portfolioItem.findMany({
    where: { studentId: st.id },
    select: { id: true, title: true, reviewStatus: true },
    take: 300,
  });
  const maps = await prisma.portfolioOutcomeMap.findMany({
    where: { itemId: { in: items.map((i) => i.id) }, outcomeId: { in: outs.map((o) => o.id) } },
  });
  const byItem = new Map(items.map((i) => [i.id, i]));
  const rows = outs.map((o) => {
    const m = maps.filter((x) => x.outcomeId === o.id),
      its = m.map((x) => byItem.get(x.itemId)!).filter(Boolean);
    return {
      outcomeId: o.id,
      unitId: o.unitId,
      code: o.code,
      description: o.description,
      evidenced: its.length > 0,
      items: its.length,
      approved: its.filter((i) => i.reviewStatus === "approved").length,
      itemTitles: its.map((i) => i.title),
    };
  });
  return {
    total: rows.length,
    evidenced: rows.filter((r) => r.evidenced).length,
    approvedCover: rows.filter((r) => r.approved > 0).length,
    rows,
  };
}
export const forItem = async (actor: Actor, itemId: string) => {
  await ownItem(actor, itemId);
  return prisma.portfolioOutcomeMap.findMany({ where: { itemId } });
};
