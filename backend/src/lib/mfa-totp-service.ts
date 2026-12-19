// A36 IAM018 — multi-factor authentication with an authenticator app (TOTP, RFC 6238). Set-up shows the secret once, the person proves it works with a first code, then receives eight single-use recovery codes. At sign-in the login route answers "code needed" and the code (or a recovery code) completes it. The secret is encrypted at rest; a used time-window can't be replayed; five wrong codes end the sign-in step. The sign-in page code box could not be exercised in a browser here.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  CHALLENGE_MAX_ATTEMPTS,
  challengeProblem,
  newRecoveryCodes,
  newTotpSecret,
  openSecret,
  otpauthUrl,
  sealSecret,
  sha256,
  useRecoveryCode,
  verifyTotp,
} from "./a36-iam-rules.js";
import { resolveJwtSecret } from "./jwt-secret.js";
import { mintToken, openSession } from "./iam-signin-core.js";
import { invalidateAccountState } from "../middleware/session-guard.js";
const sec = () => resolveJwtSecret();
const ISSUER = "MAU Business College";
export async function beginSetup(userId: string, email: string) {
  const cur = await prisma.userMfa.findUnique({ where: { userId } });
  if (cur?.confirmedAt)
    return fail(409, "Two-step sign-in is already on. Turn it off first to set it up again.");
  const secret = newTotpSecret();
  await prisma.userMfa.upsert({
    where: { userId },
    create: { userId, secretEnc: sealSecret(secret, sec()), recoveryHashes: [] },
    update: { secretEnc: sealSecret(secret, sec()), recoveryHashes: [], lastStep: null },
  });
  return {
    secret,
    otpauthUrl: otpauthUrl(ISSUER, email, secret),
    next: "Add it to your authenticator app, then confirm with the 6-digit code.",
  };
}
export async function confirmSetup(userId: string, code: string, now = Date.now()) {
  const m = await prisma.userMfa.findUnique({ where: { userId } });
  if (!m) return fail(400, "Start the set-up first.");
  if (m.confirmedAt) return fail(409, "Already on.");
  const s = openSecret(m.secretEnc, sec());
  if (!s) return fail(500, "The stored secret can't be read. Start the set-up again.");
  const step = verifyTotp(s, code.trim(), now, null);
  if (step === null)
    return fail(400, "That code isn't right. Check the time on your phone and try again.");
  const codes = newRecoveryCodes();
  await prisma.userMfa.update({
    where: { userId },
    data: { confirmedAt: new Date(now), lastStep: step, recoveryHashes: codes.map(sha256) },
  });
  await prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
  await audit(userId, "MFA_ENABLED", "User", userId);
  return {
    enabled: true,
    recoveryCodes: codes,
    note: "Keep these somewhere safe. Each works once and they won't be shown again.",
  };
}
export async function checkCode(userId: string, code: string, now = Date.now()): Promise<boolean> {
  const m = await prisma.userMfa.findUnique({ where: { userId } });
  if (!m?.confirmedAt) return false;
  const s = openSecret(m.secretEnc, sec());
  if (!s) return false;
  const c = code.trim();
  const step = verifyTotp(s, c, now, m.lastStep);
  if (step !== null) {
    const t = await prisma.userMfa.updateMany({
      where: { userId, OR: [{ lastStep: null }, { lastStep: { lt: step } }] },
      data: { lastStep: step },
    });
    return t.count > 0;
  }
  const left = useRecoveryCode((m.recoveryHashes as string[]) ?? [], c);
  if (left) {
    const t = await prisma.userMfa.updateMany({
      where: { userId, recoveryHashes: { equals: m.recoveryHashes as never } },
      data: { recoveryHashes: left },
    });
    if (t.count)
      await audit(userId, "MFA_RECOVERY_CODE_USED", "User", userId, { remaining: left.length });
    return t.count > 0;
  }
  return false;
}
/** Second step of sign-in: the challenge from the login route plus the code → the same token the login would have issued. */
export async function completeSignIn(
  challenge: string,
  code: string,
  ip?: string | null,
  ua?: string | null,
  now = new Date(),
) {
  const c = await prisma.mfaChallenge.findUnique({ where: { tokenHash: sha256(challenge) } });
  if (!c || c.kind !== "sign_in") return fail(400, "Sign in again.");
  const bad = challengeProblem(c, now);
  if (bad) return fail(400, bad);
  if (!(await checkCode(c.userId, code, now.getTime()))) {
    await prisma.mfaChallenge.update({ where: { id: c.id }, data: { attempts: { increment: 1 } } });
    return fail(
      400,
      `That code isn't right. ${Math.max(0, CHALLENGE_MAX_ATTEMPTS - c.attempts - 1)} tries left.`,
    );
  }
  const took = await prisma.mfaChallenge.updateMany({
    where: { id: c.id, usedAt: null },
    data: { usedAt: now },
  });
  if (!took.count) return fail(400, "Sign in again.");
  const u = (await prisma.user.findUnique({ where: { id: c.userId } }))!;
  await prisma.user.update({ where: { id: u.id }, data: { lastLoginAt: now } });
  const sid = await openSession(u.id, ip, ua, now);
  await audit(u.id, "LOGIN_MFA", "User", u.id);
  return {
    token: mintToken(u, sid, u.mustChangePassword),
    role: u.role,
    mustChangePassword: u.mustChangePassword,
  };
}
export async function disableMfa(userId: string, code: string) {
  if (!(await checkCode(userId, code)))
    return fail(400, "Enter a current code or a recovery code to turn this off.");
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  const { mfaEnforcement } = await import("./iam-signin-core.js");
  const { isPrivilegedRole } = await import("./a36-iam-rules.js");
  if ((await mfaEnforcement()).enforced && me && isPrivilegedRole(me.role))
    return fail(403, "Administrator accounts must keep two-step sign-in on.");
  await prisma.userMfa.deleteMany({ where: { userId } });
  await prisma.user.update({
    where: { id: userId },
    data: { mfaEnabled: false, sessionsValidFrom: new Date() },
  });
  invalidateAccountState(userId);
  await audit(userId, "MFA_DISABLED", "User", userId);
  return { enabled: false };
}
export async function mfaStatus(userId: string) {
  const m = await prisma.userMfa.findUnique({ where: { userId } });
  return {
    enabled: !!m?.confirmedAt,
    since: m?.confirmedAt ?? null,
    recoveryCodesLeft: m?.confirmedAt ? ((m.recoveryHashes as string[]) ?? []).length : 0,
  };
}
export async function regenerateRecovery(userId: string, code: string) {
  if (!(await checkCode(userId, code))) return fail(400, "Enter a current authenticator code.");
  const codes = newRecoveryCodes();
  await prisma.userMfa.update({ where: { userId }, data: { recoveryHashes: codes.map(sha256) } });
  await audit(userId, "MFA_RECOVERY_REGENERATED", "User", userId);
  return { recoveryCodes: codes };
}
