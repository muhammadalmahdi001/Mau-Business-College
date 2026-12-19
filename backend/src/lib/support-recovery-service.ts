// A36 IAM042 — support-assisted account recovery for someone who has lost both password and e-mail access. Support staff record the four identity checks and a reason; a SECOND person with approval rights must approve (never the requester); completion sets a one-time temporary password (shown once to the approver to hand over in person or by phone), forces a change at sign-in, ends all sessions and notifies every address on file. Requests lapse after 24 hours. Every step is audited.
import bcrypt from "bcryptjs";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  RECOVERY_APPROVERS,
  RECOVERY_CHECKS,
  SUPPORT_ROLES,
  recoveryDecisionProblem,
  recoveryExpired,
  recoveryRequestProblem,
  tempPassword,
} from "./a36-iam-rules.js";
import { bcryptRounds } from "./password-policy.js";
import { deliver } from "./delivery-core.js";
import { afterRecovery } from "./account-recovery-hardening-service.js"; // A37 IAM017
import { invalidateAccountState } from "../middleware/session-guard.js";
export async function open(
  actor: { id: string; role: string },
  targetUserId: string,
  checks: Record<string, boolean>,
  reason: string,
) {
  if (!SUPPORT_ROLES.includes(actor.role))
    return fail(403, "Only support staff can open a recovery.");
  const t = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, role: true },
  });
  if (!t) return fail(404, "Account not found.");
  const bad = recoveryRequestProblem({
    checks,
    reason,
    targetRole: t.role,
    openForTarget: await prisma.recoveryRequest.count({
      where: { targetUserId, status: "pending" },
    }),
  });
  if (bad) return fail(400, bad);
  const r = await prisma.recoveryRequest.create({
    data: { targetUserId, requestedById: actor.id, checks, reason: reason.trim() },
  });
  await audit(actor.id, "RECOVERY_REQUESTED", "User", targetUserId, { id: r.id });
  return r;
}
export async function pending(actor: { role: string }, now = new Date()) {
  if (!RECOVERY_APPROVERS.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.recoveryRequest.findMany({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  return rows.map((r) => ({
    ...r,
    lapsed: recoveryExpired(r.createdAt, now),
    requiredChecks: RECOVERY_CHECKS,
  }));
}
export async function reject(actor: { id: string; role: string }, id: string, now = new Date()) {
  const r =
    (await prisma.recoveryRequest.findUnique({ where: { id } })) ?? fail(404, "Request not found.");
  const bad = recoveryDecisionProblem(r, actor.id, actor.role);
  if (bad) return fail(403, bad);
  await prisma.recoveryRequest.update({
    where: { id },
    data: { status: "rejected", approvedById: actor.id, decidedAt: now },
  });
  await audit(actor.id, "RECOVERY_REJECTED", "User", r.targetUserId, { id });
  return { rejected: true };
}
export async function approveAndComplete(
  actor: { id: string; role: string },
  id: string,
  now = new Date(),
) {
  const r =
    (await prisma.recoveryRequest.findUnique({ where: { id } })) ?? fail(404, "Request not found.");
  const bad = recoveryDecisionProblem(r, actor.id, actor.role);
  if (bad) return fail(403, bad);
  if (recoveryExpired(r.createdAt, now)) {
    await prisma.recoveryRequest.update({
      where: { id },
      data: { status: "expired", decidedAt: now },
    });
    return fail(400, "This request lapsed after 24 hours. Open a new one.");
  }
  const took = await prisma.recoveryRequest.updateMany({
    where: { id, status: "pending" },
    data: { status: "completed", approvedById: actor.id, decidedAt: now, completedAt: now },
  });
  if (!took.count) return fail(409, "Already decided.");
  const pw = tempPassword();
  await prisma.user.update({
    where: { id: r.targetUserId },
    data: {
      passwordHash: await bcrypt.hash(pw, bcryptRounds()),
      mustChangePassword: true,
      sessionsValidFrom: now,
      isActive: true,
    },
  });
  await prisma.failedLoginAttempt.deleteMany({
    where: {
      email: {
        equals: (await prisma.user.findUnique({
          where: { id: r.targetUserId },
          select: { email: true },
        }))!.email,
        mode: "insensitive",
      },
    },
  });
  await prisma.userSession.updateMany({
    where: { userId: r.targetUserId, revokedAt: null },
    data: { revokedAt: now, revokedReason: "recovery" },
  });
  invalidateAccountState(r.targetUserId);
  await audit(actor.id, "RECOVERY_COMPLETED", "User", r.targetUserId, {
    id,
    requestedBy: r.requestedById,
  });
  await deliver({
    userId: r.targetUserId,
    title: "Your account was recovered",
    body: "Support recovered your account after identity checks. If you didn't ask for this, contact the college office immediately.",
    category: "security",
    priority: "urgent",
    channels: ["email", "sms", "in_app"],
  }).catch(() => undefined);
  await afterRecovery(r.targetUserId, id, now).catch(() => undefined); // A37 IAM017
  return {
    temporaryPassword: pw,
    note: "Hand this over in person or by phone. It works once and must be changed at sign-in.",
  };
}
export async function history(actor: { role: string }, targetUserId?: string) {
  if (!RECOVERY_APPROVERS.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.recoveryRequest.findMany({
    where: targetUserId ? { targetUserId } : {},
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
