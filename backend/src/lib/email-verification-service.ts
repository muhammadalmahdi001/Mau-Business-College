// A36 IAM013 — e-mail verification. A single-use link (48 h, only its hash stored) goes to the address on the account; opening it marks the address verified. When the college switches "iam.requireVerifiedEmail" on, the login route refuses unverified accounts (except the super admin) with a code the sign-in page can act on.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { deliver } from "./delivery-core.js";
import {
  EMAIL_TTL_MS,
  emailTokenProblem,
  newToken,
  resendProblem,
  sha256,
} from "./a36-iam-rules.js";
import { primaryOrigin } from "./cors-origins.js";
import { readSetting, writeSetting } from "./iam-signin-core.js";
export async function requestVerification(userId: string, now = new Date()) {
  const u =
    (await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } })) ??
    fail(404, "Account not found.");
  if (
    await prisma.emailVerification.findFirst({
      where: { userId, email: u.email, usedAt: { not: null } },
    })
  )
    return { alreadyVerified: true };
  const last = await prisma.emailVerification.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  const wait = resendProblem(last?.createdAt ?? null, now);
  if (wait) return fail(429, wait);
  const token = newToken();
  await prisma.emailVerification.create({
    data: {
      userId,
      email: u.email,
      tokenHash: sha256(token),
      expiresAt: new Date(now.getTime() + EMAIL_TTL_MS),
    },
  });
  const link = `${primaryOrigin(process.env.FRONTEND_ORIGIN)}/verify-email?token=${token}`;
  await deliver({
    userId,
    title: "Verify your email address",
    body: `Open this link within 48 hours to confirm your address: ${link}`,
    category: "security",
    priority: "urgent",
    channels: ["email", "in_app"],
  }).catch(() => undefined);
  return { sent: true, expiresInHours: 48 };
}
/** Public: the link itself is the proof. */
export async function confirmEmail(token: string, now = new Date()) {
  const t = await prisma.emailVerification.findUnique({ where: { tokenHash: sha256(token) } });
  if (!t) return fail(400, "That link isn't valid.");
  const bad = emailTokenProblem(t, now);
  if (bad) return fail(400, bad);
  const u = await prisma.user.findUnique({ where: { id: t.userId }, select: { email: true } });
  if (u?.email !== t.email)
    return fail(400, "The address on the account has changed since this link was sent.");
  const took = await prisma.emailVerification.updateMany({
    where: { id: t.id, usedAt: null },
    data: { usedAt: now },
  });
  if (!took.count) return fail(400, "This link was already used.");
  await audit(t.userId, "EMAIL_VERIFIED", "User", t.userId);
  return { verified: true };
}
export async function verificationStatus(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  const ok = u
    ? await prisma.emailVerification.findFirst({
        where: { userId, email: u.email, usedAt: { not: null } },
        select: { usedAt: true },
      })
    : null;
  return {
    email: u?.email,
    verified: !!ok,
    verifiedAt: ok?.usedAt ?? null,
    required: await readSetting("iam.requireVerifiedEmail", false),
  };
}
export async function setRequireVerified(actor: { id: string; role: string }, on: boolean) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role))
    return fail(403, "Only the ICT office can change this.");
  await writeSetting("iam.requireVerifiedEmail", on, actor.id);
  await audit(
    actor.id,
    "IAM_EMAIL_VERIFICATION_REQUIRED",
    "SystemSetting",
    "iam.requireVerifiedEmail",
    { on },
  );
  return { requireVerifiedEmail: on };
}
export async function unverifiedCount(actor: { role: string }) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)) return fail(403, "Not allowed.");
  const ok = await prisma.emailVerification.findMany({
    where: { usedAt: { not: null } },
    select: { userId: true },
    distinct: ["userId"],
    take: 50_000,
  });
  const total = await prisma.user.count({ where: { isActive: true } });
  return { activeUsers: total, verified: ok.length, unverified: Math.max(0, total - ok.length) };
}
