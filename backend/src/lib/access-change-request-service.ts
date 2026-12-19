// A32 ACL021 — permission changes (extend, upgrade, downgrade, revoke) go through a request and a different person's decision.
import { prisma } from "./prisma.js";
import {
  changeDecisionProblem,
  changePatch,
  changeRequestProblem,
  upgradeNeedsFullApproval,
} from "./access-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function requestChange(
  input: {
    grantId: string;
    kind: string;
    newPermission?: string | null;
    newExpiresAt?: Date | null;
    reason: string;
  },
  actorId: string,
) {
  const g = await prisma.accessGrant.findUnique({ where: { id: input.grantId } });
  if (!g) return fail(404, "Grant not found.");
  const bad = changeRequestProblem(input, g);
  if (bad) fail(400, bad);
  if (
    await prisma.accessChangeRequest.findFirst({
      where: { grantId: input.grantId, status: "pending" },
      select: { id: true },
    })
  )
    fail(409, "A change to this access is already waiting for a decision.");
  const row = await prisma.accessChangeRequest.create({
    data: {
      grantId: input.grantId,
      kind: input.kind,
      newPermission: input.newPermission ?? null,
      newExpiresAt: input.newExpiresAt ?? null,
      reason: input.reason.trim(),
      requestedById: actorId,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ACCESS_CHANGE_REQUESTED",
      entityType: "AccessChangeRequest",
      entityId: row.id,
      metadata: { kind: input.kind },
    },
  });
  return row;
}
export async function decideChange(
  id: string,
  approve: boolean,
  note: string | null,
  actor: { id: string; role: string },
) {
  const r = await prisma.accessChangeRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const g = await prisma.accessGrant.findUnique({ where: { id: r.grantId } });
  if (!g) return fail(404, "The access no longer exists.");
  const bad = changeDecisionProblem(r, g.userId, actor.id, approve, note);
  if (bad) fail(409, bad);
  if (
    approve &&
    r.kind === "upgrade" &&
    upgradeNeedsFullApproval(g.scopeType, r.newPermission) &&
    !["SUPER_ADMIN", "PRINCIPAL"].includes(actor.role)
  )
    fail(403, "Only a super administrator or the principal can approve this upgrade.");
  if (approve)
    await prisma.accessGrant.update({ where: { id: g.id }, data: changePatch(r, new Date()) });
  const row = await prisma.accessChangeRequest.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      decisionNote: note?.trim() || null,
      decidedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: approve ? "ACCESS_CHANGE_APPROVED" : "ACCESS_CHANGE_REFUSED",
      entityType: "AccessChangeRequest",
      entityId: id,
      metadata: { kind: r.kind, grantId: r.grantId },
    },
  });
  await prisma.notification.create({
    data: {
      userId: g.userId,
      channel: "in_app",
      title: approve ? "Your access was changed" : "An access change was refused",
      body: `${r.kind} request ${approve ? "approved" : "refused"}.`,
      sentAt: new Date(),
    },
  });
  return row;
}
export async function listChanges(status?: string) {
  return prisma.accessChangeRequest.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
