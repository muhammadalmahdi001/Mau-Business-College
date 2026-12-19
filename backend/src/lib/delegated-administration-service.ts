// A36 IAM041 — delegated administration. An administrator lends a delegate (say a senior ICT assistant) a short list of account actions — unlock, reset password, activate, view login history — for a limited time. Every delegated action is audited with both names, can't touch privileged accounts, and the delegator can revoke at any moment.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import {
  DELEGABLE,
  delegatedTargetProblem,
  delegationActive,
  delegationProblem,
} from "./a36-iam-rules.js";
import bcrypt from "bcryptjs";
import { bcryptRounds } from "./password-policy.js";
import { tempPassword } from "./a36-iam-rules.js";
import { invalidateAccountState } from "../middleware/session-guard.js";
export async function grant(
  actor: { id: string; role: string },
  delegateId: string,
  actions: string[],
  expiresAt: Date,
  reason?: string,
  now = new Date(),
) {
  const bad = delegationProblem(
    { delegatorRole: actor.role, delegatorId: actor.id, delegateId, actions, expiresAt },
    now,
  );
  if (bad) return fail(400, bad);
  if (
    !(await prisma.user.findFirst({
      where: { id: delegateId, isActive: true },
      select: { id: true },
    }))
  )
    return fail(404, "Delegate not found.");
  const d = await prisma.adminDelegation.create({
    data: { delegatorId: actor.id, delegateId, actions, expiresAt, reason: reason ?? null },
  });
  await audit(actor.id, "DELEGATION_GRANTED", "User", delegateId, { actions, expiresAt });
  await notify(
    delegateId,
    "Delegated access",
    `You may ${actions.join(", ").replace(/_/g, " ")} until ${expiresAt.toISOString().slice(0, 10)}.`,
  );
  return d;
}
export async function revoke(actor: { id: string; role: string }, id: string, now = new Date()) {
  const d = await prisma.adminDelegation.findUnique({ where: { id } });
  if (!d || (d.delegatorId !== actor.id && actor.role !== "SUPER_ADMIN"))
    return fail(404, "Delegation not found.");
  if (d.revokedAt) return fail(400, "Already revoked.");
  await prisma.adminDelegation.update({ where: { id }, data: { revokedAt: now } });
  await audit(actor.id, "DELEGATION_REVOKED", "User", d.delegateId);
  return { revoked: true };
}
export async function mine(userId: string, now = new Date()) {
  const rows = await prisma.adminDelegation.findMany({
    where: { OR: [{ delegateId: userId }, { delegatorId: userId }] },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((d) => ({
    ...d,
    active: !d.revokedAt && d.expiresAt > now,
    direction: d.delegateId === userId ? "received" : "given",
  }));
}
async function allowed(actor: { id: string; role: string }, action: string, now: Date) {
  const ds = await prisma.adminDelegation.findMany({
    where: { delegateId: actor.id, revokedAt: null, expiresAt: { gt: now } },
  });
  const d = ds.find((x) => delegationActive({ ...x, actions: x.actions as string[] }, action, now));
  if (!d) return fail(403, "You have no delegated permission for that.");
  return d;
}
export async function act(
  actor: { id: string; role: string },
  action: string,
  targetId: string,
  now = new Date(),
) {
  if (!(DELEGABLE as readonly string[]).includes(action))
    return fail(400, "That action can't be delegated.");
  const d = await allowed(actor, action, now);
  const t =
    (await prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true, role: true, email: true },
    })) ?? fail(404, "Account not found.");
  const bad = delegatedTargetProblem(t.role, targetId, actor.id);
  if (bad) return fail(403, bad);
  let result: Record<string, unknown> = {};
  if (action === "unlock_account") {
    await prisma.failedLoginAttempt.deleteMany({
      where: { email: { equals: t.email, mode: "insensitive" } },
    });
    result = { unlocked: true };
  } else if (action === "activate_account") {
    if (await prisma.accountArchive.findFirst({ where: { userId: targetId, restoredAt: null } }))
      return fail(400, "Archived accounts must be restored by the registry.");
    await prisma.user.update({ where: { id: targetId }, data: { isActive: true } });
    invalidateAccountState(targetId);
    result = { active: true };
  } else if (action === "reset_password") {
    const pw = tempPassword();
    await prisma.user.update({
      where: { id: targetId },
      data: {
        passwordHash: await bcrypt.hash(pw, bcryptRounds()),
        mustChangePassword: true,
        sessionsValidFrom: now,
      },
    });
    invalidateAccountState(targetId);
    result = {
      temporaryPassword: pw,
      note: "Give it to the person in person or by phone. They must change it at sign-in.",
    };
  } else if (action === "view_login_history") {
    result = {
      events: await prisma.securityEvent.findMany({
        where: { userId: targetId },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { kind: true, createdAt: true, deviceLabel: true, flags: true },
      }),
    };
  }
  await audit(actor.id, `DELEGATED_${action.toUpperCase()}`, "User", targetId, {
    delegationId: d.id,
    delegator: d.delegatorId,
  });
  await notify(
    d.delegatorId,
    "Delegated action used",
    `${action.replace(/_/g, " ")} was done on an account under your delegation.`,
  );
  return result;
}
