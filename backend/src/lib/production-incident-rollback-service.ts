// A41 REL020 — production incident rollback. During an incident an ICT administrator requests a rollback of the version now in production to an older deployed version (reference, reason, severity); a second person approves (a super administrator may self-approve only a critical one); the pipeline performs it; the operator ticks the four verification steps (version endpoint, smoke tests, error rate, users informed) and completes it. Completion marks the faulty release rolled back, records the target as the live production version, and every step is written to the deployment audit chain.
import { prisma } from "./prisma.js";
import {
  VERIFY_STEPS,
  incidentApprovalProblem,
  incidentProblem,
  rollbackProblem,
  verificationDone,
} from "./a41-rel-rules.js";
import { activeUsersWithRole, fail, notify, type Actor } from "./a41-kit.js";
import { mustManage, mustRead, move } from "./release-kit.js";
import { current } from "./environment-deployment-kit.js";
import { append } from "./deployment-audit-record-service.js";
export async function request(
  actor: Actor,
  o: { incidentRef: string; reason: string; severity: string; toVersion?: string },
) {
  mustManage(actor);
  const cur = await current("production");
  const bad = incidentProblem({ ...o, currentProduction: !!cur });
  if (bad) return fail(400, bad);
  const from = cur!.release!;
  const open = await prisma.incidentRollback.findFirst({
    where: { status: { in: ["requested", "approved", "executing"] } },
  });
  if (open) return fail(409, "There is already an open incident rollback.");
  const prior = await prisma.environmentDeployment.findMany({
      where: { environment: "production", status: "superseded" },
      orderBy: { requestedAt: "desc" },
      take: 20,
    }),
    target = o.toVersion
      ? await prisma.releaseRecord.findUnique({ where: { version: o.toVersion } })
      : prior.length
        ? await prisma.releaseRecord.findUnique({ where: { id: prior[0].releaseId } })
        : null;
  if (!target) return fail(409, "There is no earlier production version to return to; name one.");
  const b2 = rollbackProblem(from.version, target.version);
  if (b2) return fail(400, b2);
  const row = await prisma.incidentRollback.create({
    data: {
      releaseId: from.id,
      incidentRef: o.incidentRef.trim(),
      fromVersion: from.version,
      toVersion: target.version,
      reason: o.reason.trim(),
      severity: o.severity,
      requestedById: actor.id,
      verification: {},
    },
  });
  await append(actor.id, "INCIDENT_ROLLBACK_REQUESTED", {
    releaseId: from.id,
    environment: "production",
    detail: { incident: o.incidentRef, to: target.version, severity: o.severity },
  });
  for (const role of ["ICT_ADMIN", "SUPER_ADMIN", "PRINCIPAL"])
    for (const id of await activeUsersWithRole(role, 5))
      if (id !== actor.id)
        await notify(
          id,
          "Production rollback needs approval",
          `${o.severity} incident ${o.incidentRef}: roll back ${from.version} to ${target.version}.`,
        );
  return row;
}
export async function approve(actor: Actor, id: string) {
  const r = await prisma.incidentRollback.findUnique({ where: { id } });
  if (!r) return fail(404, "Rollback not found.");
  const bad = incidentApprovalProblem({
    requesterId: r.requestedById,
    approverId: actor.id,
    approverRole: actor.role,
    severity: r.severity,
    status: r.status,
  });
  if (bad) return fail(403, bad);
  const u = await prisma.incidentRollback.update({
    where: { id },
    data: { status: "approved", approvedById: actor.id },
  });
  await append(actor.id, "INCIDENT_ROLLBACK_APPROVED", {
    releaseId: r.releaseId,
    environment: "production",
  });
  return u;
}
export async function started(actor: Actor, id: string) {
  mustManage(actor);
  const r = await prisma.incidentRollback.findUnique({ where: { id } });
  if (!r) return fail(404, "Rollback not found.");
  if (r.status !== "approved") return fail(409, "Approve the rollback before starting it.");
  const u = await prisma.incidentRollback.update({ where: { id }, data: { status: "executing" } });
  await append(actor.id, "INCIDENT_ROLLBACK_STARTED", {
    releaseId: r.releaseId,
    environment: "production",
  });
  return u;
}
export async function verify(actor: Actor, id: string, step: string, ok: boolean) {
  mustManage(actor);
  if (!(VERIFY_STEPS as readonly string[]).includes(step))
    return fail(400, `Steps: ${VERIFY_STEPS.join(", ")}.`);
  const r = await prisma.incidentRollback.findUnique({ where: { id } });
  if (!r) return fail(404, "Rollback not found.");
  if (r.status !== "executing") return fail(409, "Start the rollback first.");
  const v = { ...(r.verification as Record<string, boolean>), [step]: ok };
  return prisma.incidentRollback.update({ where: { id }, data: { verification: v } });
}
export async function complete(actor: Actor, id: string) {
  mustManage(actor);
  const r = await prisma.incidentRollback.findUnique({ where: { id } });
  if (!r) return fail(404, "Rollback not found.");
  if (r.status !== "executing") return fail(409, "The rollback is not running.");
  if (!verificationDone(r.verification as Record<string, boolean>))
    return fail(409, `Verify all steps first (${VERIFY_STEPS.join(", ")}).`);
  const target = await prisma.releaseRecord.findUnique({ where: { version: r.toVersion } });
  if (!target) return fail(404, "Target release missing.");
  await move(actor, r.releaseId, "rolled_back", { incident: r.incidentRef });
  await prisma.environmentDeployment.updateMany({
    where: { environment: "production", status: "deployed" },
    data: { status: "superseded" },
  });
  await prisma.environmentDeployment.create({
    data: {
      environment: "production",
      releaseId: target.id,
      status: "deployed",
      checks: [] as object,
      requestedById: actor.id,
      finishedAt: new Date(),
      note: `Rollback for incident ${r.incidentRef}`,
    },
  });
  const u = await prisma.incidentRollback.update({
    where: { id },
    data: { status: "completed", completedAt: new Date() },
  });
  await append(actor.id, "INCIDENT_ROLLBACK_COMPLETED", {
    releaseId: r.releaseId,
    environment: "production",
    detail: { to: r.toVersion },
  });
  return u;
}
export async function fail_(actor: Actor, id: string, note: string) {
  mustManage(actor);
  if (note.trim().length < 10) return fail(400, "Say what went wrong.");
  const r = await prisma.incidentRollback.findUnique({ where: { id } });
  if (!r || !["approved", "executing"].includes(r.status))
    return fail(409, "Nothing to mark as failed.");
  const u = await prisma.incidentRollback.update({
    where: { id },
    data: {
      status: "failed",
      completedAt: new Date(),
      verification: { ...(r.verification as object), failureNote: note },
    },
  });
  await append(actor.id, "INCIDENT_ROLLBACK_FAILED", {
    releaseId: r.releaseId,
    environment: "production",
    detail: { note },
  });
  return u;
}
export async function list(actor: Actor) {
  mustRead(actor);
  return prisma.incidentRollback.findMany({ orderBy: { requestedAt: "desc" }, take: 30 });
}
