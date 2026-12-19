// A37 IAM016 — secure password reset (hardening of the e-mail reset flow in routes/auth.ts, which already hashes tokens, expires them in 30 minutes, kills sibling links and
// answers uniformly). Added: a per-network request cap, refusal while a support recovery is open, a required second factor when the account has MFA, stale-link rejection
// after an e-mail change, and — after a successful reset — every session ended and a "your password was changed" notice sent to the e-mail and phone on file.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  resetBlockedByRecovery,
  resetEmailStale,
  resetIpProblem,
  resetNeedsSecondFactor,
} from "./a37-iam-rules.js";
import { checkCode as verifyMfaCode } from "./mfa-totp-service.js";
import { deliver } from "./delivery-core.js";
/** Before a link is issued. Returns a problem string, or null when a link may be issued. Never reveals whether the e-mail exists. */
export async function beforeIssue(
  userId: string | null,
  ip: string | undefined,
  now = new Date(),
): Promise<string | null> {
  if (ip) {
    const n = await prisma.passwordResetToken.count({
      where: { requestIp: ip, createdAt: { gt: new Date(now.getTime() - 3_600_000) } },
    });
    const p = resetIpProblem(n);
    if (p) return p;
  }
  if (userId) {
    const p = resetBlockedByRecovery(
      await prisma.recoveryRequest.count({ where: { targetUserId: userId, status: "pending" } }),
    );
    if (p) return p;
  }
  return null;
}
/** Before the new password is accepted. Throws {status} when the reset must not go ahead. */
export async function beforeReset(
  userId: string,
  tokenCreatedAt: Date,
  secondFactor: string | undefined,
) {
  const mfa = await prisma.userMfa.findUnique({ where: { userId }, select: { confirmedAt: true } });
  const ev = await prisma.emailVerification.findFirst({
    where: { userId, usedAt: { not: null } },
    orderBy: { usedAt: "desc" },
    select: { usedAt: true, createdAt: true },
  });
  if (
    resetEmailStale(tokenCreatedAt, ev?.usedAt && ev.createdAt > tokenCreatedAt ? ev.usedAt : null)
  )
    return fail(400, "This link was issued before your e-mail address changed. Request a new one.");
  if (resetNeedsSecondFactor({ mfaConfirmed: !!mfa?.confirmedAt })) {
    if (!secondFactor)
      return fail(401, "Enter the code from your authenticator app to reset this password.");
    if (!(await verifyMfaCode(userId, secondFactor))) return fail(401, "That code is not right.");
  }
}
export async function afterReset(userId: string, ip: string | undefined, now = new Date()) {
  const live = await prisma.userSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now, revokedReason: "password_reset" },
  });
  await audit(userId, "PASSWORD_RESET_HARDENED", "User", userId, {
    sessionsEnded: live.count,
    ip: ip ?? null,
  });
  await deliver({
    userId,
    title: "Your password was changed",
    body: "Your password was reset and every device was signed out. If this was not you, contact the college office immediately.",
    category: "security",
    priority: "urgent",
    channels: ["email", "sms", "in_app"],
  }).catch(() => undefined);
  return { sessionsEnded: live.count };
}
