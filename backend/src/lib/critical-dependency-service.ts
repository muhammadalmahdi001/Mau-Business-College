// A39 BKP017 — critical dependency register. Lists outside systems the platform cannot run without (hosting, database, email, SMS, payments, identity…), what stops if each fails, the written fallback, the tier and an owner; a dependency can point at its ProcessorRecord so the privacy register and the continuity plan agree. gaps() names tier 1–2 dependencies with no fallback.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { dependenciesWithoutFallback, dependencyProblem } from "./a39-bkp-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
type D = {
  name: string;
  kind: string;
  vendor?: string;
  processorId?: string;
  impact: string;
  fallback: string;
  tier: number;
  ownerId?: string;
};
export async function save(actor: { id: string; role: string }, d: D) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = dependencyProblem(d);
  if (bad) return fail(400, bad);
  if (d.processorId && !(await prisma.processorRecord.findUnique({ where: { id: d.processorId } })))
    return fail(404, "No such processor record.");
  const data = {
    kind: d.kind,
    vendor: d.vendor ?? null,
    processorId: d.processorId ?? null,
    impact: d.impact.trim(),
    fallback: d.fallback.trim(),
    tier: d.tier,
    ownerId: d.ownerId ?? actor.id,
    active: true,
  };
  const row = await prisma.criticalDependency.upsert({
    where: { name: d.name.trim() },
    create: { name: d.name.trim(), ...data },
    update: data,
  });
  await audit(actor.id, "DR_PROCEDURE_SAVED", "CriticalDependency", row.id, { tier: d.tier });
  return row;
}
export async function retire(actor: { id: string; role: string }, id: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const d = await prisma.criticalDependency.findUnique({ where: { id } });
  if (!d) return fail(404, "No such dependency.");
  await prisma.criticalDependency.update({ where: { id }, data: { active: false } });
  await audit(actor.id, "DR_PROCEDURE_SAVED", "CriticalDependency", id, { retired: true });
  return { id, active: false };
}
export const list = async (actor: { role: string }) =>
  READ.includes(actor.role)
    ? prisma.criticalDependency.findMany({
        where: { active: true },
        orderBy: [{ tier: "asc" }, { name: "asc" }],
        take: 200,
      })
    : fail(403, "Not allowed.");
export const gaps = async (actor: { role: string }) =>
  READ.includes(actor.role)
    ? dependenciesWithoutFallback(
        await prisma.criticalDependency.findMany({ where: { active: true }, take: 500 }),
      )
    : fail(403, "Not allowed.");
export const withoutFallback = async () =>
  dependenciesWithoutFallback(
    await prisma.criticalDependency.findMany({ where: { active: true }, take: 500 }),
  );
