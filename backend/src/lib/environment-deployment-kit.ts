// A41 REL002/REL003 — shared gate-and-record logic for deploying a release to an environment. `request` gathers the real facts (release state, notes, previous environment deployed and smoke-tested, missing secrets, destructive migrations pending, open failure, active maintenance), evaluates the gate, and stores the attempt with each check. The actual rollout is run by the build pipeline; `finish` records its outcome and moves the release to "deployed" when production succeeds.
import { prisma } from "./prisma.js";
import { deployGate, gatesPass, type GateFacts } from "./a41-rel-rules.js";
import { fail, type Actor } from "./a41-kit.js";
import { mustManage, mustRead, releaseOf, move } from "./release-kit.js";
import { append } from "./deployment-audit-record-service.js";
import { missingFor } from "./environment-secret-register-service.js";
import { destructivePending } from "./database-migration-deployment-service.js";
const PREV: Record<string, string | null> = { test: null, staging: "test", production: "staging" };
export async function facts(
  environment: string,
  releaseId: string,
  now = new Date(),
): Promise<GateFacts> {
  const r = await releaseOf(releaseId),
    prev = PREV[environment],
    [notes, prevDep, prevSmoke, open, maint] = await Promise.all([
      prisma.releaseNoteEntry.count({ where: { releaseId } }),
      prev
        ? prisma.environmentDeployment.findFirst({
            where: { releaseId, environment: prev, status: "deployed" },
          })
        : Promise.resolve(null),
      prev
        ? prisma.smokeTestRun.findFirst({ where: { releaseId, environment: prev, passed: true } })
        : Promise.resolve(null),
      prisma.environmentDeployment.findFirst({
        where: { environment, status: "failed" },
        orderBy: { requestedAt: "desc" },
      }),
      prisma.maintenanceWindow.findFirst({
        where: { active: true, startsAt: { lte: now }, endsAt: { gte: now } },
      }),
    ]);
  const laterOk = open
    ? !!(await prisma.environmentDeployment.findFirst({
        where: { environment, status: "deployed", requestedAt: { gt: open.requestedAt } },
      }))
    : true;
  return {
    releaseState: r.status,
    previousDeployed: !prev || !!prevDep,
    previousSmokePassed: !prev || !!prevSmoke,
    missingSecrets: await missingFor(environment),
    pendingDestructiveMigrations: await destructivePending().catch(() => 0),
    openFailure: !!open && !laterOk,
    maintenanceActive: !!maint,
    notesWritten: notes > 0,
  };
}
export async function request(actor: Actor, environment: string, releaseId: string, note?: string) {
  mustManage(actor);
  const f = await facts(environment, releaseId),
    checks = deployGate(environment, f),
    ok = gatesPass(checks);
  const row = await prisma.environmentDeployment.create({
    data: {
      environment,
      releaseId,
      status: ok ? "ready" : "checks_failed",
      checks: checks as object,
      requestedById: actor.id,
      note: note ?? null,
      ...(ok ? {} : { finishedAt: new Date() }),
    },
  });
  await append(actor.id, ok ? "DEPLOY_REQUESTED" : "DEPLOY_BLOCKED", {
    releaseId,
    environment,
    detail: { failed: checks.filter((c) => !c.ok).map((c) => c.name) },
  });
  return { id: row.id, environment, status: row.status, checks };
}
export async function finish(
  actor: Actor,
  id: string,
  outcome: "succeeded" | "failed",
  note?: string,
) {
  mustManage(actor);
  const d = await prisma.environmentDeployment.findUnique({ where: { id } });
  if (!d) return fail(404, "Deployment not found.");
  if (d.status !== "ready")
    return fail(409, `A ${d.status.replace("_", " ")} deployment cannot be finished.`);
  if (outcome === "failed" && (note ?? "").trim().length < 10)
    return fail(400, "Say what failed (at least 10 characters).");
  const u = await prisma.environmentDeployment.update({
    where: { id },
    data: {
      status: outcome === "succeeded" ? "deployed" : "failed",
      finishedAt: new Date(),
      note: note ?? d.note,
    },
  });
  if (outcome === "succeeded")
    await prisma.environmentDeployment.updateMany({
      where: { environment: d.environment, status: "deployed", id: { not: id } },
      data: { status: "superseded" },
    });
  await append(actor.id, outcome === "succeeded" ? "DEPLOY_SUCCEEDED" : "DEPLOY_FAILED", {
    releaseId: d.releaseId,
    environment: d.environment,
    detail: { note: note ?? null },
  });
  if (outcome === "succeeded" && d.environment === "production")
    await move(actor, d.releaseId, "deployed", { environment: "production" });
  return u;
}
export async function history(actor: Actor, environment: string) {
  mustRead(actor);
  return prisma.environmentDeployment.findMany({
    where: { environment },
    orderBy: { requestedAt: "desc" },
    take: 30,
  });
}
export async function current(environment: string) {
  const d = await prisma.environmentDeployment.findFirst({
    where: { environment, status: "deployed" },
    orderBy: { requestedAt: "desc" },
  });
  return d
    ? {
        deployment: d,
        release: await prisma.releaseRecord.findUnique({ where: { id: d.releaseId } }),
      }
    : null;
}
