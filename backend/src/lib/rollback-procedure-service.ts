// A41 REL010 — rollback procedures. For a release, builds a written rollback plan to an older version: which build to redeploy, which migrations came in since (read from the migration folders listed on the releases in between) and whether any of them changed or removed existing data, in which case the plan stops and says the database must be restored from backup. Plans can be marked as rehearsed; a production release with no rehearsed plan is flagged.
import { prisma } from "./prisma.js";
import {
  cmpVersion,
  destructiveStatements,
  parseVersion,
  rollbackPlan,
  rollbackProblem,
} from "./a41-rel-rules.js";
import { fail, type Actor } from "./a41-kit.js";
import { mustManage, mustRead, releaseOf } from "./release-kit.js";
import { sqlOf } from "./database-migration-deployment-service.js";
import { append } from "./deployment-audit-record-service.js";
export async function build(actor: Actor, releaseId: string, targetVersion?: string) {
  mustManage(actor);
  const r = await releaseOf(releaseId),
    all = (
      await prisma.releaseRecord.findMany({
        where: { status: { in: ["deployed", "rolled_back", "approved"] } },
        take: 500,
      })
    )
      .filter((x) => parseVersion(x.version))
      .sort((a, b) => cmpVersion(parseVersion(b.version)!, parseVersion(a.version)!));
  const target =
    targetVersion ??
    all.find(
      (x) =>
        cmpVersion(parseVersion(x.version)!, parseVersion(r.version)!) < 0 &&
        x.status === "deployed",
    )?.version;
  if (!target) return fail(409, "There is no earlier deployed version to roll back to; name one.");
  const bad = rollbackProblem(r.version, target);
  if (bad) return fail(400, bad);
  const since = all
      .filter(
        (x) =>
          cmpVersion(parseVersion(x.version)!, parseVersion(target)!) > 0 &&
          cmpVersion(parseVersion(x.version)!, parseVersion(r.version)!) <= 0,
      )
      .flatMap((x) => (x.migrationNames as string[]) ?? []),
    plan = rollbackPlan({
      from: r.version,
      to: target,
      migrationsSince: [...new Set(since)].map((name) => ({
        name,
        destructive: destructiveStatements(sqlOf(name)).length > 0,
      })),
    });
  const row = await prisma.rollbackPlan.create({
    data: {
      releaseId,
      targetVersion: target,
      steps: plan.steps as object,
      databaseSafe: plan.databaseSafe,
      risk: plan.risk,
      createdById: actor.id,
    },
  });
  await append(actor.id, "ROLLBACK_PLAN_BUILT", { releaseId, detail: { target, risk: plan.risk } });
  return row;
}
export async function rehearsed(actor: Actor, planId: string) {
  mustManage(actor);
  const p = await prisma.rollbackPlan.findUnique({ where: { id: planId } });
  if (!p) return fail(404, "Plan not found.");
  const u = await prisma.rollbackPlan.update({
    where: { id: planId },
    data: { rehearsedAt: new Date() },
  });
  await append(actor.id, "ROLLBACK_REHEARSED", { releaseId: p.releaseId });
  return u;
}
export async function forRelease(actor: Actor, releaseId: string) {
  mustRead(actor);
  const plans = await prisma.rollbackPlan.findMany({
    where: { releaseId },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  return {
    plans,
    hasRehearsedPlan: plans.some((p) => !!p.rehearsedAt),
    warning: plans.some((p) => p.rehearsedAt)
      ? undefined
      : "No rehearsed rollback plan for this release.",
  };
}
