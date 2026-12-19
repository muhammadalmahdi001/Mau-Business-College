// A44 EXTN007 — extension removal workflow: shows what removal will do and which other extensions depend on it, requires the key to be typed to confirm, wipes its settings and permissions, and keeps the audit trail.
import { prisma } from "./prisma.js";
import { removalPlan, type Manifest } from "./a44-extn-rules.js";
import { fail, audit, j, mustBeAdmin, asObj, type Actor } from "./a44-kit.js";
import { record } from "./extension-audit-history-service.js";

async function dependents(key: string) {
  const all = await prisma.a44Extension.findMany({
    where: { status: { not: "removed" }, key: { not: key } },
    take: 300,
  });
  return all
    .filter((e) => ((e.manifest as unknown as Manifest).requires?.extensions ?? []).includes(key))
    .map((e) => e.key);
}
export async function plan(actor: Actor, key: string) {
  mustBeAdmin(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  return {
    key,
    status: e.status,
    ...removalPlan(key, await dependents(key), Object.keys(asObj(e.config)).length),
  };
}
export async function remove(actor: Actor, key: string, confirmKey: string, reason: string) {
  mustBeAdmin(actor);
  if (confirmKey !== key) fail(400, "Type the extension key exactly to confirm.");
  if (reason.trim().length < 5) fail(400, "Give a reason.");
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  if (e.status === "removed") fail(409, "Already removed.");
  const p = removalPlan(key, await dependents(key), Object.keys(asObj(e.config)).length);
  if (p.blocked) fail(409, p.blockers[0]);
  await prisma.a44Extension.update({
    where: { key },
    data: { status: "removed", removedAt: new Date(), config: j({}), permissions: j([]) },
  });
  await record(key, "remove", actor.id, { reason, steps: p.steps.length });
  await audit(actor.id, "extn.remove", "A44Extension", e.id, { reason });
  return { key, status: "removed", steps: p.steps };
}
export async function removed(actor: Actor) {
  mustBeAdmin(actor);
  return prisma.a44Extension.findMany({
    where: { status: "removed" },
    orderBy: { removedAt: "desc" },
    take: 100,
    select: { key: true, name: true, version: true, removedAt: true },
  });
}
