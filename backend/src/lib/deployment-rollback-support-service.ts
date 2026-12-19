// A44 DEV024 — deployment rollback support: every deploy is recorded with its migrations; a rollback names the target release, lists the migrations to undo, blocks when one cannot be undone, and marks the newer releases as rolled back.
import { prisma } from "./prisma.js";
import { semverOk, rollbackPlan } from "./a44-dev-rules.js";
import { planFor } from "./migration-rollback-planning-service.js";
import {
  fail,
  audit,
  notify,
  j,
  mustBeDev,
  activeUsersWithRole,
  asArray,
  bounded,
  type Actor,
} from "./a44-kit.js";

export async function recordRelease(
  actor: Actor,
  input: { version: string; commit?: string; migrations?: string[]; notes?: string[] },
) {
  mustBeDev(actor);
  if (!semverOk(input.version)) fail(400, "Use a version like 1.4.0.");
  if (await prisma.a44Release.findFirst({ where: { version: input.version, status: "live" } }))
    fail(409, "That version is already live.");
  const r = await prisma.a44Release.create({
    data: {
      version: input.version,
      commit: input.commit ?? null,
      migrations: j(input.migrations ?? []),
      notes: j(input.notes ?? []),
      deployedById: actor.id,
    },
  });
  await audit(actor.id, "dev.release.record", "A44Release", r.id, { version: r.version });
  return r;
}
export async function history(actor: Actor, limit = 20) {
  mustBeDev(actor);
  return prisma.a44Release.findMany({
    orderBy: { deployedAt: "desc" },
    take: bounded(limit, 20, 1, 100),
  });
}
export async function current(actor: Actor) {
  mustBeDev(actor);
  return prisma.a44Release.findFirst({
    where: { status: "live" },
    orderBy: { deployedAt: "desc" },
  });
}
async function liveChain() {
  const rows = await prisma.a44Release.findMany({
    where: { status: "live" },
    orderBy: { deployedAt: "desc" },
    take: 50,
  });
  return rows.map((r) => ({ version: r.version, migrations: asArray<string>(r.migrations) }));
}
export async function preview(actor: Actor, target: string) {
  mustBeDev(actor);
  const p = rollbackPlan(await liveChain(), target);
  if (!p.ok) return fail(404, p.reason);
  const blockers: string[] = [];
  for (const m of p.undo) {
    const pl = planFor(m);
    if (pl && !pl.reversible) blockers.push(...pl.irreversible.map((x) => `${m}: ${x}`));
  }
  return {
    target,
    releasesToRollBack: p.releases,
    migrationsToUndo: p.undo,
    blockers,
    safe: blockers.length === 0,
  };
}
export async function rollback(
  actor: Actor,
  target: string,
  reason: string,
  acceptDataLoss = false,
) {
  mustBeDev(actor);
  if (reason.trim().length < 10) fail(400, "Give a reason of at least 10 characters.");
  const p = await preview(actor, target);
  if (!p.safe && !acceptDataLoss) fail(409, `Some migrations cannot be undone: ${p.blockers[0]}`);
  await prisma.a44Release.updateMany({
    where: { version: { in: p.releasesToRollBack }, status: "live" },
    data: { status: "rolled_back", rolledBackAt: new Date(), rollbackReason: reason },
  });
  for (const u of await activeUsersWithRole("SUPER_ADMIN", 3))
    await notify(u, "Release rolled back", `Rolled back to ${target}: ${reason.slice(0, 120)}`);
  await audit(actor.id, "dev.release.rollback", "A44Release", target, {
    reason,
    undo: p.migrationsToUndo.length,
  });
  return {
    ...p,
    status: "recorded",
    next: "Run the generated rollback script, then redeploy the target version's images.",
  };
}
