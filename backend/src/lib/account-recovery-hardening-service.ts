// A37 IAM017 — secure account recovery, unifying the e-mail reset (IAM016) and the two-person support recovery (IAM042). After a support recovery completes: the old e-mail
// and phone are told, a 72-hour "recovery watch" starts in which privileged actions on the account are refused, and any open e-mail reset links are cancelled so a stolen
// link cannot undo the recovery. The support flow calls afterRecovery(); sign-in/actions can ask underWatch().
import { prisma } from "./prisma.js";
import { audit } from "./a35-kit.js";
import { recoveryContacts, recoveryWatchActive } from "./a37-iam-rules.js";
import { deliver } from "./delivery-core.js";
export async function afterRecovery(userId: string, requestId: string, now = new Date()) {
  const cancelled = await prisma.passwordResetToken.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: now },
  });
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, phone: true },
  });
  await deliver({
    userId,
    title: "Your account was recovered by support",
    body: `Support recovered this account after identity checks. Contacts told: ${u ? recoveryContacts(u).length : 0}. If this was not you, contact the college office immediately.`,
    category: "security",
    priority: "urgent",
    channels: ["email", "sms", "in_app"],
  }).catch(() => undefined);
  await audit(userId, "RECOVERY_WATCH_STARTED", "User", userId, {
    requestId,
    resetLinksCancelled: cancelled.count,
  });
  return { resetLinksCancelled: cancelled.count };
}
export async function underWatch(userId: string, now = new Date()) {
  const r = await prisma.recoveryRequest.findFirst({
    where: { targetUserId: userId, status: "completed" },
    orderBy: { completedAt: "desc" },
    select: { completedAt: true },
  });
  return recoveryWatchActive(r?.completedAt ?? null, now);
}
export async function watchList(actor: { role: string }, now = new Date()) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"].includes(actor.role)) return [];
  const rows = await prisma.recoveryRequest.findMany({
    where: { status: "completed", completedAt: { gt: new Date(now.getTime() - 72 * 3_600_000) } },
    select: { targetUserId: true, completedAt: true },
    take: 200,
  });
  return rows;
}
