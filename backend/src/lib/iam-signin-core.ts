// A36 IAM — shared by the identity services and called by the OLD login route: settings, session opening, token minting and the sign-in gate (temp-account expiry, archived, email verification, MFA / admin MFA enforcement).
import jwt from "jsonwebtoken";
import { JWT_SIGN_CLAIMS } from "./jwt-claims.js";
import { prisma } from "./prisma.js";
import { JWT_SECRET } from "../middleware/auth.js";
import {
  DEFAULT_MAX_SESSIONS,
  CHALLENGE_TTL_MS,
  loginGate,
  mfaGate,
  newToken,
  sessionsToRevoke,
  sha256,
  graceLeftDays,
  type MfaEnforcement,
} from "./a36-iam-rules.js";
import { deviceLabel } from "./security-events-rules.js";
export async function readSetting<T = unknown>(key: string, fallback: T): Promise<T> {
  const r = await prisma.systemSetting.findUnique({ where: { key } }).catch(() => null);
  return (r?.value as T) ?? fallback;
}
export const writeSetting = async (key: string, value: unknown, by: string) =>
  (await import("./setting-change-service.js")).record(by, key, value); // A38 LMS030: logged
import { ttlSecondsFor } from "./session-timeout-service.js"; // A37 SEC055
export const ttlSeconds = () => {
  const m = Number(process.env.SESSION_TTL_MINUTES);
  return (Number.isInteger(m) && m > 0 ? m : 720) * 60;
};
let invalidateSid: (sid: string) => void = () => undefined;
export const setSidInvalidator = (f: (sid: string) => void) => {
  invalidateSid = f;
};
export const dropSid = (sid: string) => invalidateSid(sid);
/** IAM021 — one row per device; beyond the allowed number the least recently used sessions are ended. */
export async function openSession(
  userId: string,
  ip?: string | null,
  ua?: string | null,
  now = new Date(),
) {
  const max = await readSetting<number>("iam.maxSessions", DEFAULT_MAX_SESSIONS);
  const live = await prisma.userSession.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: now } },
    select: { id: true, lastSeenAt: true },
    take: 100,
  });
  const kill = sessionsToRevoke(live, max);
  if (kill.length) {
    await prisma.userSession.updateMany({
      where: { id: { in: kill } },
      data: { revokedAt: now, revokedReason: "limit_reached" },
    });
    kill.forEach(dropSid);
  }
  return (
    await prisma.userSession.create({
      data: {
        userId,
        ip: ip ?? null,
        deviceLabel: ua ? deviceLabel(ua) : null,
        expiresAt: new Date(now.getTime() + ttlSeconds() * 1000),
      },
    })
  ).id;
}
export const mintToken = (
  u: { id: string; role: string; email: string },
  sid: string | null,
  mustChangePassword: boolean,
) =>
  jwt.sign(
    { sub: u.id, role: u.role, email: u.email, mustChangePassword, ...(sid ? { sid } : {}) },
    JWT_SECRET,
    { expiresIn: ttlSecondsFor(u.role), ...JWT_SIGN_CLAIMS },
  ); // A37 SEC055: configurable, shorter for privileged roles
export async function mfaEnforcement(): Promise<MfaEnforcement> {
  const s = await readSetting<{
    enforced?: boolean;
    graceDays?: number;
    startedAt?: string;
  } | null>("iam.adminMfa", null);
  return {
    enforced: !!s?.enforced,
    graceDays: s?.graceDays ?? 14,
    startedAt: s?.startedAt ? new Date(s.startedAt) : null,
  };
}
export async function newChallenge(userId: string, kind: "sign_in" | "setup", now = new Date()) {
  const token = newToken();
  await prisma.mfaChallenge.create({
    data: {
      userId,
      kind,
      tokenHash: sha256(token),
      expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS),
    },
  });
  return token;
}
export type Gate =
  | { kind: "ok"; mfaGraceDays?: number }
  | { kind: "block"; status: number; code: string; message: string }
  | { kind: "mfa"; challenge: string }
  | { kind: "setup"; challenge: string };
/** Called by the login route once the password is right. Order: temporary-account expiry, archive, e-mail verification, MFA. */
export async function signInGate(
  u: { id: string; role: string; isActive: boolean },
  now = new Date(),
): Promise<Gate> {
  const temp = await prisma.tempAccount.findUnique({ where: { userId: u.id } });
  if (temp && !temp.expiredAt && temp.expiresAt <= now) {
    await prisma.user.update({
      where: { id: u.id },
      data: { isActive: false, sessionsValidFrom: now },
    });
    await prisma.tempAccount.update({ where: { userId: u.id }, data: { expiredAt: now } });
    return {
      kind: "block",
      status: 401,
      code: "ACCOUNT_EXPIRED",
      message: "This temporary account has ended. Contact the college office.",
    };
  }
  if (
    await prisma.accountArchive.findFirst({
      where: { userId: u.id, restoredAt: null },
      select: { id: true },
    })
  )
    return {
      kind: "block",
      status: 401,
      code: "ACCOUNT_ARCHIVED",
      message: "This account has been archived. Contact the college office.",
    };
  if (
    loginGate({
      requireEmail: !!(await readSetting<boolean>("iam.requireVerifiedEmail", false)),
      emailVerified: !!(await prisma.emailVerification.findFirst({
        where: { userId: u.id, usedAt: { not: null } },
        select: { id: true },
      })),
      role: u.role,
    })
  )
    return {
      kind: "block",
      status: 403,
      code: "EMAIL_UNVERIFIED",
      message:
        "Verify your email address first. Check your inbox for the link, or ask for a new one.",
    };
  const mfa = await prisma.userMfa.findUnique({ where: { userId: u.id } });
  const g = mfaGate(
    await mfaEnforcement(),
    { role: u.role, mfaConfirmed: !!mfa?.confirmedAt },
    now,
  );
  if (g === "code_required")
    return { kind: "mfa", challenge: await newChallenge(u.id, "sign_in", now) };
  if (g === "setup_required")
    return { kind: "setup", challenge: await newChallenge(u.id, "setup", now) };
  {
    // A37 IAM005/IAM007: course managers and assessors can be required to enrol in MFA too
    const { requirementFor: cm } = await import("./course-manager-auth-service.js"),
      { requirementFor: as } = await import("./assessor-auth-service.js");
    const reqs = [await cm(u, !!mfa?.confirmedAt, now), await as(u, !!mfa?.confirmedAt, now)];
    if (reqs.includes("setup_required"))
      return { kind: "setup", challenge: await newChallenge(u.id, "setup", now) };
    if (g === "ok" && reqs.includes("grace")) return { kind: "ok", mfaGraceDays: 1 };
  }
  return {
    kind: "ok",
    mfaGraceDays: g === "grace" ? graceLeftDays(await mfaEnforcement(), now) : undefined,
  };
}

/** The session id carried by the request's bearer token (null for tokens issued before sessions existed). */
export const sidOf = (authorization?: string): string | null => {
  try {
    const t = authorization?.startsWith("Bearer ")
      ? (jwt.decode(authorization.slice(7)) as { sid?: string } | null)
      : null;
    return t?.sid ?? null;
  } catch {
    return null;
  }
};
