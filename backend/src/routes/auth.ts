import { raiseCritical } from "../lib/b12-service.js";
import { notifyLockedByEmail } from "../lib/access-restriction-notification-service.js"; // A35 COM019
import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { createHash, randomBytes } from "node:crypto";
import { JWT_SECRET, requireAuth, AuthedRequest } from "../middleware/auth.js";
import { lockoutStatus, throttlePolicy } from "../lib/login-throttle.js";
import { validatePassword, bcryptRounds } from "../lib/password-policy.js";
import { logger, securityEvent } from "../lib/logger.js";
import { dispatchNotification } from "../lib/notify.js";
import { primaryOrigin } from "../lib/cors-origins.js";
import { loginIdentityWhere } from "../lib/login-identity.js";
import { getSetting } from "../lib/settings.js";
import { invalidateAccountState } from "../middleware/session-guard.js";
import { signInGate, openSession, mintToken, sidOf } from "../lib/iam-signin-core.js"; // A36 IAM
import { noticeAfterFailure, noticeAfterLogin } from "../lib/login-notification-service.js";
import { mustChangeForAge } from "../lib/password-policy-config-service.js";
import { recordCredentialEvent, recordLogin } from "../lib/security-events-service.js"; // A31 IAM024/025/038

export const authRouter = Router();

// A15 (SEC016): an unknown or inactive account used to answer immediately while a real one waited for bcrypt, so response
// time told an attacker which emails exist. Both paths now pay one bcrypt comparison against this throw-away hash.
const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString("hex"), 10);

// KSEC-028 — configurable session lifetime (default 12 h, as before).
function sessionTtlSeconds(): number {
  const m = Number(process.env.SESSION_TTL_MINUTES);
  return (Number.isInteger(m) && m > 0 ? m : 720) * 60;
}

import { gate as abuseGate } from "../lib/abuse-challenge-service.js"; // A37 IAM028
import {
  beforeIssue as resetBeforeIssue,
  beforeReset as resetBeforeReset,
  afterReset as resetAfterReset,
} from "../lib/password-reset-hardening-service.js"; // A37 IAM016
import { enqueue as enqueueLogout } from "../lib/logout-fanout-service.js"; // A37 IAM029
const loginSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1),
  abuse: z.object({ id: z.string().max(60), solution: z.string().max(40) }).optional(), // A37 IAM028 proof-of-work answer
});

authRouter.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Enter a valid email and password." });
  }
  const email = parsed.data.email.trim();
  const { password } = parsed.data;

  const user = await prisma.user.findFirst({ where: loginIdentityWhere(email) });
  {
    const ch = await abuseGate(email, req.ip, parsed.data.abuse).catch(() => null);
    if (ch) return res.status(429).json(ch);
  } // A37 IAM028: puzzle after repeated failures (switch off by default)

  // KSEC-005 / KFX-009 — brute-force lockout, per account AND per IP, from the shared
  // FailedLoginAttempt table (holds across restarts and API instances). Attempts rejected *because*
  // locked are recorded as "locked" and not counted, so hammering cannot extend the lock. A successful
  // login (lastLoginAt) resets the account's count. Unknown emails are throttled identically, so the
  // response never reveals whether an account exists.
  const policy = throttlePolicy();
  const now = new Date();
  const windowStart = new Date(now.getTime() - policy.windowMinutes * 60_000);
  const acctSince =
    user?.lastLoginAt && user.lastLoginAt > windowStart ? user.lastLoginAt : windowStart;
  const [acctFails, ipFails] = await Promise.all([
    prisma.failedLoginAttempt.findMany({
      where: {
        email: { equals: email, mode: "insensitive" },
        attemptedAt: { gt: acctSince },
        reason: { not: "locked" },
      },
      select: { attemptedAt: true },
      take: policy.maxFailures + 50,
    }),
    req.ip
      ? prisma.failedLoginAttempt.findMany({
          where: { ipAddress: req.ip, attemptedAt: { gt: windowStart }, reason: { not: "locked" } },
          select: { attemptedAt: true },
          take: policy.ipMaxFailures + 50,
        })
      : Promise.resolve([] as { attemptedAt: Date }[]),
  ]);
  const acctLock = lockoutStatus(
    acctFails.map((a) => a.attemptedAt),
    now,
    policy.maxFailures,
    policy.windowMinutes,
  );
  const ipLock = lockoutStatus(
    ipFails.map((a) => a.attemptedAt),
    now,
    policy.ipMaxFailures,
    policy.windowMinutes,
  );
  const lock = acctLock.locked ? acctLock : ipLock;
  if (lock.locked) {
    await prisma.failedLoginAttempt.create({
      data: { email, ipAddress: req.ip, reason: "locked" },
    });
    if (acctLock.locked) void notifyLockedByEmail(email);
    if (acctLock.locked)
      void raiseCritical(
        "account-locked",
        "An account was locked",
        `Repeated failed sign-ins locked ${email}.`,
      ); // B12 NTF-007 // A35 COM019: the owner hears about it (once per six hours)
    securityEvent("login_locked", {
      email,
      ip: req.ip,
      scope: acctLock.locked ? "account" : "ip",
      retryAfterSeconds: lock.retryAfterSeconds,
    });
    res.setHeader("Retry-After", String(lock.retryAfterSeconds));
    return res.status(429).json({
      message: `Too many failed sign-in attempts. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minute(s).`,
      code: "LOGIN_LOCKED",
      retryAfterSeconds: lock.retryAfterSeconds,
    });
  }

  if (!user || !user.isActive) {
    await bcrypt.compare(password, DUMMY_HASH);
    await prisma.failedLoginAttempt.create({
      data: { email, ipAddress: req.ip, reason: !user ? "no_such_user" : "inactive_user" },
    });
    return res.status(401).json({ message: "Incorrect email or password." });
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    await prisma.failedLoginAttempt.create({
      data: { email, ipAddress: req.ip, reason: "wrong_password" },
    });
    await recordLogin(user.id, false, req.ip, req.get("user-agent")); // A31 IAM024
    void noticeAfterFailure(user.id); // A36 IAM039
    return res.status(401).json({ message: "Incorrect email or password." });
  }
  // A36 IAM — the password is right; now the college's gates: temporary-account end, archive, verified e-mail, MFA.
  const gate = await signInGate(user, now);
  if (gate.kind === "block")
    return res.status(gate.status).json({ message: gate.message, code: gate.code });
  if (gate.kind === "mfa")
    return res
      .status(202)
      .json({
        mfaRequired: true,
        challenge: gate.challenge,
        message: "Enter the code from your authenticator app.",
      });
  if (gate.kind === "setup")
    return res
      .status(202)
      .json({
        mfaSetupRequired: true,
        challenge: gate.challenge,
        message: "Administrator accounts must set up two-step sign-in before continuing.",
      });
  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  await recordLogin(user.id, true, req.ip, req.get("user-agent")); // A31 IAM024/025
  void noticeAfterLogin(user.id); // A36 IAM039
  const sid = await openSession(user.id, req.ip, req.get("user-agent")); // A36 IAM021
  const mustChange = user.mustChangePassword || (await mustChangeForAge(user.id)); // A36 IAM037
  const token = mintToken(user, sid, mustChange);

  await prisma.auditLog.create({
    data: {
      userId: user.id,
      action: "LOGIN",
      entityType: "User",
      entityId: user.id,
      metadata: { ip: req.ip ?? null }, // A15 (SEC024): where the sign-in came from
    },
  });
  logger.info("login_success", { userId: user.id, role: user.role, ip: req.ip });

  res.json({
    token,
    role: user.role,
    mustChangePassword: mustChange,
    mfaGraceDaysLeft: gate.mfaGraceDays,
  });
});

// ---------------------------------------------------------------------------
// KFX-004 / KSEC-023 — password recovery. There was no reset flow at all (imported users even carry an
// empty hash with the comment "would need reset flow"). Tokens: 256-bit random, only the SHA-256 is
// stored, 30-minute expiry, single use (claimed with a conditional UPDATE so two concurrent submits
// cannot both succeed), and the response never reveals whether an email is registered.
// ---------------------------------------------------------------------------
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const RESET_TTL_MS = 30 * 60_000;
const GENERIC_RESET_REPLY = { message: "If that email is registered, a reset link has been sent." };

authRouter.post("/forgot-password", async (req, res) => {
  const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Enter a valid email address." });
  const user = await prisma.user.findFirst({
    where: { email: { equals: parsed.data.email.trim(), mode: "insensitive" } },
  }); // same matching as sign-in
  {
    const ipBlock = await resetBeforeIssue(null, req.ip).catch(() => null);
    if (ipBlock) return res.status(429).json({ message: ipBlock });
  } // A37 IAM016
  if (user?.isActive && !(await resetBeforeIssue(user.id, undefined).catch(() => null))) {
    // A37 IAM016: silently skipped while a support recovery is open
    const recent = await prisma.passwordResetToken.count({
      where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 3_600_000) } },
    });
    if (recent < 3) {
      const token = randomBytes(32).toString("base64url");
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + RESET_TTL_MS),
          requestIp: req.ip,
        },
      });
      const link = `${primaryOrigin(process.env.FRONTEND_ORIGIN)}/forgot-password?token=${token}`;
      await dispatchNotification({
        channel: "email",
        to: user.email,
        title: `Reset your ${(await getSetting("branding").catch(() => ({ institutionName: "MAU Business College" }))).institutionName} password`,
        body: `Use this link within 30 minutes to choose a new password:\n${link}\n\nIf you did not ask for this, ignore this email — your password is unchanged.`,
      }).catch(() => undefined); // delivery failure must not change the (deliberately uniform) response
      securityEvent("password_reset_requested", { userId: user.id, ip: req.ip });
    }
  }
  res.json(GENERIC_RESET_REPLY);
});

authRouter.post("/reset-password", async (req, res) => {
  const parsed = z
    .object({
      token: z.string().min(20).max(200),
      password: z.string().min(1).max(200),
      secondFactor: z.string().max(40).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Invalid request." });
  const bad = {
    message: "This reset link is invalid or has expired. Request a new one.",
    code: "RESET_TOKEN_INVALID",
  };

  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: sha256(parsed.data.token) },
    include: { user: true },
  });
  if (!row || row.usedAt || row.expiresAt < new Date() || !row.user.isActive)
    return res.status(400).json(bad);

  const policyCheck = validatePassword(parsed.data.password, { email: row.user.email });
  if (!policyCheck.ok)
    return res
      .status(400)
      .json({
        message: policyCheck.problems.join(" "),
        code: "WEAK_PASSWORD",
        issues: policyCheck.problems,
      });

  try {
    await resetBeforeReset(row.userId, row.createdAt, parsed.data.secondFactor);
  } catch (e) {
    // A37 IAM016: MFA accounts must prove the second factor
    const st = (e as { status?: number }).status ?? 400;
    return res
      .status(st)
      .json({
        message: (e as Error).message,
        code: st === 401 ? "SECOND_FACTOR_REQUIRED" : "RESET_REFUSED",
      });
  }
  const passwordHash = await bcrypt.hash(parsed.data.password, bcryptRounds());
  const claimed = await prisma.$transaction(async (tx) => {
    const c = await tx.passwordResetToken.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (c.count !== 1) return false; // lost the race — token already spent
    await tx.user.update({
      where: { id: row.userId },
      data: { passwordHash, mustChangePassword: false, sessionsValidFrom: new Date() },
    }); // old tokens die with the old password
    await tx.passwordResetToken.updateMany({
      where: { userId: row.userId, usedAt: null },
      data: { usedAt: new Date() },
    }); // kill sibling links
    await tx.failedLoginAttempt.deleteMany({
      where: { email: { equals: row.user.email, mode: "insensitive" } },
    }); // lift any lockout
    await tx.auditLog.create({
      data: {
        userId: row.userId,
        action: "PASSWORD_RESET",
        entityType: "User",
        entityId: row.userId,
      },
    });
    return true;
  });
  if (!claimed) return res.status(400).json(bad);
  invalidateAccountState(row.userId);
  securityEvent("password_reset_completed", { userId: row.userId, ip: req.ip });
  await recordCredentialEvent(row.userId, "password_reset", req.ip); // A31 IAM038
  await resetAfterReset(row.userId, req.ip).catch(() => undefined); // A37 IAM016: sessions ended, owner told
  res.json({ message: "Password updated. You can now sign in." });
});

authRouter.post("/change-password", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({ currentPassword: z.string().min(1), newPassword: z.string().min(1).max(200) })
    .safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ message: "Enter your current and new password." });
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user || !(await bcrypt.compare(parsed.data.currentPassword, user.passwordHash))) {
    securityEvent("change_password_bad_current", { userId: req.user!.id, ip: req.ip });
    return res
      .status(403)
      .json({ message: "Your current password is incorrect.", code: "BAD_CURRENT_PASSWORD" });
  }
  const check = validatePassword(parsed.data.newPassword, { email: user.email });
  if (!check.ok)
    return res
      .status(400)
      .json({ message: check.problems.join(" "), code: "WEAK_PASSWORD", issues: check.problems });
  if (await bcrypt.compare(parsed.data.newPassword, user.passwordHash))
    return res
      .status(400)
      .json({ message: "Choose a password you have not used before.", code: "PASSWORD_REUSED" });
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await bcrypt.hash(parsed.data.newPassword, bcryptRounds()),
        mustChangePassword: false,
        sessionsValidFrom: new Date(),
      },
    }),
    prisma.auditLog.create({
      data: { userId: user.id, action: "PASSWORD_CHANGED", entityType: "User", entityId: user.id },
    }),
  ]);
  invalidateAccountState(user.id);
  await recordCredentialEvent(user.id, "password_changed", req.ip); // A31 IAM038
  const token = mintToken(user, await openSession(user.id, req.ip, req.get("user-agent")), false); // A36 IAM021
  res.json({ message: "Password changed.", token, role: user.role });
});
// A4 (IAM012) — sign-out. Tokens are stateless, so a plain sign-out records the event and the client drops its token;
// "everywhere" sets sessionsValidFrom, which the session guard enforces on every device within AUTH_REVALIDATE_TTL_SECONDS (30 s default).
authRouter.post("/logout", requireAuth, async (req: AuthedRequest, res) => {
  await prisma.auditLog.create({
    data: { userId: req.user!.id, action: "LOGOUT", entityType: "User", entityId: req.user!.id },
  });
  void enqueueLogout(req.user!.id, sidOf(req.headers.authorization)); // A37 IAM029: integrated apps are told
  res.json({ message: "Signed out." });
});

authRouter.post("/logout-all", requireAuth, async (req: AuthedRequest, res) => {
  await prisma.$transaction([
    prisma.user.update({ where: { id: req.user!.id }, data: { sessionsValidFrom: new Date() } }),
    prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: "LOGOUT_ALL_SESSIONS",
        entityType: "User",
        entityId: req.user!.id,
      },
    }),
  ]);
  invalidateAccountState(req.user!.id);
  void enqueueLogout(req.user!.id, null); // A37 IAM029
  securityEvent("logout_all_sessions", { userId: req.user!.id, ip: req.ip });
  await recordCredentialEvent(req.user!.id, "sessions_revoked", req.ip, req.user!.id); // A31 IAM023
  res.json({ message: "Signed out on every device." });
});
